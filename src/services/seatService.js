// Giving seats back, and offering them to the waitlist.
// Every place that frees seats (cancelling, a refund, an expired booking, an expired
// offer) calls free(), so the seats are given back once and the next person in line
// hears about it. A seat that is offered is already counted as sold, so it really is
// held for that person: nobody else can book it while the offer lasts.
import { OFFER_HOLD_MS } from '../domain/timing.js';

const iso = (ms) => new Date(ms).toISOString();

export function createSeatService({ repository, now, offerHoldMs = OFFER_HOLD_MS }) {
  // Offers one seat each to the people waiting, first in line first, while seats are free.
  // Returns the entries that were offered a seat.
  async function offerSeats(tierId) {
    const offered = [];
    for (const entry of await repository.listWaitingForTier(tierId)) {
      // Taking the seat is one atomic step. False means no free seat is left.
      if (!(await repository.reserveSeats(tierId, 1))) break;
      const start = now();
      const claimed = await repository.transitionWaitlistEntry(entry.id, 'waiting', 'offered', {
        offeredAt: iso(start),
        offerExpiresAt: iso(start + offerHoldMs),
      });
      if (!claimed) {
        // Someone else changed this entry first, so give the seat back and try the next one.
        await repository.releaseSeats(tierId, 1);
        continue;
      }
      offered.push(claimed);
    }
    return offered;
  }

  return {
    // Gives the seats back ONCE (the repository refuses to go below 0), then offers
    // them to the waitlist. Returns true if seats were released.
    async free(tierId, quantity) {
      const released = await repository.releaseSeats(tierId, quantity);
      if (released) await offerSeats(tierId);
      return released;
    },
    offerSeats,
  };
}