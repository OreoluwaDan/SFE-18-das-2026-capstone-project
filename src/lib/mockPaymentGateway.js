// A pretend payment provider. No money moves and it never sees a card number.
// A test token decides the result: tok_success or tok_declined.
import { DomainError } from '../domain/errors.js';
import { newId } from '../domain/ids.js';

export function createMockPaymentGateway() {
  const successfulCharges = new Map(); // idempotency key -> charge

  return {
    async charge({ amountCents, paymentToken, idempotencyKey }) {
      // Already charged for this key: return the same result, take no more money.
      const previous = successfulCharges.get(idempotencyKey);
      if (previous) return previous;

      if (paymentToken === 'tok_declined') return { status: 'declined' };
      if (paymentToken !== 'tok_success') {
        throw new DomainError('VALIDATION', 'paymentToken must be tok_success or tok_declined');
      }
      const charge = { status: 'succeeded', chargeId: `ch_${newId()}`, amountCents };
      successfulCharges.set(idempotencyKey, charge);
      return charge;
    },

    // Lets tests count how many times money was taken.
    get chargeCount() {
      return successfulCharges.size;
    },
  };
}