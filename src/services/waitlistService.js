// The waitlist for sold-out tiers. People join at the end of the line. When a seat
// is freed, the first person waiting is offered it for a limited time. If they do
// not accept in time, the seat passes to the next person.
import { DomainError } from '../domain/errors.js';
import { newId } from '../domain/ids.js';
import { requireObject, requireText } from '../domain/validation.js';

const iso = (ms) => new Date(ms).toISOString();

export function createWaitlistService({ repository, seatService, bookingService, now }) {
  async function findOwnEntry(actor, id) {
    const entry = await repository.findWaitlistEntry(id);
    if (!entry) throw new DomainError('NOT_FOUND', 'Waitlist entry not found');
    if (entry.userId !== actor.id) {
      throw new DomainError('FORBIDDEN', 'This waitlist entry belongs to someone else');
    }
    return entry;
  }

  // An entry plus the words a page needs. `position` is the place in line (1 is next).
  async function describe(entry) {
    const tier = await repository.findTier(entry.tierId);
    const event = tier ? await repository.findEvent(tier.eventId) : undefined;
    let position = null;
    if (entry.status === 'waiting') {
      const line = await repository.listWaitingForTier(entry.tierId);
      position = line.findIndex((item) => item.id === entry.id) + 1;
    }
    return {
      ...entry,
      position,
      tierName: tier?.name ?? null,
      event: event
        ? { id: event.id, title: event.title, city: event.city, venue: event.venue, startsAt: event.startsAt }
        : null,
    };
  }

  // The offer ran out. The seat is released and goes to the next person in line.
  // Returns true only for the call that actually expired it.
  async function expireOffer(entry) {
    const expired = await repository.transitionWaitlistEntry(entry.id, 'offered', 'expired');
    if (!expired) return false;
    await seatService.free(entry.tierId, 1);
    return true;
  }

  return {
    async join(actor, input) {
      const tierId = requireText(requireObject(input).tierId, 'tierId');
      const tier = await repository.findTier(tierId);
      if (!tier) throw new DomainError('NOT_FOUND', 'Ticket tier not found');
      const event = await repository.findEvent(tier.eventId);
      if (event?.status !== 'published') {
        throw new DomainError('INVALID_STATE', 'This event is not open for booking');
      }
      if (tier.capacity - tier.sold > 0) {
        throw new DomainError('NOT_SOLD_OUT', 'This tier still has seats, so book them instead');
      }
      if (await repository.findActiveWaitlistEntry(actor.id, tierId)) {
        throw new DomainError('ALREADY_ON_WAITLIST', 'You are already on the waitlist for this tier');
      }
      const entry = await repository.insertWaitlistEntry({
        id: newId(),
        tierId,
        userId: actor.id,
        status: 'waiting',
        joinedAt: iso(now()),
      });
      return describe(entry);
    },

    // Only this user's entries, newest first.
    async listMine(actor) {
      const entries = await repository.listWaitlistForUser(actor.id);
      return Promise.all(entries.reverse().map(describe));
    },

    // Accepting turns the held seat into an unpaid booking, which then has the normal
    // 10 minutes to be paid. Two accepts at the same moment make exactly one booking.
    async accept(actor, id) {
      const entry = await findOwnEntry(actor, id);
      if (entry.status === 'expired') throw new DomainError('OFFER_EXPIRED', 'This offer has expired');
      if (entry.status !== 'offered') {
        throw new DomainError('INVALID_STATE', 'There is no offer to accept');
      }
      if (now() >= Date.parse(entry.offerExpiresAt)) {
        await expireOffer(entry);
        throw new DomainError('OFFER_EXPIRED', 'This offer has expired');
      }

      const accepted = await repository.transitionWaitlistEntry(entry.id, 'offered', 'accepted');
      if (!accepted) throw new DomainError('INVALID_STATE', 'This offer was already answered');
      try {
        const booking = await bookingService.openHeldBooking(actor, entry.tierId, 1);
        await repository.transitionWaitlistEntry(entry.id, 'accepted', 'accepted', {
          bookingReference: booking.reference,
        });
        return booking;
      } catch (error) {
        // The seat is still held, so put the offer back.
        await repository.transitionWaitlistEntry(entry.id, 'accepted', 'offered');
        throw error;
      }
    },

    expireOffer,

    // Expires every offer whose time is up. Returns how many it expired.
    async expireOffers() {
      let count = 0;
      for (const entry of await repository.listOffersExpiredBefore(iso(now()))) {
        if (await expireOffer(entry)) count += 1;
      }
      return count;
    },
  };
}