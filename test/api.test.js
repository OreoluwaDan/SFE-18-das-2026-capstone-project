// API tests: each one starts the real server on a free port.
import { afterEach, beforeEach, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { createMockPaymentGateway } from '../src/lib/mockPaymentGateway.js';
import { createTicketingApp } from '../src/wiring.js';

let server;
let base;
let gateway;
// The login token of each test person: org is an organizer, ada and bayo are attendees.
let tokens;

async function signup(email, role) {
  const response = await fetch(`${base}/api/auth/signup`, {
    method: 'POST',
    body: JSON.stringify({ email, password: 'correct horse battery', role }),
  });
  return (await response.json()).token;
}

beforeEach(async () => {
  gateway = createMockPaymentGateway();
  server = createTicketingApp({ paymentGateway: gateway });
  await new Promise((resolve) => server.listen(0, resolve));
  base = `http://localhost:${server.address().port}`;
  tokens = {
    org: await signup('org@example.com', 'organizer'),
    ada: await signup('ada@example.com', 'attendee'),
    bayo: await signup('bayo@example.com', 'attendee'),
  };
});

afterEach(() => new Promise((resolve) => server.close(resolve)));

async function call(method, path, { user, body } = {}) {
  const response = await fetch(base + path, {
    method,
    headers: user ? { authorization: `Bearer ${tokens[user]}` } : {},
    body: body && JSON.stringify(body),
  });
  return { status: response.status, body: await response.json() };
}

function assertError(result, status, code) {
  assert.equal(result.status, status);
  assert.deepEqual(Object.keys(result.body.error), ['code', 'message']);
  assert.equal(result.body.error.code, code);
}

const details = {
  title: 'Lagos Tech Meetup',
  city: 'Lagos',
  venue: 'Yaba Hub',
  startsAt: '2026-12-05T17:00:00Z',
};

const createEvent = async (changes = {}) =>
  (await call('POST', '/api/events', { user: 'org', body: { ...details, ...changes } })).body;

const addTier = (eventId, changes = {}) =>
  call('POST', `/api/events/${eventId}/tiers`, {
    user: 'org',
    body: { name: 'General', priceCents: 500000, capacity: 100, ...changes },
  });

const publish = (eventId, action = 'publish') =>
  call('POST', `/api/events/${eventId}/${action}`, { user: 'org' });

const search = (query = '') => call('GET', `/api/events${query}`);
const titles = (result) => result.body.events.map((event) => event.title);

const book = (tierId, quantity, user = 'ada') =>
  call('POST', '/api/bookings', { user, body: { tierId, quantity } });

const pay = (reference, paymentToken = 'tok_success', user = 'ada') =>
  call('POST', `/api/bookings/${reference}/pay`, { user, body: { paymentToken } });

const cancel = (reference, user = 'ada') =>
  call('POST', `/api/bookings/${reference}/cancel`, { user });

async function publishedTier(capacity = 3) {
  const event = await createEvent();
  const tier = (await addTier(event.id, { capacity })).body;
  await publish(event.id);
  return { event, tier };
}

const seatsLeft = async (eventId) => (await call('GET', `/api/events/${eventId}`)).body.seatsLeft;

describe('API: events (S02 to S04)', () => {
  test('S02: creates a hidden draft with an id', async () => {
    const result = await call('POST', '/api/events', { user: 'org', body: details });
    assert.equal(result.status, 201);
    assert.equal(result.body.status, 'draft');
    assert.ok(result.body.id);
    assert.deepEqual(titles(await search()), []);
    assertError(await call('GET', `/api/events/${result.body.id}`), 404, 'NOT_FOUND');
  });

  test('S02: bad details are VALIDATION and nothing is saved', async () => {
    for (const change of [{ title: '' }, { city: '' }, { startsAt: '2026-02-30T10:00:00Z' }]) {
      const result = await call('POST', '/api/events', { user: 'org', body: { ...details, ...change } });
      assertError(result, 400, 'VALIDATION');
    }
    assertError(await call('POST', '/api/events', { user: 'org' }), 400, 'VALIDATION');
  });

  test('S03: adds a tier and rejects bad tiers and unknown events', async () => {
    const event = await createEvent();
    const result = await addTier(event.id);
    assert.equal(result.status, 201);
    assert.equal(result.body.sold, 0);
    assert.equal(result.body.seatsLeft, 100);
    assertError(await addTier(event.id, { priceCents: 1.5 }), 400, 'VALIDATION');
    assertError(await addTier(event.id, { capacity: 0 }), 400, 'VALIDATION');
    assertError(await addTier('missing'), 404, 'NOT_FOUND');
  });

  test('S04: publish shows it, unpublish hides it, no tiers is INVALID_STATE', async () => {
    const event = await createEvent();
    assertError(await publish(event.id), 409, 'INVALID_STATE');
    await addTier(event.id);
    assert.equal((await publish(event.id)).body.status, 'published');
    assert.deepEqual(titles(await search()), [details.title]);
    assert.equal((await publish(event.id, 'unpublish')).body.status, 'draft');
    assert.deepEqual(titles(await search()), []);
  });

test('changing data needs a login', async () => {
    assertError(await call('POST', '/api/events', { body: details }), 401, 'UNAUTHENTICATED');
    assertError(await call('POST', '/api/bookings', { body: {} }), 401, 'UNAUTHENTICATED');
  });
});

describe('API: search (S05)', () => {
  async function addPublished(changes, priceCents = 1000) {
    const event = await createEvent(changes);
    await addTier(event.id, { priceCents });
    await publish(event.id);
  }

  beforeEach(async () => {
    await addPublished({ title: 'Lagos Tech Meetup' }, 5000);
    await addPublished({ title: 'Abuja Jazz Night', city: 'Abuja', startsAt: '2026-12-06T17:00:00Z' }, 2000);
    await addPublished({ title: 'Costly Show', startsAt: '2026-12-07T17:00:00Z' }, 9000);
  });

  test('text and city ignore capital letters', async () => {
    assert.deepEqual(titles(await search('?q=JAZZ')), ['Abuja Jazz Night']);
    assert.deepEqual(titles(await search('?city=lagos')), ['Lagos Tech Meetup', 'Costly Show']);
  });

  test('maximum price with price sort, and date sort', async () => {
    assert.deepEqual(titles(await search('?maxPriceCents=5000&sort=price')), [
      'Abuja Jazz Night',
      'Lagos Tech Meetup',
    ]);
    assert.equal(titles(await search('?sort=date'))[0], 'Lagos Tech Meetup');
  });

  test('a date-only "to" includes that day', async () => {
    assert.deepEqual(titles(await search('?to=2026-12-05')), ['Lagos Tech Meetup']);
  });

  test('bad search values are VALIDATION', async () => {
    const queries = ['from=soon', 'maxPriceCents=1.5', 'maxPriceCents=', 'sort=magic', 'onlyAvailable=yes'];
    for (const query of queries) {
      assertError(await search(`?${query}`), 400, 'VALIDATION');
    }
  });

  test('the public never sees organizerId', async () => {
    assert.ok((await search()).body.events.every((event) => !('organizerId' in event)));
  });
});

describe('API: booking (S06)', () => {
  test('books 2 of 3 seats', async () => {
    const { event, tier } = await publishedTier(3);
    const result = await book(tier.id, 2);
    assert.equal(result.status, 201);
    assert.equal(result.body.status, 'pending');
    assert.equal(result.body.amountCents, 1000000);
    assert.equal(await seatsLeft(event.id), 1);
  });

  test('SOLD_OUT and bad quantities change nothing', async () => {
    const { event, tier } = await publishedTier(1);
    assertError(await book(tier.id, 2), 409, 'SOLD_OUT');
    for (const quantity of [0, -1, 1.5, 11]) {
      assertError(await book(tier.id, quantity), 400, 'VALIDATION');
    }
    assert.equal(await seatsLeft(event.id), 1);
  });

  test('drafts cannot be booked', async () => {
    const { event, tier } = await publishedTier();
    await publish(event.id, 'unpublish');
    assertError(await book(tier.id, 1), 409, 'INVALID_STATE');
  });
});

describe('API: pay (S07) and cancel', () => {
  async function pendingBooking() {
    const { event, tier } = await publishedTier(3);
    const { reference } = (await book(tier.id, 2)).body;
    return { event, reference };
  }

  test('a successful payment shows the reference', async () => {
    const { reference } = await pendingBooking();
    const result = await pay(reference);
    assert.equal(result.status, 200);
    assert.equal(result.body.status, 'paid');
    assert.equal(result.body.reference, reference);
    assert.ok(!('chargeId' in result.body));
  });

  test('after a decline the booking is pending and can be paid', async () => {
    const { reference } = await pendingBooking();
    assertError(await pay(reference, 'tok_declined'), 402, 'PAYMENT_DECLINED');
    assert.equal(gateway.chargeCount, 0);
    assert.equal((await pay(reference)).body.status, 'paid');
  });

  test('paying twice is refused and charges once', async () => {
    const { reference } = await pendingBooking();
    await pay(reference);
    assertError(await pay(reference), 409, 'INVALID_TRANSITION');
    assert.equal(gateway.chargeCount, 1);
  });

  test('a cancelled booking cannot be paid or cancelled again', async () => {
    const { event, reference } = await pendingBooking();
    assert.equal((await cancel(reference)).body.status, 'cancelled');
    assertError(await pay(reference), 409, 'INVALID_TRANSITION');
    assertError(await cancel(reference), 409, 'INVALID_TRANSITION');
    assert.equal(await seatsLeft(event.id), 3);
    assert.equal(gateway.chargeCount, 0);
  });

  test('a paid booking cannot be cancelled yet', async () => {
    const { event, reference } = await pendingBooking();
    await pay(reference);
    assertError(await cancel(reference), 409, 'INVALID_STATE');
    assert.equal(await seatsLeft(event.id), 1);
  });

  test('only the owner can pay or cancel', async () => {
    const { reference } = await pendingBooking();
    assertError(await pay(reference, 'tok_success', 'bayo'), 403, 'FORBIDDEN');
    assertError(await cancel(reference, 'bayo'), 403, 'FORBIDDEN');
    assertError(await pay('MISSING'), 404, 'NOT_FOUND');
    assert.equal(gateway.chargeCount, 0);
  });

  test('an unknown payment token is VALIDATION', async () => {
    const { reference } = await pendingBooking();
    assertError(await pay(reference, '4111'), 400, 'VALIDATION');
  });
});