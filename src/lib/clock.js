// The code asks a clock for the time instead of calling Date.now() itself,
// so a test can decide what "now" is and move it forward without waiting.

// The real clock: milliseconds since 1970, like Date.now().
export const systemClock = () => Date.now();

// A clock a test controls. clock() gives the time, clock.advance(ms) moves it.
export function createManualClock(startMs) {
  let current = startMs;
  const clock = () => current;
  clock.advance = (ms) => {
    current += ms;
    return current;
  };
  clock.set = (ms) => {
    current = ms;
    return current;
  };
  return clock;
}