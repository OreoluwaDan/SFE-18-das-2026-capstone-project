// Booking rules for the API: book, pay and cancel.
// Seats are taken and given back by the repository in one step (reserveSeats and
// releaseSeats), never by reading "sold" here and saving a new number later.
// That is what stops two requests from taking the same last seat.
import { assertTransition } from '../domain/bookingStateMachine.js';
import { DomainError } from '../domain/errors.js';
import { newId, newReference } from '../domain/ids.js';
import {
  requireObject,
  requireQuantity,
  requireText,
} from '../domain/validation.js';
import { requireUserId } from './requireUserId.js';

// The payment provider's charge id stays inside the server.
function toPublic({ chargeId, ...booking }) {
  return booking;
}

export function createBookingService({ repository, paymentGateway }) {
  async function findOwnBooking(userId, reference) {
    const booking = await repository.findBookingByReference(reference.toUpperCase());
    if (!booking) throw new DomainError('NOT_FOUND', 'Booking not found');
    if (booking.userId !== userId) {
      throw new DomainError('FORBIDDEN', 'This booking belongs to someone else');
    }
    return booking;
  }

  async function unusedReference() {
    let reference = newReference();
    while (await repository.findBookingByReference(reference)) reference = newReference();
    return reference;
  }

  return {
    async book(actorId, input) {
      const userId = requireUserId(actorId);
      const { tierId, quantity } = requireObject(input);
      requireText(tierId, 'tierId');
      requireQuantity(quantity);

      const tier = await repository.findTier(tierId);
      if (!tier) throw new DomainError('NOT_FOUND', 'Ticket tier not found');
      const event = await repository.findEvent(tier.eventId);
      if (event?.status !== 'published') {
        throw new DomainError('INVALID_STATE', 'This event is not open for booking');
      }

      const booking = {
        id: newId(),
        reference: await unusedReference(),
        userId,
        tierId,
        quantity,
        amountCents: tier.priceCents * quantity,
        status: 'pending',
      };

      // One atomic step: check for room AND take the seats. Nothing else here
      // checks seats, because a second check could be out of date.
      if (!(await repository.reserveSeats(tierId, quantity))) {
        const { capacity, sold } = (await repository.findTier(tierId)) ?? tier;
        const seatsLeft = Math.max(0, capacity - sold);
        throw new DomainError('SOLD_OUT', `Only ${seatsLeft} ticket(s) left in ${tier.name}`);
      }
      try {
        return toPublic(await repository.insertBooking(booking));
      } catch (error) {
        // Never keep seats that have no booking.
        await repository.releaseSeats(tierId, quantity);
        throw error;
      }
    },

    async pay(actorId, reference, input) {
      const booking = await findOwnBooking(requireUserId(actorId), reference);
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
      const paid = { ...booking, status: 'paid', chargeId: charge.chargeId };
      return toPublic(await repository.updateBooking(paid));
    },

    async cancel(actorId, reference) {
      const booking = await findOwnBooking(requireUserId(actorId), reference);
      if (booking.status === 'paid') {
        throw new DomainError('INVALID_STATE', 'Only unpaid bookings can be cancelled for now');
      }
      assertTransition(booking.status, 'cancelled');

      await repository.releaseSeats(booking.tierId, booking.quantity);
      return toPublic(await repository.updateBooking({ ...booking, status: 'cancelled' }));
    },
  };
}