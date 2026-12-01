// The booking rules, held in memory.
// Every function checks everything BEFORE it changes anything, so a failed
// call leaves the store exactly as it was.
// Functions return copies, so callers cannot change stored data by accident.

import { DomainError } from './errors.js';
import { summarizeEvent } from './eventSearch.js';
import { newId, newReference } from './ids.js';
import {
  assertCanPublish,
  assertSeatsAvailable,
  invalid,
  requireQuantity,
  requireText,
  validateEventDetails,
  validateTierDetails,
} from './validation.js';
import { Queue } from './waitlistQueue.js';

function requireStore(store) {
  const maps = ['events', 'tiers', 'bookingsByReference', 'waitlists'];
  if (!maps.every((name) => store?.[name] instanceof Map)) {
    throw invalid('A store made by createStore() is required');
  }
}

// Looks up an id in one of the store's Maps.
function findById(map, id, label) {
  requireText(id, `${label} id`);
  const record = map.get(id);
  if (!record) throw new DomainError('NOT_FOUND', `${label} not found`);
  return record;
}

function findStoredBooking(store, reference) {
  const key = requireText(reference, 'reference').toUpperCase();
  const booking = store.bookingsByReference.get(key);
  if (!booking) throw new DomainError('NOT_FOUND', 'Booking not found');
  return booking;
}

export function createStore() {
  return {
    events: new Map(), // event id -> event
    tiers: new Map(), // tier id -> tier
    bookingsByReference: new Map(), // reference -> booking
    waitlists: new Map(), // tier id -> Queue
  };
}

export function createEvent(store, details) {
  requireStore(store);
  const event = { id: newId(), ...validateEventDetails(details), status: 'draft' };
  store.events.set(event.id, event);
  return { ...event };
}

export function publishEvent(store, eventId) {
  requireStore(store);
  const event = findById(store.events, eventId, 'Event');
  assertCanPublish([...store.tiers.values()].filter((tier) => tier.eventId === eventId));
  event.status = 'published';
  return { ...event };
}

// Hides the event again. Its tiers and bookings are not changed.
export function unpublishEvent(store, eventId) {
  requireStore(store);
  const event = findById(store.events, eventId, 'Event');
  event.status = 'draft';
  return { ...event };
}

// One summary per event, with numbers worked out from its tiers.
export function listEventSummaries(store, { publishedOnly = true } = {}) {
  requireStore(store);
  if (typeof publishedOnly !== 'boolean') throw invalid('publishedOnly must be true or false');

  const events = [...store.events.values()].filter(
    (event) => !publishedOnly || event.status === 'published',
  );
  return events.map((event) =>
    summarizeEvent(event, [...store.tiers.values()].filter((tier) => tier.eventId === event.id)),
  );
}

export function addTier(store, eventId, details) {
  requireStore(store);
  findById(store.events, eventId, 'Event');

  const tier = { id: newId(), eventId, ...validateTierDetails(details), sold: 0 };
  store.tiers.set(tier.id, tier);
  store.waitlists.set(tier.id, new Queue());
  return { ...tier };
}

export function bookTickets(store, tierId, userId, quantity) {
  requireStore(store);
  const tier = findById(store.tiers, tierId, 'Ticket tier');
  const buyer = requireText(userId, 'userId');
  requireQuantity(quantity);

  assertSeatsAvailable(tier, quantity);

  let reference = newReference();
  while (store.bookingsByReference.has(reference)) reference = newReference();

  const booking = {
    id: newId(),
    reference,
    userId: buyer,
    tierId,
    quantity,
    amountCents: tier.priceCents * quantity,
    status: 'pending',
  };

  // All checks have passed. Only now do we change the store.
  tier.sold += quantity;
  store.bookingsByReference.set(reference, booking);
  return { ...booking };
}

// O(1) on average: one Map lookup, however many bookings there are.
export function findBookingByReference(store, reference) {
  requireStore(store);
  return { ...findStoredBooking(store, reference) };
}

export function cancelBooking(store, reference) {
  requireStore(store);
  const booking = findStoredBooking(store, reference);
  if (booking.status === 'cancelled') {
    throw new DomainError('INVALID_STATE', 'This booking is already cancelled');
  }
  const tier = findById(store.tiers, booking.tierId, 'Ticket tier');

  tier.sold -= booking.quantity;
  booking.status = 'cancelled';
  return { ...booking };
}

export function joinWaitlist(store, tierId, userId, quantity) {
  requireStore(store);
  const tier = findById(store.tiers, tierId, 'Ticket tier');
  const person = requireText(userId, 'userId');
  requireQuantity(quantity);
  if (tier.sold < tier.capacity) {
    throw new DomainError('NOT_SOLD_OUT', 'This tier still has seats, so book them instead');
  }

  const queue = store.waitlists.get(tierId);
  queue.enqueue({ userId: person, quantity });
  return { position: queue.size };
}

// Names the person at the front of the line. It does not remove them or give
// them seats. Returns undefined if nobody is waiting.
export function peekNextOnWaitlist(store, tierId) {
  requireStore(store);
  findById(store.tiers, tierId, 'Ticket tier');
  const next = store.waitlists.get(tierId).peek();
  return next && { ...next };
}