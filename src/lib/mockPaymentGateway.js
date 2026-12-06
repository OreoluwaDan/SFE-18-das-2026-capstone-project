// A pretend payment provider. No money moves and it never sees a card number.
// A test token decides the result: tok_success or tok_declined.
import { DomainError } from '../domain/errors.js';
import { newId } from '../domain/ids.js';

export function createMockPaymentGateway() {
  const successfulCharges = new Map(); // idempotency key -> charge
  const refunds = new Map(); // idempotency key -> refund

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

    // Gives money back for a charge. The same key never refunds twice.
    async refund({ chargeId, amountCents, idempotencyKey }) {
      const previous = refunds.get(idempotencyKey);
      if (previous) return previous;

      const charge = [...successfulCharges.values()].find((item) => item.chargeId === chargeId);
      if (!charge) throw new DomainError('NOT_FOUND', 'No such charge to refund');
      if (!Number.isSafeInteger(amountCents) || amountCents < 0 || amountCents > charge.amountCents) {
        throw new DomainError('VALIDATION', 'The refund cannot be more than the charge');
      }
      const refund = { status: 'succeeded', refundId: `re_${newId()}`, chargeId, amountCents };
      refunds.set(idempotencyKey, refund);
      return refund;
    },

    // Lets tests count how many times money was taken, and how often it was given back.
    get chargeCount() {
      return successfulCharges.size;
    },
    get refundCount() {
      return refunds.size;
    },
    get refundedCents() {
      return [...refunds.values()].reduce((total, refund) => total + refund.amountCents, 0);
    },
  };
}