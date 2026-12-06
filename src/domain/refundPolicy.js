// How much money goes back when a paid booking is cancelled.
// It depends only on how long is left before the event starts.
// This is a pure function: the same input always gives the same answer, and
// "now" is passed in, never read from the clock here.
import { DomainError } from './errors.js';

const DAY_MS = 24 * 60 * 60 * 1000;

// Exactly on a boundary belongs to the better tier for the attendee.
export const REFUND_TIERS = Object.freeze([
  Object.freeze({ minDays: 7, percent: 100 }),
  Object.freeze({ minDays: 2, percent: 50 }),
  Object.freeze({ minDays: 0, percent: 0 }),
]);

// amountCents is whole cents. startsAt is a date string. now is milliseconds.
// Returns { percent, refundCents }. Throws EVENT_STARTED once the event has begun.
export function calculateRefund({ amountCents, startsAt, now }) {
  if (!Number.isSafeInteger(amountCents) || amountCents < 0) {
    throw new RangeError('amountCents must be a whole number of cents, 0 or more');
  }
  const start = Date.parse(startsAt);
  if (Number.isNaN(start) || !Number.isFinite(now)) {
    throw new RangeError('startsAt must be a date and now must be a number');
  }

  const msLeft = start - now;
  if (msLeft <= 0) {
    throw new DomainError('EVENT_STARTED', 'This event has already started');
  }
  const { percent } = REFUND_TIERS.find((tier) => msLeft >= tier.minDays * DAY_MS);
  // Math.floor: a fraction of a kobo is never paid back.
  return { percent, refundCents: Math.floor((amountCents * percent) / 100) };
}