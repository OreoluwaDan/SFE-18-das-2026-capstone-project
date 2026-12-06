// Build 8 tests: the refund policy, cancelling paid bookings, expiry and the waitlist.
// Every test controls the clock, so nothing here waits for real time.
import { afterEach, beforeEach, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { calculateRefund } from '../src/domain/refundPolicy.js';
import { BOOKING_HOLD_MS, OFFER_HOLD_MS } from '../src/domain/timing.js';
import { openDatabase } from '../src/db/connection.js';
import { createManualClock } from '../src/lib/clock.js';
import { createMockPaymentGateway } from '../src/lib/mockPaymentGateway.js';
import { createMemoryRepository } from '../src/repositories/memory.js';
import { createSqliteRepository } from '../src/repositories/sqlite.js';
import { createTicketingApp } from '../src/wiring.js';

const SECRET = 'test-secret-test-secret-test-1234';
const START = Date.parse('2026-12-01T09:00:00Z');
const MINUTE = 60 * 1000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

describe('calculateRefund: every boundary', () => {
  const startsAt = '2026-12-20T12:00:00Z';
  const start = Date.parse(startsAt);
  const refund = (msBefore, amountCents = 500000) =>
    calculateRefund({ amountCents, startsAt, now: start - msBefore });

  test('7 days or more is 100%, and exactly 7 days is 100%', () => {
    assert.deepEqual(refund(10 * DAY), { percent: 100, refundCents: 500000 });
    assert.deepEqual(refund(7 * DAY), { percent: 100, refundCents: 500000 });
  });
  test('6 days 23 hours is 50%', () => {
    assert.deepEqual(refund(7 * DAY - HOUR), { percent: 50, refundCents: 250000 });
    assert.deepEqual(refund(3 * DAY), { percent: 50, refundCents: 250000 });
  });
  test('exactly 2 days is 50%', () => {
    assert.deepEqual(refund(2 * DAY), { percent: 50, refundCents: 250000 });
  });
  test('1 day 23 hours is 0%, and 1 day is 0%', () => {
    assert.deepEqual(refund(2 * DAY - HOUR), { percent: 0, refundCents: 0 });
    assert.deepEqual(refund(DAY), { percent: 0, refundCents: 0 });
    assert.deepEqual(refund(1), { percent: 0, refundCents: 0 });
  });
  test('a started event throws EVENT_STARTED, including the exact start time', () => {
    for (const msBefore of [0, -1, -DAY]) {
      assert.throws(() => refund(msBefore), (error) => error.code === 'EVENT_STARTED');
    }
  });
  test('a fraction of a kobo is never paid back (Math.floor)', () => {
    assert.equal(refund(3 * DAY, 1001).refundCents, 500);
    assert.equal(refund(3 * DAY, 1).refundCents, 0);
    assert.equal(refund(10 * DAY, 1001).refundCents, 1001);
  });
  test('bad input is refused', () => {
    for (const amountCents of [-1, 1.5, '100', NaN, undefined]) {
      assert.throws(() => calculateRefund({ amountCents, startsAt, now: start - 10 * DAY }), RangeError);
    }
    assert.throws(() => calculateRefund({ amountCents: 100, startsAt: 'soon', now: START }), RangeError);
  });
});

describe('the manual clock', () => {
  test('it starts where we say and moves only when told', () => {
    const clock = createManualClock(1000);
    assert.equal(clock(), 1000);
    assert.equal(clock.advance(500), 1500);
    assert.equal(clock(), 1500);
    clock.set(7);
    assert.equal(clock(), 7);
  });
});

// The same tests run on the in-memory repository and on SQLite.
const repositories = {
  memory: () => ({ repository: createMemoryRepository(), close() {} }),
  sqlite: () => {
    const db = openDatabase(':memory:');
    return { repository: createSqliteRepository(db), close: () => db.close() };
  },
};

for (const [repositoryName, makeRepository] of Object.entries(repositories)) {
  describe(`Build 8 on ${repositoryName}: refunds, expiry and the waitlist`, () => {
    let server;
    let base;
    let clock;
    let gateway;
    let store;
    let org;

    // While `barrier` is set, a booking lookup waits until TWO requests have both looked
    // the booking up. That forces both to see the old status before either changes it,
    // which is the worst case for the compare and set.
    let barrier = null;

    beforeEach(async () => {
      clock = createManualClock(START);
      gateway = createMockPaymentGateway();
      store = makeRepository();
      barrier = null;
      const real = store.repository;
      const repository = {
        ...real,
        async findBookingByReference(reference) {
          const booking = await real.findBookingByReference(reference);
          if (barrier) await barrier();
          return booking;
        },
      };
      server = createTicketingApp({
        repository,
        paymentGateway: gateway,
        authSecret: SECRET,
        now: clock,
      });
      await new Promise((resolve) => server.listen(0, resolve));
      base = `http://localhost:${server.address().port}`;
      org = await tokenOf('org@example.com', 'organizer');
    });
    afterEach(async () => {
      await new Promise((resolve) => server.close(resolve));
      store.close();
    });

    async function call(method, path, { token, body } = {}) {
      const response = await fetch(base + path, {
        method,
        headers: token ? { authorization: `Bearer ${token}` } : {},
        body: body && JSON.stringify(body),
      });
      return { status: response.status, body: await response.json() };
    }
    function assertError(result, status, code) {
      assert.equal(result.status, status, JSON.stringify(result.body));
      assert.equal(result.body.error.code, code);
    }
    async function tokenOf(email, role = 'attendee') {
      const result = await call('POST', '/api/auth/signup', {
        body: { email, password: 'correct horse battery', role },
      });
      return result.body.token;
    }

    // A published event that starts `daysAway` days from the clock's "now".
    async function publishedTier({ capacity = 3, priceCents = 500000, daysAway = 10 } = {}) {
      const startsAt = new Date(clock() + daysAway * DAY).toISOString();
      const event = (await call('POST', '/api/events', {
        token: org,
        body: { title: 'Lagos Tech Meetup', city: 'Lagos', venue: 'Yaba Hub', startsAt },
      })).body;
      const tier = (await call('POST', `/api/events/${event.id}/tiers`, {
        token: org,
        body: { name: 'General', priceCents, capacity },
      })).body;
      await call('POST', `/api/events/${event.id}/publish`, { token: org });
      return { event, tier };
    }
    const seatsLeft = async (eventId) => (await call('GET', `/api/events/${eventId}`)).body.seatsLeft;
    const book = (token, tierId, quantity = 1) =>
      call('POST', '/api/bookings', { token, body: { tierId, quantity } });
    const pay = (token, reference) =>
      call('POST', `/api/bookings/${reference}/pay`, { token, body: { paymentToken: 'tok_success' } });
    const cancel = (token, reference) => call('POST', `/api/bookings/${reference}/cancel`, { token });
    const myBooking = async (token, reference) => (await call('GET', `/api/bookings/${reference}`, { token })).body;
    const join = (token, tierId) => call('POST', '/api/waitlist', { token, body: { tierId } });
    const myEntries = async (token) => (await call('GET', '/api/waitlist', { token })).body.entries;
    const accept = (token, id) => call('POST', `/api/waitlist/${id}/accept`, { token });
    const maintenance = () => server.runMaintenance();

    async function paidBooking(token, { daysAway, quantity = 2, priceCents = 500000, capacity = 3 } = {}) {
      const { event, tier } = await publishedTier({ daysAway, capacity, priceCents });
      const { reference } = (await book(token, tier.id, quantity)).body;
      await pay(token, reference);
      return { event, tier, reference };
    }

    // ---- S09: cancel and refund

    test('S09: an event 10 days away refunds 100% and gives the seats back once', async () => {
      const ada = await tokenOf('ada@example.com');
      const { event, reference } = await paidBooking(ada, { daysAway: 10 });
      assert.equal(await seatsLeft(event.id), 1);

      const result = await cancel(ada, reference);
      assert.equal(result.status, 200);
      assert.equal(result.body.status, 'refunded');
      assert.equal(result.body.refundCents, 1000000);
      assert.equal(gateway.refundedCents, 1000000);
      assert.equal(await seatsLeft(event.id), 3);
      assert.ok(!('chargeId' in result.body));
    });

    test('S09: an event 3 days away refunds 50%', async () => {
      const ada = await tokenOf('ada@example.com');
      const { event, reference } = await paidBooking(ada, { daysAway: 3 });
      const result = await cancel(ada, reference);
      assert.equal(result.body.status, 'refunded');
      assert.equal(result.body.refundCents, 500000);
      assert.equal(gateway.refundedCents, 500000);
      assert.equal(await seatsLeft(event.id), 3);
    });

    test('S09: an event 1 day away refunds nothing, but the seats are still released', async () => {
      const ada = await tokenOf('ada@example.com');
      const { event, reference } = await paidBooking(ada, { daysAway: 1 });
      const result = await cancel(ada, reference);
      assert.equal(result.body.status, 'cancelled');
      assert.ok(!('refundCents' in result.body));
      assert.equal(gateway.refundCount, 0);
      assert.equal(await seatsLeft(event.id), 3);
    });

    test('S09: the boundary at exactly 7 days and 6 days 23 hours, through the API', async () => {
      const ada = await tokenOf('ada@example.com');
      const exact = await paidBooking(ada, { daysAway: 7, quantity: 1 });
      assert.equal((await cancel(ada, exact.reference)).body.refundCents, 500000);

      const justUnder = await paidBooking(ada, { daysAway: 7 - 1 / 24, quantity: 1 });
      assert.equal((await cancel(ada, justUnder.reference)).body.refundCents, 250000);
    });

    test('S09: cancelling twice is refused and the seats are not released twice', async () => {
      const ada = await tokenOf('ada@example.com');
      const { event, reference } = await paidBooking(ada, { daysAway: 10 });
      assert.equal((await cancel(ada, reference)).status, 200);
      assertError(await cancel(ada, reference), 409, 'INVALID_TRANSITION');
      assert.equal(await seatsLeft(event.id), 3);
      assert.equal(gateway.refundCount, 1);
      assert.equal(gateway.refundedCents, 1000000);
    });

    test('S09: two cancels at the same moment refund once and release the seats once', async () => {
      const ada = await tokenOf('ada@example.com');
      const { event, reference } = await paidBooking(ada, { daysAway: 10 });
      const results = await Promise.all([cancel(ada, reference), cancel(ada, reference)]);
      assert.deepEqual(results.map((r) => r.status).sort(), [200, 409]);
      assert.equal(gateway.refundCount, 1);
      assert.equal(await seatsLeft(event.id), 3);
    });

    test('S09: two cancels that both read the booking as paid still refund and release once', async () => {
      const ada = await tokenOf('ada@example.com');
      const { event, reference } = await paidBooking(ada, { daysAway: 10 });
      let waiting = 0;
      let release;
      const both = new Promise((resolve) => { release = resolve; });
      barrier = async () => {
        waiting += 1;
        if (waiting >= 2) release();
        await both;
      };
      const results = await Promise.all([cancel(ada, reference), cancel(ada, reference)]);
      barrier = null;
      assert.deepEqual(results.map((r) => r.status).sort(), [200, 409]);
      assert.equal(gateway.refundCount, 1);
      assert.equal(await seatsLeft(event.id), 3);
    });

    test('S09: an event that has started cannot be cancelled and nothing changes', async () => {
      const ada = await tokenOf('ada@example.com');
      const { event, reference } = await paidBooking(ada, { daysAway: 3 });
      clock.advance(3 * DAY);
      // The login lasted 2 hours, so sign in again.
      const again = (await call('POST', '/api/auth/login', {
        body: { email: 'ada@example.com', password: 'correct horse battery' },
      })).body.token;
      assertError(await cancel(again, reference), 409, 'EVENT_STARTED');
      assert.equal((await myBooking(again, reference)).status, 'paid');
      assert.equal(await seatsLeft(event.id), 1);
      assert.equal(gateway.refundCount, 0);
    });

    test('S09: the refund preview shows the amount and changes nothing', async () => {
      const ada = await tokenOf('ada@example.com');
      const { event, reference } = await paidBooking(ada, { daysAway: 3 });
      const preview = await call('GET', `/api/bookings/${reference}/refund-preview`, { token: ada });
      assert.equal(preview.status, 200);
      assert.deepEqual(preview.body, {
        reference, amountCents: 1000000, percent: 50, refundCents: 500000, paid: true,
      });
      assert.equal((await myBooking(ada, reference)).status, 'paid');
      assert.equal(await seatsLeft(event.id), 1);
      assert.equal(gateway.refundCount, 0);
    });

    test('S09: the preview for an unpaid booking is 0, and for a cancelled one it is refused', async () => {
      const ada = await tokenOf('ada@example.com');
      const { tier } = await publishedTier();
      const { reference } = (await book(ada, tier.id, 1)).body;
      const preview = await call('GET', `/api/bookings/${reference}/refund-preview`, { token: ada });
      assert.equal(preview.body.refundCents, 0);
      assert.equal(preview.body.paid, false);
      await cancel(ada, reference);
      assertError(await call('GET', `/api/bookings/${reference}/refund-preview`, { token: ada }), 409, 'INVALID_TRANSITION');
    });

    test('S09: another attendee cannot cancel or preview a paid booking', async () => {
      const ada = await tokenOf('ada@example.com');
      const bayo = await tokenOf('bayo@example.com');
      const { reference } = await paidBooking(ada, { daysAway: 10 });
      assertError(await cancel(bayo, reference), 403, 'FORBIDDEN');
      assertError(await call('GET', `/api/bookings/${reference}/refund-preview`, { token: bayo }), 403, 'FORBIDDEN');
      assert.equal(gateway.refundCount, 0);
    });

    // ---- S10: unpaid bookings expire

    test('S10: a pending booking older than the hold is cancelled and its seats released once', async () => {
      const ada = await tokenOf('ada@example.com');
      const { event, tier } = await publishedTier();
      const { reference } = (await book(ada, tier.id, 2)).body;
      assert.equal(await seatsLeft(event.id), 1);

      clock.advance(BOOKING_HOLD_MS);
      assert.deepEqual(await maintenance(), { expiredBookings: 1, expiredOffers: 0 });
      assert.equal((await myBooking(ada, reference)).status, 'cancelled');
      assert.equal(await seatsLeft(event.id), 3);

      // Running it again changes nothing.
      assert.deepEqual(await maintenance(), { expiredBookings: 0, expiredOffers: 0 });
      assert.equal(await seatsLeft(event.id), 3);
    });

    test('S10: one millisecond before the hold ends nothing expires', async () => {
      const ada = await tokenOf('ada@example.com');
      const { event, tier } = await publishedTier();
      const { reference } = (await book(ada, tier.id, 2)).body;
      clock.advance(BOOKING_HOLD_MS - 1);
      assert.deepEqual(await maintenance(), { expiredBookings: 0, expiredOffers: 0 });
      assert.equal((await myBooking(ada, reference)).status, 'pending');
      assert.equal(await seatsLeft(event.id), 1);
      assert.equal((await pay(ada, reference)).status, 200);
    });

    test('S10: paying an expired booking is BOOKING_EXPIRED, with or without the job having run', async () => {
      const ada = await tokenOf('ada@example.com');
      const { event, tier } = await publishedTier();
      const first = (await book(ada, tier.id, 1)).body.reference;
      const second = (await book(ada, tier.id, 1)).body.reference;

      clock.advance(BOOKING_HOLD_MS);
      // The job has not run: paying still fails, and the seat is given back right away.
      assertError(await pay(ada, first), 409, 'BOOKING_EXPIRED');
      assert.equal(await seatsLeft(event.id), 2);

      // After the job has run: the same error.
      await maintenance();
      assertError(await pay(ada, second), 409, 'BOOKING_EXPIRED');
      assert.equal(await seatsLeft(event.id), 3);
      assert.equal(gateway.chargeCount, 0);
    });

    test('S10: a paid booking is never expired', async () => {
      const ada = await tokenOf('ada@example.com');
      const { event, reference } = await paidBooking(ada, { daysAway: 10 });
      clock.advance(BOOKING_HOLD_MS * 5);
      assert.deepEqual(await maintenance(), { expiredBookings: 0, expiredOffers: 0 });
      assert.equal((await myBooking(ada, reference)).status, 'paid');
      assert.equal(await seatsLeft(event.id), 1);
    });

    test('S10: cancelling a booking that already expired does not release seats again', async () => {
      const ada = await tokenOf('ada@example.com');
      const { event, tier } = await publishedTier();
      const { reference } = (await book(ada, tier.id, 2)).body;
      clock.advance(BOOKING_HOLD_MS);
      await maintenance();
      assertError(await cancel(ada, reference), 409, 'INVALID_TRANSITION');
      assert.equal(await seatsLeft(event.id), 3);
    });

    // ---- S11: join the waitlist

    test('S11: a sold-out tier lets people join, at the end of the line', async () => {
      const ada = await tokenOf('ada@example.com');
      const bayo = await tokenOf('bayo@example.com');
      const cleo = await tokenOf('cleo@example.com');
      const { tier } = await publishedTier({ capacity: 1 });
      await book(ada, tier.id, 1);

      const first = await join(bayo, tier.id);
      const second = await join(cleo, tier.id);
      assert.equal(first.status, 201);
      assert.equal(first.body.status, 'waiting');
      assert.equal(first.body.position, 1);
      assert.equal(second.body.position, 2);
      assert.equal(first.body.tierName, 'General');
    });

    test('S11: a tier with seats left is NOT_SOLD_OUT', async () => {
      const ada = await tokenOf('ada@example.com');
      const { tier } = await publishedTier({ capacity: 2 });
      await book(ada, tier.id, 1);
      assertError(await join(ada, tier.id), 409, 'NOT_SOLD_OUT');
    });

    test('S11: joining twice is ALREADY_ON_WAITLIST', async () => {
      const ada = await tokenOf('ada@example.com');
      const bayo = await tokenOf('bayo@example.com');
      const { tier } = await publishedTier({ capacity: 1 });
      await book(ada, tier.id, 1);
      assert.equal((await join(bayo, tier.id)).status, 201);
      assertError(await join(bayo, tier.id), 409, 'ALREADY_ON_WAITLIST');
      assert.equal((await myEntries(bayo)).length, 1);
    });

    test('S11: joining needs a login and a real, published tier', async () => {
      const ada = await tokenOf('ada@example.com');
      const { tier } = await publishedTier({ capacity: 1 });
      assertError(await join(undefined, tier.id), 401, 'UNAUTHENTICATED');
      assertError(await join(ada, 'missing'), 404, 'NOT_FOUND');
      assertError(await call('POST', '/api/waitlist', { token: ada, body: {} }), 400, 'VALIDATION');
    });

    // ---- S12: offers, in order, for a limited time

    // Three people wait for a one-seat tier that Ada holds. Returns what the tests need.
    async function lineOfThree() {
      const ada = await tokenOf('ada@example.com');
      const [a, b, c] = [
        await tokenOf('a@example.com'),
        await tokenOf('b@example.com'),
        await tokenOf('c@example.com'),
      ];
      const { event, tier } = await publishedTier({ capacity: 1 });
      const { reference } = (await book(ada, tier.id, 1)).body;
      for (const token of [a, b, c]) assert.equal((await join(token, tier.id)).status, 201);
      return { ada, a, b, c, event, tier, reference };
    }
    const statusOf = async (token) => (await myEntries(token))[0].status;

    test('S12: a freed seat is offered to the first person only, and held for them', async () => {
      const { ada, a, b, c, event, tier, reference } = await lineOfThree();
      await cancel(ada, reference);

      const offer = (await myEntries(a))[0];
      assert.equal(offer.status, 'offered');
      assert.equal(offer.offerExpiresAt, new Date(clock() + OFFER_HOLD_MS).toISOString());
      assert.equal(await statusOf(b), 'waiting');
      assert.equal(await statusOf(c), 'waiting');
      assert.equal((await myEntries(b))[0].position, 1);
      assert.equal((await myEntries(c))[0].position, 2);

      // The seat is held for A: nobody else can book it, and the page shows none left.
      assert.equal(await seatsLeft(event.id), 0);
      assertError(await book(b, tier.id, 1), 409, 'SOLD_OUT');
    });

    test('S12: accepting makes an unpaid booking that can be paid', async () => {
      const { ada, a, event, reference } = await lineOfThree();
      await cancel(ada, reference);
      const entry = (await myEntries(a))[0];

      const result = await accept(a, entry.id);
      assert.equal(result.status, 201);
      assert.equal(result.body.status, 'pending');
      assert.equal(result.body.quantity, 1);
      assert.equal(await statusOf(a), 'accepted');
      assert.equal((await myEntries(a))[0].bookingReference, result.body.reference);
      assert.equal(await seatsLeft(event.id), 0);
      assert.equal((await pay(a, result.body.reference)).body.status, 'paid');
    });

    test('S12: if A does not accept in time, the seat passes to B', async () => {
      const { ada, a, b, c, event, reference } = await lineOfThree();
      await cancel(ada, reference);

      clock.advance(OFFER_HOLD_MS);
      assert.deepEqual(await maintenance(), { expiredBookings: 0, expiredOffers: 1 });
      assert.equal(await statusOf(a), 'expired');
      assert.equal(await statusOf(b), 'offered');
      assert.equal(await statusOf(c), 'waiting');
      assert.equal(await seatsLeft(event.id), 0);

      // And again: B does not accept, so C is offered it.
      clock.advance(OFFER_HOLD_MS);
      await maintenance();
      assert.equal(await statusOf(b), 'expired');
      assert.equal(await statusOf(c), 'offered');
    });

    test('S12: one millisecond before the deadline A can still accept', async () => {
      const { ada, a, reference } = await lineOfThree();
      await cancel(ada, reference);
      clock.advance(OFFER_HOLD_MS - 1);
      await maintenance();
      assert.equal(await statusOf(a), 'offered');
      assert.equal((await accept(a, (await myEntries(a))[0].id)).status, 201);
    });

    test('S12: an expired offer cannot be accepted, whether the job ran or not', async () => {
      const { ada, a, b, reference } = await lineOfThree();
      await cancel(ada, reference);
      const entryId = (await myEntries(a))[0].id;

      // Not run yet: accepting fails and the seat passes on right away.
      clock.advance(OFFER_HOLD_MS);
      assertError(await accept(a, entryId), 409, 'OFFER_EXPIRED');
      assert.equal(await statusOf(a), 'expired');
      assert.equal(await statusOf(b), 'offered');

      // Run since then: the same error.
      await maintenance();
      assertError(await accept(a, entryId), 409, 'OFFER_EXPIRED');
    });

    test('S12: after A\'s offer expires, B accepts and A is shut out', async () => {
      const { ada, a, b, event, reference } = await lineOfThree();
      await cancel(ada, reference);
      clock.advance(OFFER_HOLD_MS);
      await maintenance();

      const booking = await accept(b, (await myEntries(b))[0].id);
      assert.equal(booking.status, 201);
      assert.equal(await seatsLeft(event.id), 0);
      assert.equal(await statusOf(a), 'expired');
    });

    test('S12: accepting twice, or accepting someone else\'s offer, is refused', async () => {
      const { ada, a, b, reference } = await lineOfThree();
      await cancel(ada, reference);
      const entryId = (await myEntries(a))[0].id;

      assertError(await accept(b, entryId), 403, 'FORBIDDEN');
      assertError(await accept(a, 'missing'), 404, 'NOT_FOUND');
      const results = await Promise.all([accept(a, entryId), accept(a, entryId)]);
      assert.deepEqual(results.map((r) => r.status).sort(), [201, 409]);
      assert.equal((await call('GET', '/api/bookings', { token: a })).body.bookings.length, 1);
    });

    test('S12: a person who is still waiting has no offer to accept', async () => {
      const { ada, b, reference } = await lineOfThree();
      await cancel(ada, reference);
      assertError(await accept(b, (await myEntries(b))[0].id), 409, 'INVALID_STATE');
    });

    test('S12: when nobody is waiting, an expired offer gives the seat back to everyone', async () => {
      const ada = await tokenOf('ada@example.com');
      const bayo = await tokenOf('bayo@example.com');
      const { event, tier } = await publishedTier({ capacity: 1 });
      const { reference } = (await book(ada, tier.id, 1)).body;
      await join(bayo, tier.id);
      await cancel(ada, reference);
      assert.equal(await seatsLeft(event.id), 0);

      clock.advance(OFFER_HOLD_MS);
      await maintenance();
      assert.equal(await seatsLeft(event.id), 1);
      assert.equal((await book(ada, tier.id, 1)).status, 201);
    });

    test('S12: an unpaid booking that expires offers its seats to the waitlist', async () => {
      const ada = await tokenOf('ada@example.com');
      const bayo = await tokenOf('bayo@example.com');
      const { event, tier } = await publishedTier({ capacity: 1 });
      await book(ada, tier.id, 1);
      await join(bayo, tier.id);

      clock.advance(BOOKING_HOLD_MS);
      await maintenance();
      assert.equal(await statusOf(bayo), 'offered');
      assert.equal(await seatsLeft(event.id), 0);
    });

    test('S12: a refund gives its seats to the waitlist too', async () => {
      const ada = await tokenOf('ada@example.com');
      const bayo = await tokenOf('bayo@example.com');
      const { event, tier } = await publishedTier({ capacity: 1, daysAway: 10 });
      const { reference } = (await book(ada, tier.id, 1)).body;
      await pay(ada, reference);
      await join(bayo, tier.id);

      assert.equal((await cancel(ada, reference)).body.status, 'refunded');
      assert.equal(await statusOf(bayo), 'offered');
      assert.equal(await seatsLeft(event.id), 0);
    });

    test('S12: the seats are never counted twice: capacity is never exceeded', async () => {
      const { ada, a, b, c, event, tier, reference } = await lineOfThree();
      await cancel(ada, reference);
      clock.advance(OFFER_HOLD_MS);
      await maintenance();
      clock.advance(OFFER_HOLD_MS);
      await maintenance();
      clock.advance(OFFER_HOLD_MS);
      await maintenance();
      // All three offers ran out with nobody left in line, so the one seat is free again.
      assert.equal(await seatsLeft(event.id), 1);
      assert.equal((await book(a, tier.id, 1)).status, 201);
      assertError(await book(b, tier.id, 1), 409, 'SOLD_OUT');
      assert.equal(await statusOf(c), 'expired');
    });
  });
}