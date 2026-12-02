// SQLite tests: the repository, the database rules and keeping data.
import { afterEach, beforeEach, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { openDatabase } from '../src/db/connection.js';
import { createMockPaymentGateway } from '../src/lib/mockPaymentGateway.js';
import { createSqliteRepository } from '../src/repositories/sqlite.js';
import { createBookingService } from '../src/services/bookingService.js';
import { createEventService } from '../src/services/eventService.js';
import { createTicketingApp } from '../src/wiring.js';

const details = { title: 'Lagos Tech Meetup', city: 'Lagos', startsAt: '2026-12-19T17:00:00Z' };

function servicesFor(db) {
  const repository = createSqliteRepository(db);
  return {
    repository,
    events: createEventService({ repository }),
    bookings: createBookingService({ repository, paymentGateway: createMockPaymentGateway() }),
  };
}

async function publishedTier({ events }) {
  const event = await events.createEvent('org', details);
  const tier = await events.addTier('org', event.id, { name: 'General', priceCents: 5000, capacity: 3 });
  await events.publishEvent('org', event.id);
  return { event, tier };
}

describe('SQLite repository', () => {
  let db;
  let app;

  beforeEach(() => {
    db = openDatabase(':memory:');
    app = servicesFor(db);
  });
  afterEach(() => db.close());

  test('the services create, search, book, pay and cancel', async () => {
    const { event, tier } = await publishedTier(app);
    assert.equal((await app.events.searchPublished({ city: 'lagos' })).length, 1);

    const first = await app.bookings.book('ada', { tierId: tier.id, quantity: 2 });
    const paid = await app.bookings.pay('ada', first.reference, { paymentToken: 'tok_success' });
    assert.equal(paid.status, 'paid');
    assert.ok((await app.repository.findBookingByReference(first.reference)).chargeId);

    const second = await app.bookings.book('ada', { tierId: tier.id, quantity: 1 });
    await app.bookings.cancel('ada', second.reference);
    assert.equal((await app.events.getPublishedEvent(event.id)).seatsLeft, 1);
  });

  test('a missing record is undefined, and an unpaid booking has no chargeId', async () => {
    assert.equal(await app.repository.findEvent('missing'), undefined);
    assert.equal(await app.repository.findTier('missing'), undefined);
    assert.equal(await app.repository.findBookingByReference('missing'), undefined);

    const { tier } = await publishedTier(app);
    const booking = await app.bookings.book('ada', { tierId: tier.id, quantity: 1 });
    assert.deepEqual(await app.repository.findBookingByReference(booking.reference), booking);
  });

  test('the database keeps sold between 0 and capacity', async () => {
    const { tier } = await publishedTier(app);
    for (const sold of [-1, 4]) {
      await assert.rejects(app.repository.updateTier({ ...tier, sold }), /CHECK constraint failed/);
    }
    assert.equal((await app.repository.findTier(tier.id)).sold, 0);
  });

  test('the database rejects unknown links and a repeated reference', async () => {
    const { tier } = await publishedTier(app);
    const booking = await app.bookings.book('ada', { tierId: tier.id, quantity: 1 });
    await assert.rejects(
      app.repository.insertBooking({ ...booking, id: 'other' }),
      /UNIQUE constraint failed/,
    );
    await assert.rejects(
      app.repository.insertBooking({ ...booking, id: 'other', reference: 'OTHER', tierId: 'missing' }),
      /FOREIGN KEY constraint failed/,
    );
  });

  test('text that looks like SQL is stored as ordinary text', async () => {
    const title = "x'); DROP TABLE events; --";
    const event = await app.events.createEvent("o'brien", { ...details, title });
    assert.equal((await app.repository.findEvent(event.id)).title, title);
    assert.equal((await app.repository.listEvents()).length, 1);
  });
});

describe('data survives a restart', () => {
  test('a new server on the same file still has the event', async () => {
    const folder = mkdtempSync(join(tmpdir(), 'ticketing-'));
    const path = join(folder, 'test.db');

    // Runs one server on the file, then shuts down the server and database.
    async function withServer(work) {
      const db = openDatabase(path);
      const server = createTicketingApp({ repository: createSqliteRepository(db) });
      await new Promise((resolve) => server.listen(0, resolve));
      try {
        return await work(`http://localhost:${server.address().port}`, db);
      } finally {
        await new Promise((resolve) => server.close(resolve));
        db.close();
      }
    }

    try {
      const eventId = await withServer(async (_, db) => (await publishedTier(servicesFor(db))).event.id);
      const body = await withServer(async (base) =>
        (await fetch(`${base}/api/events/${eventId}`)).json());
      assert.equal(body.title, details.title);
      assert.equal(body.tiers.length, 1);
    } finally {
      rmSync(folder, { recursive: true, force: true });
    }
  });
});