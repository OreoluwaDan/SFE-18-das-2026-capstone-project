// Staff check people in at the door by scanning (or pasting) the code on a ticket.
// The rules, in order: the code must be genuine; it must be for THIS event; the booking
// must still be paid; and only one scan may admit it. The last rule is the important
// one. Two staff scanning the same ticket at the same moment must not both get in, so
// the change from "paid" to "checked_in" is ONE compare-and-set statement in the
// repository (transitionBooking). It is never "read the status, then write it".
// A booking is admitted as a whole: one scan admits all its seats.
import { DomainError } from '../domain/errors.js';
import { systemClock } from '../lib/clock.js';
import { verifyTicket } from '../lib/ticketToken.js';
import { requireObject, requireText } from '../domain/validation.js';

export function createCheckinService({ repository, ticketSecret, now = systemClock }) {
  // Says why a booking cannot be admitted, from its current status.
  function refuse(booking) {
    if (booking.status === 'checked_in') {
      return new DomainError('ALREADY_CHECKED_IN', 'This ticket was already used', {
        checkedInAt: booking.checkedInAt ?? null,
      });
    }
    if (booking.status === 'cancelled' || booking.status === 'refunded') {
      return new DomainError('TICKET_CANCELLED', 'This booking was cancelled, so the ticket is not valid');
    }
    return new DomainError('TICKET_NOT_PAID', 'This booking has not been paid, so the ticket is not valid');
  }

  return {
    // actor is the signed-in staff member: { id }. The route has already checked the role.
    async checkIn(actor, input) {
      const { code, eventId } = requireObject(input);
      requireText(eventId, 'eventId');
      const { reference } = verifyTicket(requireText(code, 'code'), { secret: ticketSecret });

      const booking = await repository.findBookingByReference(reference);
      // A genuine code for a booking we no longer have is treated like a made-up one.
      if (!booking) throw new DomainError('INVALID_TICKET', 'This is not a valid ticket code');
      const tier = await repository.findTier(booking.tierId);
      const event = tier ? await repository.findEvent(tier.eventId) : undefined;
      if (!tier || !event) throw new DomainError('INVALID_TICKET', 'This is not a valid ticket code');

      if (event.id !== eventId) {
        throw new DomainError('WRONG_EVENT', 'This ticket is for a different event', { eventTitle: event.title });
      }
      if (booking.status !== 'paid') throw refuse(booking);

      const admitted = await repository.transitionBooking(reference, 'paid', 'checked_in', {
        checkedInAt: new Date(now()).toISOString(),
        checkedInBy: actor.id,
      });
      if (!admitted) {
        // Someone else changed the booking between our look and our update. Read it
        // again so the answer is true: usually it was another scan a moment earlier.
        const current = await repository.findBookingByReference(reference);
        throw refuse(current ?? booking);
      }
      // Only what the door needs. No email, no name.
      return {
        reference: admitted.reference,
        quantity: admitted.quantity,
        tierName: tier.name,
        eventTitle: event.title,
        checkedInAt: admitted.checkedInAt,
      };
    },
  };
}