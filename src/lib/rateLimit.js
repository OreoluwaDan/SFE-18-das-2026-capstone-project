// Limits how many attempts one address can make in a time window (a fixed window).
// It is used for login and check-in. It keeps its counts in memory, so they reset when
// the server restarts. That is enough to slow down someone guessing passwords.
import { DomainError } from '../domain/errors.js';
import { systemClock } from './clock.js';

// Not too many addresses are remembered at once: old windows are swept out.
const SWEEP_ABOVE = 1000;

export function createRateLimiter({ limit, windowMs, now = systemClock }) {
  if (!Number.isSafeInteger(limit) || limit < 1) throw new RangeError('limit must be a whole number of at least 1');
  if (!Number.isSafeInteger(windowMs) || windowMs < 1) throw new RangeError('windowMs must be a whole number of at least 1');
  const windows = new Map(); // key -> { start, count }

  return {
    // Counts one attempt for this key. Throws RATE_LIMITED when the limit is passed.
    hit(key) {
      const time = now();
      if (windows.size > SWEEP_ABOVE) {
        for (const [other, window] of windows) if (time - window.start >= windowMs) windows.delete(other);
      }
      let window = windows.get(key);
      if (!window || time - window.start >= windowMs) {
        window = { start: time, count: 0 };
        windows.set(key, window);
      }
      window.count += 1;
      if (window.count > limit) {
        const retryAfterSeconds = Math.max(1, Math.ceil((window.start + windowMs - time) / 1000));
        throw new DomainError('RATE_LIMITED', `Too many attempts. Try again in ${retryAfterSeconds} seconds.`, {
          retryAfterSeconds,
        });
      }
    },
  };
}