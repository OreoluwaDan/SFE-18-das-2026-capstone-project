// Booking rules for the API: book, pay, cancel (with a refund) and expire.
// Seats are taken by the repository in one step (reserveSeats), never by reading
// "sold" here and saving a new number later. That is what stops two requests from
// taking the same last seat. Seats are given back by seatService.free(), which also
// offers them to the waitlist. A booking's status is always changed with a compare
// and set (transitionBooking), so of two requests that arrive together only one wins
// and the seats are given back once.
import { assertTransition } from '../domain/bookingStateMachine.js';
import { DomainError } from '../domain/errors.js';
import { newId, newReference } from '../domain/ids.js';
import { calculateRefund } from '../domain/refundPolicy.js';
import { BOOKING_HOLD_MS } from '../domain/timing.js';
import { systemClock } from '../lib/clock.js';
import { createSeatService } from './seatService.js';
import {
  requireObject,
  requireQuantity,
  requireText,
} from '../domain/validation.js';

// The payment provider's charge id, and which staff account scanned the ticket, stay
// inside the server.
function toPublic({ chargeId, checkedInBy, ...booking }) {
  return booking;
}

const iso = (ms) => new Date(ms).toISOString();

export function createBookingService({
  repository,
  paymentGateway,
  now = systemClock,
  seatService = createSeatService({ repository, now }),
  bookingHoldMs = BOOKING_HOLD_MS,
}) {
  // actor is the signed-in user: { id, role }.
  async function findOwnBooking(actor, reference) {
    const booking = await repository.findBookingByReference(reference.toUpperCase());
    if (!booking) throw new DomainError('NOT_FOUND', 'Booking not found');
    if (booking.userId !== actor.id) {
      throw new DomainError('FORBIDDEN', 'This booking belongs to someone else');
    }
    return booking;
  }

  // A booking plus the words a "my tickets" page needs.
  async function describe(booking) {
    const tier = await repository.findTier(booking.tierId);
    const event = tier ? await repository.findEvent(tier.eventId) : undefined;
    return {
      ...toPublic(booking),
      tierName: tier?.name ?? null,
      event: event
        ? { id: event.id, title: event.title, city: event.city, venue: event.venue, startsAt: event.startsAt }
        : null,
    };
  }

  async function unusedReference() {
    let reference = newReference();
    while (await repository.findBookingByReference(reference)) reference = newReference();
    return reference;
  }

  // Has an unpaid booking been held for longer than the hold time?
  // Old bookings from before Build 8 have no createdAt and never expire.
  const holdHasEnded = (booking) =>
    booking.status === 'pending' && booking.createdAt !== undefined &&
    now() - Date.parse(booking.createdAt) >= bookingHoldMs;

  // Cancels an unpaid booking whose time is up and gives its seats back once.
  // Returns true only for the call that actually expired it.
  async function expireBooking(booking) {
    const expired = await repository.transitionBooking(booking.reference, 'pending', 'cancelled', {
      expiredAt: iso(now()),
    });
    if (!expired) return false;
    await seatService.free(booking.tierId, booking.quantity);
    return true;
  }

  // A new unpaid booking for seats that are ALREADY taken (a booking just made, or a
  // seat held by a waitlist offer). It does not take seats again.
  async function insertPendingBooking(userId, tier, quantity) {
    return toPublic(
      await repository.insertBooking({
        id: newId(),
        reference: await unusedReference(),
        userId,
        tierId: tier.id,
        quantity,
        amountCents: tier.priceCents * quantity,
        status: 'pending',
        createdAt: iso(now()),
      }),
    );
  }

  async function eventOf(booking) {
    const tier = await repository.findTier(booking.tierId);
    return repository.findEvent(tier.eventId);
  }

  // Cancels a paid booking by the refund policy. The steps, in order:
  //  1. work out the refund (EVENT_STARTED if the event has begun, and nothing changes)
  //  2. ask the payment provider to refund (it never refunds one booking twice)
  //  3. compare and set the status: only ONE of two simultaneous requests wins
  //  4. only the winner gives the seats back
  async function cancelPaid(booking) {
    const event = await eventOf(booking);
    const policy = calculateRefund({ amountCents: booking.amountCents, startsAt: event.startsAt, now: now() });

    let refundCents = 0;
    if (policy.refundCents > 0) {
      const refund = await paymentGateway.refund({
        chargeId: booking.chargeId,
        amountCents: policy.refundCents,
        // The same key is never refunded twice, even if two requests arrive together.
        idempotencyKey: booking.reference,
      });
      // If a request already refunded this booking, use what was really paid back.
      refundCents = refund.amountCents;
    }

    // A refund that returned money ends as "refunded". With nothing returned it is "cancelled".
    const target = refundCents > 0 ? 'refunded' : 'cancelled';
    assertTransition('paid', target);
    const changes = refundCents > 0 ? { refundCents } : {};
    const done = await repository.transitionBooking(booking.reference, 'paid', target, changes);
    if (!done) throw new DomainError('INVALID_STATE', 'This booking was changed by another request');
    await seatService.free(booking.tierId, booking.quantity);
    return done;
  }

  return {
    // Used by the waitlist: the seat is already held for this person.
    async openHeldBooking(actor, tierId, quantity) {
      const tier = await repository.findTier(tierId);
      if (!tier) throw new DomainError('NOT_FOUND', 'Ticket tier not found');
      return insertPendingBooking(actor.id, tier, quantity);
    },

    expireBooking,

    async book(actor, input) {
      const userId = actor.id;
      const { tierId, quantity } = requireObject(input);
      requireText(tierId, 'tierId');
      requireQuantity(quantity);

      const tier = await repository.findTier(tierId);
      if (!tier) throw new DomainError('NOT_FOUND', 'Ticket tier not found');
      const event = await repository.findEvent(tier.eventId);
      if (event?.status !== 'published') {
        throw new DomainError('INVALID_STATE', 'This event is not open for booking');
      }

      // One atomic step: check for room AND take the seats. Nothing else here
      // checks seats, because a second check could be out of date.
      if (!(await repository.reserveSeats(tierId, quantity))) {
        const { capacity, sold } = (await repository.findTier(tierId)) ?? tier;
        const seatsLeft = Math.max(0, capacity - sold);
        throw new DomainError('SOLD_OUT', `Only ${seatsLeft} ticket(s) left in ${tier.name}`);
      }
      try {
        return await insertPendingBooking(userId, tier, quantity);
      } catch (error) {
        // Never keep seats that have no booking.
        await repository.releaseSeats(tierId, quantity);
        throw error;
      }
    },

    async pay(actor, reference, input) {
      const booking = await findOwnBooking(actor, reference);
      // The hold is enforced here too, so a late payment fails even if the expiry job
      // has not run yet.
      if (holdHasEnded(booking)) {
        await expireBooking(booking);
        throw new DomainError('BOOKING_EXPIRED', 'This booking expired because it was not paid in time');
      }
      if (booking.status === 'cancelled' && booking.expiredAt) {
        throw new DomainError('BOOKING_EXPIRED', 'This booking expired because it was not paid in time');
      }
      // Refuses paid and cancelled bookings BEFORE any money moves.
      assertTransition(booking.status, 'paid');
      const paymentToken = requireText(requireObject(input).paymentToken, 'paymentToken');

      const charge = await paymentGateway.charge({
        amountCents: booking.amountCents,
        paymentToken,
        // The same key is never charged twice.
        idempotencyKey: booking.reference,
      });
      if (charge.status !== 'succeeded') {
        throw new DomainError('PAYMENT_DECLINED', 'The card was declined. Try again.');
      }
      // Compare and set: only an unpaid booking becomes paid.
      const paid = await repository.transitionBooking(booking.reference, 'pending', 'paid', {
        chargeId: charge.chargeId,
      });
      if (!paid) {
        // It was cancelled or expired while the card was being charged. Give the money back.
        await paymentGateway.refund({
          chargeId: charge.chargeId,
          amountCents: booking.amountCents,
          idempotencyKey: booking.reference,
        });
        throw new DomainError('INVALID_STATE', 'The booking changed while you were paying. You have not been charged.');
      }
      return toPublic(paid);
    },

    // Only this user's own bookings, newest first.
    async listMine(actor) {
      return Promise.all((await repository.listBookingsForUser(actor.id)).map(describe));
    },

    async getMine(actor, reference) {
      return describe(await findOwnBooking(actor, reference));
    },

    // What a cancel would give back, shown BEFORE the attendee confirms.
    async refundPreview(actor, reference) {
      const booking = await findOwnBooking(actor, reference);
      if (booking.status === 'pending') {
        return { reference: booking.reference, amountCents: booking.amountCents, percent: 0, refundCents: 0, paid: false };
      }
      if (booking.status !== 'paid') {
        throw new DomainError('INVALID_TRANSITION', `A ${booking.status} booking cannot be cancelled`);
      }
      const event = await eventOf(booking);
      const { percent, refundCents } = calculateRefund({
        amountCents: booking.amountCents,
        startsAt: event.startsAt,
        now: now(),
      });
      return { reference: booking.reference, amountCents: booking.amountCents, percent, refundCents, paid: true };
    },

    async cancel(actor, reference) {
      const booking = await findOwnBooking(actor, reference);
      if (booking.status === 'paid') return toPublic(await cancelPaid(booking));

      // An unpaid booking: nothing was charged, so there is nothing to refund.
      assertTransition(booking.status, 'cancelled');
      const cancelled = await repository.transitionBooking(booking.reference, 'pending', 'cancelled');
      if (!cancelled) throw new DomainError('INVALID_STATE', 'This booking was changed by another request');
      await seatService.free(booking.tierId, booking.quantity);
      return toPublic(cancelled);
    },
  };
}