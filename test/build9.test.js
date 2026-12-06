// Build 9 tests: the ticket code, staff check-in, forged and repeated scans, security
// headers, rate limits and the CI workflow. The check-in tests run on both the
// in-memory repository and SQLite.
import { afterEach, beforeEach, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { openDatabase } from '../src/db/connection.js';
import { parseTicketSecret } from '../src/config.js';
import { SECURITY_HEADERS } from '../src/http/securityHeaders.js';
import { createManualClock } from '../src/lib/clock.js';
import { createMockPaymentGateway } from '../src/lib/mockPaymentGateway.js';
import { createRateLimiter } from '../src/lib/rateLimit.js';
import { signToken, verifyToken } from '../src/lib/token.js';
import { signTicket, verifyTicket } from '../src/lib/ticketToken.js';
import { createMemoryRepository } from '../src/repositories/memory.js';
import { createSqliteRepository } from '../src/repositories/sqlite.js';
import { createTicketingApp } from '../src/wiring.js';

const AUTH_SECRET = 'test-secret-test-secret-test-1234';
const TICKET_SECRET = 'ticket-secret-ticket-secret-12345';
const START = Date.parse('2026-12-01T09:00:00Z');
const MINUTE = 60 * 1000;
const DAY = 24 * 60 * MINUTE;

describe('the ticket code', () => {
  const now = Date.parse('2026-12-01T09:00:00Z');
  const sign = (reference = 'K7M2QXWA', secret = TICKET_SECRET) => signTicket({ reference }, { secret, now });
  const rejects = (code, secret = TICKET_SECRET) =>
    assert.throws(() => verifyTicket(code, { secret }), (error) => error.code === 'INVALID_TICKET');

  test('a good code gives back the booking reference and when it was made', () => {
    assert.deepEqual(verifyTicket(sign(), { secret: TICKET_SECRET }), {
      reference: 'K7M2QXWA',
      issuedAt: Math.floor(now / 1000),
    });
  });

  test('the payload holds only the reference and the time, never a name or an email', () => {
    const payload = JSON.parse(Buffer.from(sign().split('.')[0], 'base64url').toString('utf8'));
    assert.deepEqual(Object.keys(payload).sort(), ['r', 't']);
    assert.ok(!sign().includes('@'));
  });

  test('a changed signature is refused, and so is a changed reference with the old signature', () => {
    const [payload, signature] = sign('K7M2QXWA').split('.');
    rejects(`${payload}.${signature.slice(0, -2)}AA`);
    const other = sign('ZZZZZZZZ').split('.')[0];
    rejects(`${other}.${signature}`);
    rejects(`${payload}.`);
    rejects(`.${signature}`);
  });

  test('a code signed with another secret is refused', () => {
    rejects(sign('K7M2QXWA', 'another-secret-another-secret-12345'));
  });

  test('a login token is not a ticket, and a ticket is not a login token', () => {
    const login = signToken({ sub: 'u1', role: 'staff' }, { secret: TICKET_SECRET, expiresInSeconds: 600, now });
    rejects(login);
    assert.throws(() => verifyToken(sign(), { secret: TICKET_SECRET, now }), (error) => error.code === 'UNAUTHENTICATED');
  });

  test('made-up and broken codes are refused without throwing anything else', () => {
    for (const code of ['', ' ', 'abc', 'a.b', 'a.b.c', '....', 'é.é', 'x'.repeat(500), undefined, null, 42, {}, []]) {
      rejects(code);
    }
  });

  test('a validly signed payload that is not a reference is refused', () => {
    const body = Buffer.from(JSON.stringify({ r: 'lower', t: 1 })).toString('base64url');
    const signature = createHmac('sha256', TICKET_SECRET).update(body).digest('base64url');
    rejects(`${body}.${signature}`);
  });

  test('a short secret is a programming error, and a bad reference cannot be signed', () => {
    assert.throws(() => signTicket({ reference: 'K7M2QXWA' }, { secret: 'short', now }), RangeError);
    assert.throws(() => verifyTicket('a.b', { secret: 'short' }), RangeError);
    assert.throws(() => signTicket({ reference: 'has space' }, { secret: TICKET_SECRET, now }), RangeError);
  });
});

describe('TICKET_SECRET setting', () => {
  test('not set is allowed outside production, and a short one or the login secret is not', () => {
    assert.equal(parseTicketSecret(undefined), undefined);
    assert.equal(parseTicketSecret(''), undefined);
    assert.throws(() => parseTicketSecret('short'), RangeError);
    assert.throws(() => parseTicketSecret(TICKET_SECRET, { authSecret: TICKET_SECRET }), RangeError);
    assert.equal(parseTicketSecret(TICKET_SECRET, { authSecret: AUTH_SECRET }), TICKET_SECRET);
  });
  test('in production it must be set', () => {
    assert.throws(() => parseTicketSecret(undefined, { production: true }), RangeError);
  });
  test('the app refuses to start with the same secret for logins and tickets', () => {
    assert.throws(() => createTicketingApp({ authSecret: AUTH_SECRET, ticketSecret: AUTH_SECRET }), RangeError);
  });
});

describe('the rate limiter', () => {
  test('lets `limit` tries through, then refuses until the window ends', () => {
    const clock = createManualClock(START);
    const limiter = createRateLimiter({ limit: 3, windowMs: MINUTE, now: clock });
    for (let i = 0; i < 3; i += 1) limiter.hit('a');
    assert.throws(() => limiter.hit('a'), (error) => error.code === 'RATE_LIMITED' && error.details.retryAfterSeconds === 60);
    clock.advance(30 * 1000);
    assert.throws(() => limiter.hit('a'), (error) => error.details.retryAfterSeconds === 30);
    clock.advance(30 * 1000);
    assert.doesNotThrow(() => limiter.hit('a'));
  });
  test('each address has its own count', () => {
    const limiter = createRateLimiter({ limit: 1, windowMs: MINUTE, now: createManualClock(START) });
    limiter.hit('a');
    assert.doesNotThrow(() => limiter.hit('b'));
    assert.throws(() => limiter.hit('a'));
  });
  test('bad settings are refused', () => {
    assert.throws(() => createRateLimiter({ limit: 0, windowMs: 1 }), RangeError);
    assert.throws(() => createRateLimiter({ limit: 1, windowMs: 0 }), RangeError);
  });
});

const repositories = {
  memory: () => ({ repository: createMemoryRepository(), close() {} }),
  sqlite: () => {
    const db = openDatabase(':memory:');
    return { repository: createSqliteRepository(db), close: () => db.close() };
  },
};

for (const [repositoryName, makeRepository] of Object.entries(repositories)) {
  describe(`Build 9 on ${repositoryName}: tickets and check-in`, () => {
    let server;
    let base;
    let clock;
    let store;
    let org;
    let staff;
    let barrier = null;

    async function start(options = {}) {
      clock = createManualClock(START);
      store = makeRepository();
      barrier = null;
      const real = store.repository;
      // While `barrier` is set, a booking lookup waits until two requests have both
      // looked the booking up. That forces both scans to see "paid" before either
      // changes it, which is the worst case for the single update.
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
        paymentGateway: createMockPaymentGateway(),
        authSecret: AUTH_SECRET,
        ticketSecret: TICKET_SECRET,
        now: clock,
        ...options,
      });
      await new Promise((resolve) => server.listen(0, resolve));
      base = `http://localhost:${server.address().port}`;
      org = await tokenOf('org@example.com', 'organizer');
      staff = await tokenOf('door@example.com', 'staff');
    }
    beforeEach(() => start());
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
      return { status: response.status, headers: response.headers, body: await response.json() };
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
    async function publishedEvent({ daysAway = 10, capacity = 5, title = 'Lagos Tech Meetup' } = {}) {
      const startsAt = new Date(clock() + daysAway * DAY).toISOString();
      const event = (await call('POST', '/api/events', {
        token: org,
        body: { title, city: 'Lagos', venue: 'Yaba Hub', startsAt },
      })).body;
      const tier = (await call('POST', `/api/events/${event.id}/tiers`, {
        token: org,
        body: { name: 'General', priceCents: 500000, capacity },
      })).body;
      await call('POST', `/api/events/${event.id}/publish`, { token: org });
      return { event, tier };
    }
    async function paidBooking(token, tier, quantity = 2) {
      const { reference } = (await call('POST', '/api/bookings', { token, body: { tierId: tier.id, quantity } })).body;
      await call('POST', `/api/bookings/${reference}/pay`, { token, body: { paymentToken: 'tok_success' } });
      return reference;
    }
    const ticketOf = async (token, reference) =>
      (await call('GET', `/api/bookings/${reference}/ticket`, { token })).body.code;
    const scan = (token, code, eventId) => call('POST', '/api/checkin', { token, body: { code, eventId } });
    const myBooking = async (token, reference) => (await call('GET', `/api/bookings/${reference}`, { token })).body;

    // One attendee with one paid booking, and its code.
    async function ticket(options) {
      const ada = await tokenOf(`ada${Math.random().toString(16).slice(2)}@example.com`);
      const { event, tier } = await publishedEvent(options);
      const reference = await paidBooking(ada, tier);
      return { ada, event, tier, reference, code: await ticketOf(ada, reference) };
    }

    // ---- getting the code

    test('the owner of a paid booking gets a code, and it holds no personal data', async () => {
      const { reference, code } = await ticket();
      assert.equal(verifyTicket(code, { secret: TICKET_SECRET }).reference, reference);
      const payload = Buffer.from(code.split('.')[0], 'base64url').toString('utf8');
      assert.ok(!payload.includes('@') && !payload.includes('ada'));
    });

    test('an unpaid booking has no ticket yet', async () => {
      const ada = await tokenOf('ada@example.com');
      const { tier } = await publishedEvent();
      const { reference } = (await call('POST', '/api/bookings', { token: ada, body: { tierId: tier.id, quantity: 1 } })).body;
      assertError(await call('GET', `/api/bookings/${reference}/ticket`, { token: ada }), 409, 'INVALID_STATE');
    });

    test('only the owner can get the code, and a login is needed', async () => {
      const { reference } = await ticket();
      const bayo = await tokenOf('bayo@example.com');
      assertError(await call('GET', `/api/bookings/${reference}/ticket`, { token: bayo }), 403, 'FORBIDDEN');
      assertError(await call('GET', `/api/bookings/${reference}/ticket`), 401, 'UNAUTHENTICATED');
      assertError(await call('GET', '/api/bookings/NOSUCHREF/ticket', { token: bayo }), 404, 'NOT_FOUND');
    });

    // ---- S14: check in

    test('S14: staff scan a paid ticket, it is checked in and the time is recorded', async () => {
      const { ada, event, reference, code } = await ticket();
      clock.advance(5 * MINUTE);
      const result = await scan(staff, code, event.id);
      assert.equal(result.status, 200, JSON.stringify(result.body));
      assert.deepEqual(result.body, {
        reference,
        quantity: 2,
        tierName: 'General',
        eventTitle: 'Lagos Tech Meetup',
        checkedInAt: new Date(START + 5 * MINUTE).toISOString(),
      });
      const booking = await myBooking(ada, reference);
      assert.equal(booking.status, 'checked_in');
      assert.equal(booking.checkedInAt, new Date(START + 5 * MINUTE).toISOString());
      assert.ok(!('checkedInBy' in booking));
      assert.ok(!JSON.stringify(result.body).includes('@'));
    });

    test('S14: a ticket for a different event is refused and stays unused', async () => {
      const { ada, reference, code } = await ticket();
      const { event: other } = await publishedEvent({ title: 'Abuja Jazz Night' });
      const result = await scan(staff, code, other.id);
      assertError(result, 409, 'WRONG_EVENT');
      assert.equal(result.body.error.details.eventTitle, 'Lagos Tech Meetup');
      assert.equal((await myBooking(ada, reference)).status, 'paid');
    });

    test('S14: an attendee, an organizer or a visitor cannot scan', async () => {
      const { ada, event, reference, code } = await ticket();
      assertError(await scan(ada, code, event.id), 403, 'FORBIDDEN');
      assertError(await scan(org, code, event.id), 403, 'FORBIDDEN');
      assertError(await scan(undefined, code, event.id), 401, 'UNAUTHENTICATED');
      assert.equal((await myBooking(ada, reference)).status, 'paid');
    });

    test('S14: the staff role comes from the database, not from the token', async () => {
      const { ada, event, code } = await ticket();
      // A token that says "staff" for a user who is an attendee.
      const forged = signToken({ sub: JSON.parse(Buffer.from(ada.split('.')[1], 'base64url')).sub, role: 'staff' }, {
        secret: AUTH_SECRET, expiresInSeconds: 600, now: clock(),
      });
      assertError(await scan(forged, code, event.id), 403, 'FORBIDDEN');
    });

    test('S14: a missing code or event is VALIDATION', async () => {
      const { event, code } = await ticket();
      assertError(await call('POST', '/api/checkin', { token: staff, body: {} }), 400, 'VALIDATION');
      assertError(await call('POST', '/api/checkin', { token: staff, body: { code } }), 400, 'VALIDATION');
      assertError(await call('POST', '/api/checkin', { token: staff, body: { eventId: event.id } }), 400, 'VALIDATION');
      assertError(await call('POST', '/api/checkin', { token: staff }), 400, 'VALIDATION');
    });

    // ---- S15: forged and repeated scans

    test('S15: an edited or made-up code is INVALID_TICKET and nothing changes', async () => {
      const { ada, event, reference, code } = await ticket();
      const [payload, signature] = code.split('.');
      const forged = [
        `${payload}.${signature.slice(0, -2)}AA`,
        `${Buffer.from(JSON.stringify({ r: reference, t: 1 })).toString('base64url')}.${signature}`,
        signTicket({ reference }, { secret: 'attacker-secret-attacker-secret-123', now: clock() }),
        'made-up',
        reference,
      ];
      for (const bad of forged) assertError(await scan(staff, bad, event.id), 400, 'INVALID_TICKET');
      assert.equal((await myBooking(ada, reference)).status, 'paid');
    });

    test('S15: a genuine code for a booking that does not exist is INVALID_TICKET', async () => {
      const { event } = await ticket();
      const code = signTicket({ reference: 'NOBOOKNG' }, { secret: TICKET_SECRET, now: clock() });
      assertError(await scan(staff, code, event.id), 400, 'INVALID_TICKET');
    });

    test('S15: a code that was already scanned is a duplicate and shows when it was first used', async () => {
      const { event, code } = await ticket();
      clock.advance(10 * MINUTE);
      const first = await scan(staff, code, event.id);
      assert.equal(first.status, 200);
      clock.advance(7 * MINUTE);
      const again = await scan(staff, code, event.id);
      assertError(again, 409, 'ALREADY_CHECKED_IN');
      assert.equal(again.body.error.details.checkedInAt, first.body.checkedInAt);
      assert.equal(again.body.error.details.checkedInAt, new Date(START + 10 * MINUTE).toISOString());
    });

    test('S15: a new code for the same booking does not get a second admission', async () => {
      const { ada, event, reference, code } = await ticket();
      assert.equal((await scan(staff, code, event.id)).status, 200);
      const fresh = await ticketOf(ada, reference);
      assertError(await scan(staff, fresh, event.id), 409, 'ALREADY_CHECKED_IN');
    });

    test('S15: the code of a cancelled booking is rejected, with or without a refund', async () => {
      const refunded = await ticket({ daysAway: 10 });
      assert.equal((await call('POST', `/api/bookings/${refunded.reference}/cancel`, { token: refunded.ada })).body.status, 'refunded');
      assertError(await scan(staff, refunded.code, refunded.event.id), 409, 'TICKET_CANCELLED');

      const noRefund = await ticket({ daysAway: 1 });
      assert.equal((await call('POST', `/api/bookings/${noRefund.reference}/cancel`, { token: noRefund.ada })).body.status, 'cancelled');
      assertError(await scan(staff, noRefund.code, noRefund.event.id), 409, 'TICKET_CANCELLED');
    });

    test('S15: a genuine code for an unpaid booking is rejected', async () => {
      const ada = await tokenOf('ada@example.com');
      const { event, tier } = await publishedEvent();
      const { reference } = (await call('POST', '/api/bookings', { token: ada, body: { tierId: tier.id, quantity: 1 } })).body;
      const code = signTicket({ reference }, { secret: TICKET_SECRET, now: clock() });
      assertError(await scan(staff, code, event.id), 409, 'TICKET_NOT_PAID');
    });

    test('S15: after check-in the booking can no longer be cancelled or refunded', async () => {
      const { ada, event, reference, code } = await ticket();
      await scan(staff, code, event.id);
      assertError(await call('POST', `/api/bookings/${reference}/cancel`, { token: ada }), 409, 'INVALID_TRANSITION');
    });

    test('S15: two staff scan the same code at the same moment, and exactly one is admitted', async () => {
      const { ada, event, reference, code } = await ticket();
      const second = await tokenOf('door2@example.com', 'staff');
      const results = await Promise.all([scan(staff, code, event.id), scan(second, code, event.id)]);
      assert.deepEqual(results.map((r) => r.status).sort(), [200, 409]);
      const loser = results.find((r) => r.status === 409);
      assert.equal(loser.body.error.code, 'ALREADY_CHECKED_IN');
      assert.equal((await myBooking(ada, reference)).status, 'checked_in');
    });

    test('S15: two scans that both read the booking as paid still admit only one', async () => {
      const { event, code } = await ticket();
      const second = await tokenOf('door2@example.com', 'staff');
      let waiting = 0;
      let release;
      const both = new Promise((resolve) => { release = resolve; });
      barrier = async () => {
        waiting += 1;
        if (waiting >= 2) release();
        await both;
      };
      const results = await Promise.all([scan(staff, code, event.id), scan(second, code, event.id)]);
      barrier = null;
      assert.deepEqual(results.map((r) => r.status).sort(), [200, 409]);
      assert.equal(results.find((r) => r.status === 409).body.error.code, 'ALREADY_CHECKED_IN');
      assert.ok(results.find((r) => r.status === 409).body.error.details.checkedInAt);
    });

    test('S15: twenty scans at once admit exactly one', async () => {
      const { event, code } = await ticket();
      const results = await Promise.all(Array.from({ length: 20 }, () => scan(staff, code, event.id)));
      assert.equal(results.filter((r) => r.status === 200).length, 1);
      assert.equal(results.filter((r) => r.status === 409).length, 19);
    });

    // ---- security headers

    test('every response has the security headers, for pages, files, the API and errors', async () => {
      for (const path of ['/', '/tickets.html', '/css/styles.css', '/api/events', '/api/nothing', '/health']) {
        const response = await fetch(base + path);
        for (const [name, value] of Object.entries(SECURITY_HEADERS)) {
          assert.equal(response.headers.get(name), value, `${path} ${name}`);
        }
        await response.arrayBuffer();
      }
    });

    test('the policy allows no inline scripts or styles and no other sites', () => {
      const policy = SECURITY_HEADERS['content-security-policy'];
      assert.ok(!policy.includes('unsafe-inline') && !policy.includes('unsafe-eval'));
      assert.ok(!/https?:|\*/.test(policy));
      assert.match(policy, /script-src 'self'/);
      assert.equal(SECURITY_HEADERS['x-content-type-options'], 'nosniff');
      assert.ok(SECURITY_HEADERS['referrer-policy']);
    });
  });
}

describe('rate limits on the API', () => {
  let server;
  let base;
  let clock;
  beforeEach(async () => {
    clock = createManualClock(START);
    server = createTicketingApp({
      authSecret: AUTH_SECRET,
      ticketSecret: TICKET_SECRET,
      now: clock,
      rateLimits: {
        login: { limit: 3, windowMs: 60 * 1000 },
        checkin: { limit: 2, windowMs: 60 * 1000 },
      },
    });
    await new Promise((resolve) => server.listen(0, resolve));
    base = `http://localhost:${server.address().port}`;
  });
  afterEach(() => new Promise((resolve) => server.close(resolve)));

  const post = async (path, body, token) => {
    const response = await fetch(base + path, {
      method: 'POST',
      headers: token ? { authorization: `Bearer ${token}` } : {},
      body: JSON.stringify(body),
    });
    return { status: response.status, retryAfter: response.headers.get('retry-after'), body: await response.json() };
  };
  const wrong = () => post('/api/auth/login', { email: 'nobody@example.com', password: 'wrong password' });

  test('too many logins from one address are refused with 429 and Retry-After, then allowed again', async () => {
    for (let i = 0; i < 3; i += 1) assert.equal((await wrong()).status, 401);
    const blocked = await wrong();
    assert.equal(blocked.status, 429);
    assert.equal(blocked.body.error.code, 'RATE_LIMITED');
    assert.equal(blocked.retryAfter, '60');
    clock.advance(60 * 1000);
    assert.equal((await wrong()).status, 401);
  });

  test('a right password is also refused once the limit is passed', async () => {
    await post('/api/auth/signup', { email: 'ada@example.com', password: 'correct horse battery' });
    for (let i = 0; i < 3; i += 1) await wrong();
    const good = await post('/api/auth/login', { email: 'ada@example.com', password: 'correct horse battery' });
    assert.equal(good.status, 429);
  });

  test('check-in attempts are limited too, and an attendee cannot use up the limit', async () => {
    const staff = (await post('/api/auth/signup', { email: 'door@example.com', password: 'correct horse battery', role: 'staff' })).body.token;
    const attendee = (await post('/api/auth/signup', { email: 'ada@example.com', password: 'correct horse battery' })).body.token;
    for (let i = 0; i < 5; i += 1) assert.equal((await post('/api/checkin', { code: 'x', eventId: 'e' }, attendee)).status, 403);
    assert.equal((await post('/api/checkin', { code: 'x', eventId: 'e' }, staff)).status, 400);
    assert.equal((await post('/api/checkin', { code: 'x', eventId: 'e' }, staff)).status, 400);
    assert.equal((await post('/api/checkin', { code: 'x', eventId: 'e' }, staff)).status, 429);
  });
});

describe('the pages and the project files', () => {
  const root = new URL('../', import.meta.url);
  const read = (path) => readFileSync(new URL(path, root), 'utf8');

  test('no page has an inline script, an inline style or an inline event handler', () => {
    const pages = readdirSync(new URL('public/', root)).filter((name) => name.endsWith('.html'));
    assert.ok(pages.length >= 5);
    for (const page of pages) {
      const html = read(`public/${page}`);
      assert.ok(!/<script(?![^>]*\ssrc=)/i.test(html), `${page} has an inline script`);
      assert.ok(!/<style/i.test(html), `${page} has a style block`);
      assert.ok(!/\sstyle\s*=/i.test(html), `${page} has a style attribute`);
      assert.ok(!/\son[a-z]+\s*=/i.test(html), `${page} has an inline handler`);
    }
  });

  test('the website never sets a style attribute, which the policy would block', () => {
    const files = [];
    const walk = (directory) => {
      for (const entry of readdirSync(new URL(directory, root), { withFileTypes: true })) {
        if (entry.isDirectory()) walk(`${directory}${entry.name}/`);
        else if (entry.name.endsWith('.js')) files.push(`${directory}${entry.name}`);
      }
    };
    walk('public/js/');
    for (const file of files) {
      assert.ok(!/setAttribute\(\s*['"]style['"]/.test(read(file)), `${file} sets a style attribute`);
      assert.ok(!/\bstyle\s*:/.test(read(file).replace(/\/\/.*$/gm, '')), `${file} passes a style attribute`);
    }
  });

  test('the CI workflow runs npm test on every push and pull request with Node 22', () => {
    assert.ok(existsSync(new URL('.github/workflows/ci.yml', root)));
    const workflow = read('.github/workflows/ci.yml');
    assert.match(workflow, /^on:\s*\n\s+push:\s*\n\s+pull_request:/m);
    assert.match(workflow, /node-version:\s*22/);
    assert.match(workflow, /run:\s*npm test/);
  });

  test('.env is ignored, and .env.example names the secrets without any value', () => {
    assert.match(read('.gitignore'), /^\.env$/m);
    const example = read('.env.example');
    for (const name of ['AUTH_SECRET', 'TICKET_SECRET']) {
      assert.match(example, new RegExp(`^${name}=$`, 'm'));
    }
  });
});

describe('bookings in SQLite from before Build 9', () => {
  test('an old bookings table gets checkedInAt and checkedInBy, and old rows are kept', () => {
    const folder = mkdtempSync(join(tmpdir(), 'ticketing-old9-'));
    const path = join(folder, 'old.db');
    try {
      const old = new DatabaseSync(path);
      old.exec(`CREATE TABLE bookings (
        id TEXT PRIMARY KEY NOT NULL, reference TEXT NOT NULL UNIQUE, userId TEXT NOT NULL,
        tierId TEXT NOT NULL, quantity INTEGER NOT NULL, amountCents INTEGER NOT NULL,
        status TEXT NOT NULL, chargeId TEXT, createdAt TEXT, refundCents INTEGER, expiredAt TEXT) STRICT`);
      old.exec("INSERT INTO bookings VALUES ('b1', 'OLDREF22', 'u', 't', 1, 100, 'paid', 'ch_1', NULL, NULL, NULL)");
      old.close();

      const db = openDatabase(path);
      const columns = db.prepare('PRAGMA table_info(bookings)').all().map((column) => column.name);
      for (const name of ['checkedInAt', 'checkedInBy']) assert.ok(columns.includes(name), name);
      assert.equal(db.prepare('SELECT COUNT(*) AS n FROM bookings').get().n, 1);
      db.close();
    } finally {
      rmSync(folder, { recursive: true, force: true });
    }
  });
});