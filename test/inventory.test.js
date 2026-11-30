import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import {
  createStore,
  createEvent,
  addTier,
  publishEvent,
  unpublishEvent,
  listEventSummaries,
  bookTickets,
  cancelBooking,
  joinWaitlist,
} from '../src/domain/inventory.js';

const details = {
  title: 'Lagos Tech Meetup',
  city: 'Lagos',
  venue: 'Yaba Hub',
  startsAt: '2026-12-05T17:00:00Z',
};
const general = { name: 'General', priceCents: 500_000, capacity: 100 };

// A fresh store with one draft event, so tests never share data.
function setup() {
  const store = createStore();
  const event = createEvent(store, details);
  return { store, event };
}

describe('S02: create an event', () => {
  test('1: a new event is a draft with an id and is not public', () => {
    const { store, event } = setup();
    assert.equal(event.status, 'draft');
    assert.ok(event.id);
    assert.notEqual(createEvent(store, details).id, event.id);
    assert.deepEqual(listEventSummaries(store), []);
  });

  test('2: missing or unreal details are rejected and nothing is saved', () => {
    const store = createStore();
    const bad = [{ title: '' }, { city: undefined }, { startsAt: '2026-02-30T10:00:00Z' }];
    for (const change of bad) {
      assert.throws(() => createEvent(store, { ...details, ...change }), { code: 'VALIDATION' });
    }
    assert.equal(store.events.size, 0);
  });
});

describe('S03: add ticket tiers', () => {
  test('1: a new tier has 0 sold and 100 seats left', () => {
    const { store, event } = setup();
    const tier = addTier(store, event.id, general);
    assert.equal(tier.sold, 0);
    assert.equal(listEventSummaries(store, { publishedOnly: false })[0].seatsLeft, 100);
  });

  test('2: a fractional price or capacity below 1 is VALIDATION', () => {
    const { store, event } = setup();
    for (const change of [{ priceCents: 10.5 }, { capacity: 0 }]) {
      assert.throws(() => addTier(store, event.id, { ...general, ...change }), { code: 'VALIDATION' });
    }
    assert.equal(store.tiers.size, 0);
  });

  test('3: an unknown event is NOT_FOUND', () => {
    const { store } = setup();
    assert.throws(() => addTier(store, 'missing', general), { code: 'NOT_FOUND' });
  });
});

describe('S04: publish and unpublish', () => {
  test('1: publishing a draft with a tier makes it public', () => {
    const { store, event } = setup();
    addTier(store, event.id, general);
    assert.equal(publishEvent(store, event.id).status, 'published');
    assert.deepEqual(listEventSummaries(store).map((item) => item.id), [event.id]);
  });

  test('2: publishing with no tiers is INVALID_STATE and it stays hidden', () => {
    const { store, event } = setup();
    assert.throws(() => publishEvent(store, event.id), { code: 'INVALID_STATE' });
    assert.equal(store.events.get(event.id).status, 'draft');
    assert.deepEqual(listEventSummaries(store), []);
  });

  test('3: unpublishing makes it a hidden draft without deleting anything', () => {
    const { store, event } = setup();
    const tier = addTier(store, event.id, general);
    publishEvent(store, event.id);
    const booking = bookTickets(store, tier.id, 'ada', 1);
    assert.equal(unpublishEvent(store, event.id).status, 'draft');
    assert.deepEqual(listEventSummaries(store), []);
    assert.ok(store.events.has(event.id));
    assert.equal(store.bookingsByReference.get(booking.reference).status, 'pending');
  });
});

describe('event summaries', () => {
  test('use the cheapest tier and add up seats from that event only', () => {
    const { store, event } = setup();
    const other = createEvent(store, details);
    addTier(store, event.id, general);
    addTier(store, event.id, { name: 'Early', priceCents: 200_000, capacity: 20 });
    addTier(store, other.id, { name: 'Other', priceCents: 1, capacity: 5 });
    const [first] = listEventSummaries(store, { publishedOnly: false });
    assert.equal(first.tierCount, 2);
    assert.equal(first.minPriceCents, 200_000);
    assert.equal(first.seatsLeft, 120);
  });

  test('an event with no tiers has no price, and an empty store gives []', () => {
    const { store } = setup();
    assert.equal(listEventSummaries(store, { publishedOnly: false })[0].minPriceCents, null);
    assert.deepEqual(listEventSummaries(createStore()), []);
  });
});

describe('S06: book tickets', () => {
  // A published event whose tier has the given number of seats.
  function published(capacity) {
    const { store, event } = setup();
    const tier = addTier(store, event.id, { ...general, capacity });
    publishEvent(store, event.id);
    return { store, tier };
  }

  test('1: booking 2 of 3 makes a pending booking and leaves 1 seat', () => {
    const { store, tier } = published(3);
    const booking = bookTickets(store, tier.id, 'ada', 2);
    assert.equal(booking.status, 'pending');
    assert.equal(booking.quantity, 2);
    assert.equal(booking.amountCents, 1_000_000);
    assert.equal(listEventSummaries(store)[0].seatsLeft, 1);
  });

  test('2: asking for 2 when 1 is left is SOLD_OUT and changes nothing', () => {
    const { store, tier } = published(1);
    assert.throws(() => bookTickets(store, tier.id, 'ada', 2), { code: 'SOLD_OUT' });
    assert.equal(store.tiers.get(tier.id).sold, 0);
    assert.equal(store.bookingsByReference.size, 0);
  });

  test('3: quantities 0, negative, fractional and over 10 are VALIDATION', () => {
    const { store, tier } = published(100);
    for (const quantity of [0, -1, 1.5, 11]) {
      assert.throws(() => bookTickets(store, tier.id, 'ada', quantity), { code: 'VALIDATION' });
    }
    assert.equal(store.bookingsByReference.size, 0);
  });
});

describe('other Build 1 error codes', () => {
  test('cancelling twice is INVALID_STATE and releases seats once', () => {
    const { store, event } = setup();
    const tier = addTier(store, event.id, general);
    const booking = bookTickets(store, tier.id, 'ada', 2);
    cancelBooking(store, booking.reference);
    assert.throws(() => cancelBooking(store, booking.reference), { code: 'INVALID_STATE' });
    assert.equal(store.tiers.get(tier.id).sold, 0);
  });

  test('joining a waitlist while seats remain is NOT_SOLD_OUT', () => {
    const { store, event } = setup();
    const tier = addTier(store, event.id, general);
    assert.throws(() => joinWaitlist(store, tier.id, 'ada', 1), { code: 'NOT_SOLD_OUT' });
  });
});