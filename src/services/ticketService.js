// Gives an attendee the code for their own paid booking.
// The code is made when it is asked for and is not stored. Asking again gives a new
// code for the same booking, and every code for a booking is good until it is used.
import { DomainError } from '../domain/errors.js';
import { systemClock } from '../lib/clock.js';
import { signTicket } from '../lib/ticketToken.js';

export function createTicketService({ repository, ticketSecret, now = systemClock }) {
  return {
    // actor is the signed-in user: { id }.
    async issue(actor, reference) {
      const booking = await repository.findBookingByReference(String(reference).toUpperCase());
      if (!booking) throw new DomainError('NOT_FOUND', 'Booking not found');
      if (booking.userId !== actor.id) {
        throw new DomainError('FORBIDDEN', 'This booking belongs to someone else');
      }
      if (booking.status !== 'paid' && booking.status !== 'checked_in') {
        throw new DomainError('INVALID_STATE', 'Only a paid booking has a ticket');
      }
      return {
        reference: booking.reference,
        status: booking.status,
        code: signTicket({ reference: booking.reference }, { secret: ticketSecret, now: now() }),
      };
    },
  };
}