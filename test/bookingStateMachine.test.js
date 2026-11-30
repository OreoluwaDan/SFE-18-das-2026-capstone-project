import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { canTransition, assertTransition } from '../src/domain/bookingStateMachine.js';

const STATES = ['pending', 'paid', 'cancelled', 'refunded', 'checked_in'];
// Written out again here, so a mistake in the real table makes a test fail.
const ALLOWED = [
  'pending>paid',
  'pending>cancelled',
  'paid>checked_in',
  'paid>refunded',
  'paid>cancelled',
];

// Tests all 25 possible moves.
describe('booking state machine', () => {
  for (const from of STATES) {
    for (const to of STATES) {
      const allowed = ALLOWED.includes(`${from}>${to}`);
      test(`${from} to ${to} is ${allowed ? 'allowed' : 'refused'}`, () => {
        assert.equal(canTransition(from, to), allowed);
        if (allowed) {
          assert.doesNotThrow(() => assertTransition(from, to));
        } else {
          assert.throws(() => assertTransition(from, to), { code: 'INVALID_TRANSITION' });
        }
      });
    }
  }

  test('unknown states are refused', () => {
    for (const [from, to] of [['toString', 'paid'], ['unknown', 'paid'], ['pending', 'unknown']]) {
      assert.throws(() => assertTransition(from, to), { code: 'INVALID_TRANSITION' });
    }
  });
});