// SQLite tests: the repository, the database rules and keeping data.
import { afterEach, beforeEach, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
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

// A real user row, because the database needs the user to exist.
async function makeUser(repository, role, email) {
  const user = await repository.insertUser({ id: `${role}-${email}`, email, role, passwordHash: 'not-a-hash' });
  return { id: user.id, role: user.role };
}

async function addUsers(app) {
  app.org = await makeUser(app.repository, 'organizer', 'org@example.com');
  app.ada = await makeUser(app.repository, 'attendee', 'ada@example.com');
  return app;
}

async function publishedTier({ events, org }) {
  const event = await events.createEvent(org, details);
  const tier = await events.addTier(org, event.id, { name: 'General', priceCents: 5000, capacity: 3 });
  await events.publishEvent(org, event.id);
  return { event, tier };
}

describe('SQLite repository', () => {
  let db;
  let app;

  beforeEach(async () => {
    db = openDatabase(':memory:');
    app = await addUsers(servicesFor(db));
  });
  afterEach(() => db.close());

  test('the services create, search, book, pay and cancel', async () => {
    const { event, tier } = await publishedTier(app);
    assert.equal((await app.events.searchPublished({ city: 'lagos' })).length, 1);

    const first = await app.bookings.book(app.ada, { tierId: tier.id, quantity: 2 });
    const paid = await app.bookings.pay(app.ada, first.reference, { paymentToken: 'tok_success' });
    assert.equal(paid.status, 'paid');
    assert.ok((await app.repository.findBookingByReference(first.reference)).chargeId);

    const second = await app.bookings.book(app.ada, { tierId: tier.id, quantity: 1 });
    await app.bookings.cancel(app.ada, second.reference);
    assert.equal((await app.events.getPublishedEvent(event.id)).seatsLeft, 1);
  });

  test('a missing record is undefined, and an unpaid booking has no chargeId', async () => {
    assert.equal(await app.repository.findEvent('missing'), undefined);
    assert.equal(await app.repository.findTier('missing'), undefined);
    assert.equal(await app.repository.findBookingByReference('missing'), undefined);

    const { tier } = await publishedTier(app);
    const booking = await app.bookings.book(app.ada, { tierId: tier.id, quantity: 1 });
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
    const booking = await app.bookings.book(app.ada, { tierId: tier.id, quantity: 1 });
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
    const obrien = await makeUser(app.repository, 'organizer', "o'brien@example.com");
    const event = await app.events.createEvent(obrien, { ...details, title });
    assert.equal((await app.repository.findEvent(event.id)).title, title);
    assert.equal((await app.repository.listEvents()).length, 1);
  });
});

describe('users in SQLite', () => {
  test('a user is saved with a hash and found by id and by email', async () => {
    const db = openDatabase(':memory:');
    const { repository } = servicesFor(db);
    await repository.insertUser({ id: 'u1', email: 'ada@example.com', role: 'attendee', passwordHash: 'h' });
    assert.deepEqual(await repository.findUserById('u1'), {
      id: 'u1', email: 'ada@example.com', role: 'attendee', passwordHash: 'h',
    });
    assert.equal((await repository.findUserByEmail('ada@example.com')).id, 'u1');
    assert.equal(await repository.findUserByEmail('nobody@example.com'), undefined);
    await assert.rejects(
      repository.insertUser({ id: 'u2', email: 'ada@example.com', role: 'attendee', passwordHash: 'h' }),
      /UNIQUE constraint failed/,
    );
    await assert.rejects(
      repository.insertUser({ id: 'u3', email: 'x@example.com', role: 'admin', passwordHash: 'h' }),
      /CHECK constraint failed/,
    );
    db.close();
  });

  test('a database from before Build 7 gets the passwordHash column', () => {
    const folder = mkdtempSync(join(tmpdir(), 'ticketing-old-'));
    const path = join(folder, 'old.db');
    try {
      const old = new DatabaseSync(path);
      old.exec('CREATE TABLE users (id TEXT PRIMARY KEY NOT NULL, name TEXT, email TEXT UNIQUE, role TEXT) STRICT');
      old.exec("INSERT INTO users (id) VALUES ('old-user')");
      old.close();

      const db = openDatabase(path);
      const columns = db.prepare('PRAGMA table_info(users)').all().map((column) => column.name);
      assert.ok(columns.includes('passwordHash'));
      assert.equal(db.prepare('SELECT COUNT(*) AS n FROM users').get().n, 1);
      db.close();
    } finally {
      rmSync(folder, { recursive: true, force: true });
    }
  });
});

describe('bookings in SQLite from before Build 8', () => {
  test('an old bookings table gets createdAt, refundCents and expiredAt, and old rows are kept', () => {
    const folder = mkdtempSync(join(tmpdir(), 'ticketing-old8-'));
    const path = join(folder, 'old.db');
    try {
      const old = new DatabaseSync(path);
      old.exec(`CREATE TABLE bookings (
        id TEXT PRIMARY KEY NOT NULL, reference TEXT NOT NULL UNIQUE, userId TEXT NOT NULL,
        tierId TEXT NOT NULL, quantity INTEGER NOT NULL, amountCents INTEGER NOT NULL,
        status TEXT NOT NULL, chargeId TEXT) STRICT`);
      old.exec("INSERT INTO bookings VALUES ('b1', 'OLDREF22', 'u', 't', 1, 100, 'pending', NULL)");
      old.close();

      const db = openDatabase(path);
      const columns = db.prepare('PRAGMA table_info(bookings)').all().map((column) => column.name);
      for (const name of ['createdAt', 'refundCents', 'expiredAt']) assert.ok(columns.includes(name), name);
      assert.equal(db.prepare('SELECT COUNT(*) AS n FROM bookings').get().n, 1);
      assert.ok(db.prepare("SELECT name FROM sqlite_master WHERE name = 'waitlist_entries'").get());
      db.close();
    } finally {
      rmSync(folder, { recursive: true, force: true });
    }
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
      const eventId = await withServer(async (_, db) => (await publishedTier(await addUsers(servicesFor(db)))).event.id);
      const body = await withServer(async (base) =>
        (await fetch(`${base}/api/events/${eventId}`)).json());
      assert.equal(body.title, details.title);
      assert.equal(body.tiers.length, 1);
    } finally {
      rmSync(folder, { recursive: true, force: true });
    }
  });
});