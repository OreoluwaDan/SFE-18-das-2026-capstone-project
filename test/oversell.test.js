// S08: the last ticket is sold to only one person.
// Every booking below starts at the same moment, before any has finished.
import { afterEach, beforeEach, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { openDatabase } from '../src/db/connection.js';
import { createMockPaymentGateway } from '../src/lib/mockPaymentGateway.js';
import { createMemoryRepository } from '../src/repositories/memory.js';
import { createSqliteRepository } from '../src/repositories/sqlite.js';
import { createBookingService } from '../src/services/bookingService.js';
import { createEventService } from '../src/services/eventService.js';

let db;
let repository;
let events;
let bookings;

function setUp(repo) {
  repository = repo;
  events = createEventService({ repository });
  bookings = createBookingService({ repository, paymentGateway: createMockPaymentGateway() });
}

beforeEach(() => {
  db = openDatabase(':memory:');
  setUp(createSqliteRepository(db));
});
afterEach(() => db.close());

// A real user row, because the database needs the user to exist.
// The name is also the id, and the same name gives the same user.
async function person(name, role = 'attendee') {
  if (!(await repository.findUserById(name))) {
    await repository.insertUser({ id: name, email: `${name}@example.com`, role, passwordHash: 'not-a-hash' });
  }
  return { id: name, role };
}

async function tierWith(capacity) {
  const org = await person('org', 'organizer');
  const event = await events.createEvent(org, {
    title: 'Last Ticket Show',
    city: 'Lagos',
    startsAt: '2026-12-19T17:00:00Z',
  });
  const tier = await events.addTier(org, event.id, { name: 'General', priceCents: 5000, capacity });
  await events.publishEvent(org, event.id);
  return tier;
}

// Fires one booking per person at once. Returns 'booked' or the error code.
async function bookAll(tierId, people, quantity = 1) {
  // Make the users first, so only the bookings race each other.
  const attendees = [];
  for (let index = 1; index <= people; index += 1) attendees.push(await person(`attendee-${index}`));
  return Promise.all(
    attendees.map((attendee) =>
      bookings.book(attendee, { tierId, quantity }).then(
        () => 'booked',
        (error) => error.code,
      ),
    ),
  );
}

const count = (results, value) => results.filter((result) => result === value).length;
const storedTickets = (tierId) =>
  db.prepare('SELECT COALESCE(SUM(quantity), 0) AS n FROM bookings WHERE tierId = ?').get(tierId).n;

describe('S08: the last ticket', () => {
  test('50 people book the last seat: 1 booking, 49 SOLD_OUT, never oversold', async () => {
    const tier = await tierWith(1);
    const results = await bookAll(tier.id, 50);

    assert.equal(count(results, 'booked'), 1);
    assert.equal(count(results, 'SOLD_OUT'), 49);
    assert.equal((await repository.findTier(tier.id)).sold, 1);
    assert.equal(storedTickets(tier.id), 1);
  });

  test('50 people, 5 seats: exactly 5 bookings', async () => {
    const tier = await tierWith(5);
    const results = await bookAll(tier.id, 50);

    assert.equal(count(results, 'booked'), 5);
    assert.equal(count(results, 'SOLD_OUT'), 45);
    assert.equal(storedTickets(tier.id), 5);
  });

  test('requests for 2 seats never take the last single seat', async () => {
    const tier = await tierWith(3);
    const results = await bookAll(tier.id, 10, 2);

    assert.equal(count(results, 'booked'), 1);
    assert.equal(count(results, 'SOLD_OUT'), 9);
    assert.equal((await repository.findTier(tier.id)).sold, 2);
  });

  test('a refused booking leaves seats and bookings unchanged', async () => {
    const tier = await tierWith(1);
    await bookAll(tier.id, 1);
    await assert.rejects(bookings.book(await person('late'), { tierId: tier.id, quantity: 1 }), { code: 'SOLD_OUT' });
    assert.equal((await repository.findTier(tier.id)).sold, 1);
    assert.equal(storedTickets(tier.id), 1);
  });

  test('a cancelled seat can be booked again, and cancelling cannot oversell', async () => {
    const tier = await tierWith(1);
    const ada = await person('ada');
    const first = await bookings.book(ada, { tierId: tier.id, quantity: 1 });
    await bookings.cancel(ada, first.reference);
    assert.equal((await repository.findTier(tier.id)).sold, 0);

    const results = await bookAll(tier.id, 20);
    assert.equal(count(results, 'booked'), 1);
    assert.equal((await repository.findTier(tier.id)).sold, 1);
  });

  test('seats are given back if the booking cannot be saved', async () => {
    const tier = await tierWith(1);
    const failing = {
      ...repository,
      insertBooking: async () => {
        throw new Error('disk full');
      },
    };
    const service = createBookingService({
      repository: failing,
      paymentGateway: createMockPaymentGateway(),
    });
    await assert.rejects(service.book(await person('ada'), { tierId: tier.id, quantity: 1 }), /disk full/);
    assert.equal((await repository.findTier(tier.id)).sold, 0);
  });
});

describe('reserveSeats and releaseSeats', () => {
  test('reserve works up to capacity and refuses more, without changing anything', async () => {
    const tier = await tierWith(3);
    assert.equal(await repository.reserveSeats(tier.id, 2), true);
    assert.equal(await repository.reserveSeats(tier.id, 2), false);
    assert.equal((await repository.findTier(tier.id)).sold, 2);
    assert.equal(await repository.reserveSeats(tier.id, 1), true);
    assert.equal(await repository.reserveSeats('missing', 1), false);
  });

  test('release cannot take sold below 0', async () => {
    const tier = await tierWith(3);
    await repository.reserveSeats(tier.id, 1);
    assert.equal(await repository.releaseSeats(tier.id, 2), false);
    assert.equal(await repository.releaseSeats(tier.id, 1), true);
    assert.equal((await repository.findTier(tier.id)).sold, 0);
  });

  test('the in-memory repository follows the same rules', async () => {
    setUp(createMemoryRepository());
    const tier = await tierWith(1);
    const results = await bookAll(tier.id, 50);
    assert.equal(count(results, 'booked'), 1);
    assert.equal(count(results, 'SOLD_OUT'), 49);
    assert.equal((await repository.findTier(tier.id)).sold, 1);
    assert.equal(await repository.releaseSeats(tier.id, 2), false);
  });
});