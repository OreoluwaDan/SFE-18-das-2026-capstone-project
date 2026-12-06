// How long things last. The lecturer's Build 8 text does not give these numbers,
// so they are our choices, kept in one place.

// An unpaid booking keeps its seats for this long. The website countdown also uses 10 minutes.
export const BOOKING_HOLD_MS = 10 * 60 * 1000;

// A seat offered from the waitlist is held for this long.
export const OFFER_HOLD_MS = 15 * 60 * 1000;

// How often the server runs the maintenance job.
export const MAINTENANCE_INTERVAL_MS = 30 * 1000;