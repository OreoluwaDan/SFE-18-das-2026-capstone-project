// The booking life cycle, written as data: each state lists where it can go.
import { DomainError } from './errors.js';

export const BOOKING_TRANSITIONS = Object.freeze({
  pending: Object.freeze(['paid', 'cancelled']),
  paid: Object.freeze(['checked_in', 'refunded', 'cancelled']),
  cancelled: Object.freeze([]), // final
  refunded: Object.freeze([]), // final
  checked_in: Object.freeze([]), // final
});

export function canTransition(from, to) {
  // hasOwn stops names such as "toString" being treated as states.
  return Object.hasOwn(BOOKING_TRANSITIONS, from) && BOOKING_TRANSITIONS[from].includes(to);
}

export function assertTransition(from, to) {
  if (!canTransition(from, to)) {
    throw new DomainError('INVALID_TRANSITION', `A booking cannot move from ${from} to ${to}`);
  }
}