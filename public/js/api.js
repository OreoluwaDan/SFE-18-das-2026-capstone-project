// Every page gets its data from here and nowhere else. Pages never call fetch.
//
// In Build 6 these functions read from mockData.js. They return promises with the
// same shapes as the real API in docs/api-examples.md:
//   listEvents()    -> { events: [summary, ...] }          (GET /api/events)
//   getEvent(id)    -> summary + tiers with seatsLeft      (GET /api/events/:id)
//   createBooking() -> a pending booking                   (POST /api/bookings)
//   pay()           -> the booking with status "paid"      (POST /api/bookings/:reference/pay)
//   cancelBooking() -> the booking with status "cancelled" (POST /api/bookings/:reference/cancel)
// A failure rejects with an ApiError, which has the same code the real API sends.
// In Build 7 only the inside of these functions changes (they will call fetch).

import { events as seedEvents } from './mockData.js';

const MOCK_USER_ID = 'demo-user';
const REFERENCE_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
const SORTS = ['date', 'price', 'availability'];

export class ApiError extends Error {
  constructor(code, message) {
    super(message);
    this.name = 'ApiError';
    this.code = code;
  }
}

let store;
let bookings;

// Start again from the original fake data. Tests use this; a page refresh does the same.
export function resetMockData() {
  store = structuredClone(seedEvents);
  bookings = new Map();
}
resetMockData();

const seatsLeftOf = (tier) => tier.capacity - tier.sold;

function summarize(event) {
  const { tiers, ...fields } = event;
  return {
    ...fields,
    tierCount: tiers.length,
    minPriceCents: tiers.length ? Math.min(...tiers.map((tier) => tier.priceCents)) : null,
    seatsLeft: tiers.reduce((total, tier) => total + seatsLeftOf(tier), 0),
  };
}

const compare = (a, b) => (a < b ? -1 : a > b ? 1 : 0);

const SORTERS = {
  date: (a, b) => compare(Date.parse(a.startsAt), Date.parse(b.startsAt)),
  price: (a, b) => compare(a.minPriceCents ?? Infinity, b.minPriceCents ?? Infinity),
  availability: (a, b) => compare(b.seatsLeft, a.seatsLeft),
};

// criteria: { q, city, maxPriceCents, sort }. Every part is optional.
export async function listEvents({ q = '', city = '', maxPriceCents, sort = 'date' } = {}) {
  if (!SORTS.includes(sort)) {
    throw new ApiError('VALIDATION', 'sortBy must be date, price or availability');
  }
  const text = q.trim().toLowerCase();
  const wantedCity = city.trim().toLowerCase();

  const matches = store
    .filter((event) => event.status === 'published')
    .map(summarize)
    .filter((event) => {
      if (text && !`${event.title} ${event.venue}`.toLowerCase().includes(text)) return false;
      if (wantedCity && event.city.toLowerCase() !== wantedCity) return false;
      if (maxPriceCents !== undefined && maxPriceCents !== null) {
        if (event.minPriceCents === null || event.minPriceCents > maxPriceCents) return false;
      }
      return true;
    });

  const byTitle = (a, b) => compare(a.title.toLowerCase(), b.title.toLowerCase()) || compare(a.id, b.id);
  matches.sort((a, b) => SORTERS[sort](a, b) || byTitle(a, b));
  return { events: matches };
}

export async function getEvent(id) {
  const event = store.find((candidate) => candidate.id === id && candidate.status === 'published');
  if (!event) throw new ApiError('NOT_FOUND', 'Event not found');
  return {
    ...summarize(event),
    tiers: event.tiers.map((tier) => ({ ...tier, seatsLeft: seatsLeftOf(tier) })),
  };
}

function findTier(tierId) {
  for (const event of store) {
    const tier = event.tiers.find((candidate) => candidate.id === tierId);
    if (tier) return { event, tier };
  }
  return null;
}

function newReference() {
  let reference = '';
  for (let i = 0; i < 8; i += 1) {
    reference += REFERENCE_ALPHABET[Math.floor(Math.random() * REFERENCE_ALPHABET.length)];
  }
  return reference;
}

export async function createBooking({ tierId, quantity }) {
  if (typeof tierId !== 'string' || tierId === '') throw new ApiError('VALIDATION', 'tierId is required');
  if (!Number.isSafeInteger(quantity) || quantity < 1 || quantity > 10) {
    throw new ApiError('VALIDATION', 'quantity must be a whole number from 1 to 10');
  }
  const found = findTier(tierId);
  if (!found) throw new ApiError('NOT_FOUND', 'Ticket tier not found');
  const { event, tier } = found;
  if (event.status !== 'published') {
    throw new ApiError('INVALID_STATE', 'This event is not open for booking');
  }
  if (quantity > seatsLeftOf(tier)) {
    throw new ApiError('SOLD_OUT', `Only ${seatsLeftOf(tier)} ticket(s) left in ${tier.name}`);
  }

  tier.sold += quantity;
  let reference = newReference();
  while (bookings.has(reference)) reference = newReference();
  const booking = {
    id: crypto.randomUUID(),
    reference,
    userId: MOCK_USER_ID,
    tierId,
    quantity,
    amountCents: tier.priceCents * quantity,
    status: 'pending',
  };
  bookings.set(reference, booking);
  return { ...booking };
}

// The mock card tokens, as in docs/api-examples.md: tok_success pays, tok_declined is declined.
export async function pay(reference, { paymentToken }) {
  const booking = bookings.get(String(reference).toUpperCase());
  if (!booking) throw new ApiError('NOT_FOUND', 'Booking not found');
  if (booking.status !== 'pending') {
    throw new ApiError('INVALID_TRANSITION', `A ${booking.status} booking cannot be paid`);
  }
  if (paymentToken !== 'tok_success' && paymentToken !== 'tok_declined') {
    throw new ApiError('VALIDATION', 'paymentToken must be tok_success or tok_declined');
  }
  if (paymentToken === 'tok_declined') {
    throw new ApiError('PAYMENT_DECLINED', 'The card was declined. Try again.');
  }
  booking.status = 'paid';
  return { ...booking };
}

// Frees the seats of an unpaid booking, like POST /api/bookings/:reference/cancel.
export async function cancelBooking(reference) {
  const booking = bookings.get(String(reference).toUpperCase());
  if (!booking) throw new ApiError('NOT_FOUND', 'Booking not found');
  if (booking.status === 'paid') {
    throw new ApiError('INVALID_STATE', 'Only unpaid bookings can be cancelled for now');
  }
  if (booking.status === 'pending') {
    findTier(booking.tierId).tier.sold -= booking.quantity;
    booking.status = 'cancelled';
  }
  return { ...booking };
}

// The checkout form has no real card processing. The two demo cards from the screen
// become the two test tokens above. Any other number is not accepted.
export function tokenForCard(cardNumber) {
  const digits = String(cardNumber).replace(/\D/g, '');
  if (digits === '4242424242424242') return 'tok_success';
  if (digits === '4000000000000002') return 'tok_declined';
  return null;
}