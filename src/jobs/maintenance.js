// The housekeeping job: cancel unpaid bookings whose time is up (their seats go back
// and are offered to the waitlist) and expire waitlist offers nobody accepted (the
// seat passes to the next person). The server runs it on a timer. Tests call it
// directly with a clock they control.
import { BOOKING_HOLD_MS } from '../domain/timing.js';

export async function runMaintenance({ repository, bookingService, waitlistService, now, bookingHoldMs = BOOKING_HOLD_MS }) {
  const cutoff = new Date(now() - bookingHoldMs).toISOString();
  let expiredBookings = 0;
  for (const booking of await repository.listPendingBookingsCreatedAtOrBefore(cutoff)) {
    if (await bookingService.expireBooking(booking)) expiredBookings += 1;
  }
  const expiredOffers = await waitlistService.expireOffers();
  return { expiredBookings, expiredOffers };
}