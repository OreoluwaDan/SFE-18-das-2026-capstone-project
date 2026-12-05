// Build 7 tests: passwords, tokens, signup, login, roles and privacy (S01 and S13).
import { afterEach, beforeEach, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import { parseAuthSecret } from '../src/config.js';
import { hashPassword, verifyPassword } from '../src/lib/password.js';
import { signToken, verifyToken } from '../src/lib/token.js';
import { openDatabase } from '../src/db/connection.js';
import { createSqliteRepository } from '../src/repositories/sqlite.js';
import { TOKEN_LIFETIME_SECONDS, createTicketingApp } from '../src/wiring.js';

const SECRET = 'test-secret-test-secret-test-1234';
const NOW = Date.parse('2026-12-05T10:00:00Z');

describe('password hashing', () => {
  test('the hash is not the password, and each hash has its own salt', async () => {
    const first = await hashPassword('correct horse battery');
    const second = await hashPassword('correct horse battery');
    assert.ok(first.startsWith('scrypt$'));
    assert.equal(first.includes('correct horse battery'), false);
    assert.notEqual(first, second);
  });

  test('only the right password verifies', async () => {
    const hash = await hashPassword('correct horse battery');
    assert.equal(await verifyPassword('correct horse battery', hash), true);
    assert.equal(await verifyPassword('correct horse batterz', hash), false);
    assert.equal(await verifyPassword('', hash), false);
  });

  test('a broken stored hash never verifies and never throws', async () => {
    for (const stored of [undefined, null, '', 'plain text', 'scrypt$1$2$3$a$b', 'scrypt$x$y$z$$']) {
      assert.equal(await verifyPassword('anything', stored), false);
    }
  });
});

describe('tokens', () => {
  const sign = (payload = { sub: 'u1' }, options = {}) =>
    signToken(payload, { secret: SECRET, expiresInSeconds: 60, now: NOW, ...options });
  const verify = (token, options = {}) => verifyToken(token, { secret: SECRET, now: NOW, ...options });
  const refused = (token, options) => assert.throws(() => verify(token, options), { code: 'UNAUTHENTICATED' });
  const part = (text) => Buffer.from(JSON.stringify(text)).toString('base64url');

  test('a good token gives back its payload', () => {
    const payload = verify(sign({ sub: 'u1', role: 'attendee' }));
    assert.equal(payload.sub, 'u1');
    assert.equal(payload.role, 'attendee');
    assert.equal(payload.exp, NOW / 1000 + 60);
  });

  test('an expired token is refused, and one second before the end still works', () => {
    const token = sign();
    assert.equal(verify(token, { now: NOW + 59_000 }).sub, 'u1');
    refused(token, { now: NOW + 60_000 });
    refused(token, { now: NOW + 3_600_000 });
  });

  test('an edited payload or the wrong secret is refused', () => {
    const [header, , signature] = sign({ sub: 'u1', role: 'attendee' }).split('.');
    const forged = part({ sub: 'u1', role: 'organizer', iat: NOW / 1000, exp: NOW / 1000 + 60 });
    refused(`${header}.${forged}.${signature}`);
    refused(sign(), { secret: 'another-secret-another-secret-12' });
  });

  test('a header that is not HS256 is refused, even with a valid-looking signature', () => {
    const body = part({ sub: 'u1', exp: NOW / 1000 + 60 });
    refused(`${part({ alg: 'none', typ: 'JWT' })}.${body}.`);
    refused(`${part({ alg: 'none', typ: 'JWT' })}.${body}.abc`);
    const header = part({ alg: 'HS512', typ: 'JWT' });
    const signature = createHmac('sha512', SECRET).update(`${header}.${body}`).digest('base64url');
    refused(`${header}.${body}.${signature}`);
    const lower = part({ alg: 'hs256', typ: 'JWT' });
    const lowerSignature = createHmac('sha256', SECRET).update(`${lower}.${body}`).digest('base64url');
    refused(`${lower}.${body}.${lowerSignature}`);
  });

  test('missing and malformed tokens are refused', () => {
    for (const token of [undefined, null, 42, '', 'abc', 'a.b', 'a.b.c.d', '..', '!!!.???.***']) refused(token);
  });

  test('a short secret is a programming error', () => {
    assert.throws(() => signToken({}, { secret: 'short', expiresInSeconds: 60 }), RangeError);
  });
});

describe('AUTH_SECRET setting', () => {
  test('not set is allowed, a short one is not', () => {
    assert.equal(parseAuthSecret(undefined), undefined);
    assert.equal(parseAuthSecret(''), undefined);
    assert.equal(parseAuthSecret(SECRET), SECRET);
    assert.throws(() => parseAuthSecret('too short'), RangeError);
  });
});

describe('API: accounts (S01) and privacy (S13)', () => {
  let server;
  let base;
  let clock;
  let repository;
  let db;

  beforeEach(async () => {
    clock = NOW;
    db = openDatabase(':memory:');
    repository = createSqliteRepository(db);
    server = createTicketingApp({ repository, authSecret: SECRET, now: () => clock });
    await new Promise((resolve) => server.listen(0, resolve));
    base = `http://localhost:${server.address().port}`;
  });
  afterEach(async () => {
    await new Promise((resolve) => server.close(resolve));
    db.close();
  });

  async function call(method, path, { token, body, headers = {} } = {}) {
    const response = await fetch(base + path, {
      method,
      headers: token ? { authorization: `Bearer ${token}`, ...headers } : headers,
      body: body && JSON.stringify(body),
    });
    return { status: response.status, body: await response.json() };
  }

  function assertError(result, status, code) {
    assert.equal(result.status, status);
    assert.equal(result.body.error.code, code);
  }

  const signup = (email, role, password = 'correct horse battery') =>
    call('POST', '/api/auth/signup', { body: { email, password, role } });
  const tokenOf = async (email, role) => (await signup(email, role)).body.token;

  const event = { title: 'Lagos Tech Meetup', city: 'Lagos', venue: 'Yaba Hub', startsAt: '2026-12-19T17:00:00Z' };
  async function publishedTier(token) {
    const { body: created } = await call('POST', '/api/events', { token, body: event });
    const { body: tier } = await call('POST', `/api/events/${created.id}/tiers`, {
      token,
      body: { name: 'General', priceCents: 500000, capacity: 5 },
    });
    await call('POST', `/api/events/${created.id}/publish`, { token });
    return { eventId: created.id, tier };
  }

  // ---- S01

  test('S01: signup makes an attendee, stores only a hash, and returns a token', async () => {
    const result = await signup('Ada@Example.com ');
    assert.equal(result.status, 201);
    assert.equal(result.body.user.role, 'attendee');
    assert.equal(result.body.user.email, 'ada@example.com');
    assert.ok(result.body.token);
    assert.equal(JSON.stringify(result.body).includes('passwordHash'), false);
    assert.equal(JSON.stringify(result.body).includes('correct horse'), false);

    const stored = await repository.findUserByEmail('ada@example.com');
    assert.ok(stored.passwordHash.startsWith('scrypt$'));
    assert.equal(stored.passwordHash.includes('correct horse'), false);
  });

    test('S01: attendee, organizer and staff can sign up, and nothing else', async () => {
    assert.equal((await signup('org@example.com', 'organizer')).body.user.role, 'organizer');
    assert.equal((await signup('staff@example.com', 'staff')).body.user.role, 'staff');
    assertError(await signup('boss@example.com', 'admin'), 400, 'VALIDATION');
  });

  test('S01: bad emails and short passwords are VALIDATION', async () => {
    for (const email of ['', 'ada', 'ada@', '@example.com', 'a b@example.com', 42, undefined]) {
      assertError(await signup(email), 400, 'VALIDATION');
    }
    for (const password of ['', 'short', '1234567', null, 12345678]) {
      assertError(await signup('ada@example.com', 'attendee', password), 400, 'VALIDATION');
    }
    assert.equal((await signup('ada@example.com', 'attendee', '12345678')).status, 201);
  });

  test('S01: a repeated email is EMAIL_TAKEN, in any capital letters', async () => {
    await signup('ada@example.com');
    assertError(await signup('ada@example.com'), 409, 'EMAIL_TAKEN');
    assertError(await signup('ADA@example.com'), 409, 'EMAIL_TAKEN');
  });

  test('S01: correct credentials give a token that works', async () => {
    await signup('ada@example.com');
    const result = await call('POST', '/api/auth/login', {
      body: { email: 'ADA@example.com', password: 'correct horse battery' },
    });
    assert.equal(result.status, 200);
    const me = await call('GET', '/api/auth/me', { token: result.body.token });
    assert.equal(me.status, 200);
    assert.equal(me.body.user.email, 'ada@example.com');
    assert.deepEqual(Object.keys(me.body.user).sort(), ['email', 'id', 'role']);
  });

  test('S01: a wrong password and an unknown email give the same error and message', async () => {
    await signup('ada@example.com');
    const wrongPassword = await call('POST', '/api/auth/login', {
      body: { email: 'ada@example.com', password: 'not the password' },
    });
    const unknownEmail = await call('POST', '/api/auth/login', {
      body: { email: 'nobody@example.com', password: 'correct horse battery' },
    });
    assertError(wrongPassword, 401, 'INVALID_CREDENTIALS');
    assertError(unknownEmail, 401, 'INVALID_CREDENTIALS');
    assert.deepEqual(wrongPassword.body, unknownEmail.body);
  });

  test('S01: a login without a password is VALIDATION', async () => {
    assertError(await call('POST', '/api/auth/login', { body: { email: 'ada@example.com' } }), 400, 'VALIDATION');
    assertError(await call('POST', '/api/auth/login'), 400, 'VALIDATION');
  });

  test('S01: a missing, edited, expired or wrongly signed token is UNAUTHENTICATED', async () => {
    const token = await tokenOf('ada@example.com');
    const [header, , signature] = token.split('.');
    const forgedBody = Buffer.from(JSON.stringify({ sub: 'someone-else', exp: NOW / 1000 + 600 })).toString('base64url');

    assertError(await call('GET', '/api/auth/me'), 401, 'UNAUTHENTICATED');
    assertError(await call('GET', '/api/auth/me', { token: 'nonsense' }), 401, 'UNAUTHENTICATED');
    assertError(await call('GET', '/api/auth/me', { token: `${header}.${forgedBody}.${signature}` }), 401, 'UNAUTHENTICATED');
    assertError(await call('GET', '/api/auth/me', { headers: { authorization: token } }), 401, 'UNAUTHENTICATED');
    assertError(await call('GET', '/api/auth/me', { headers: { authorization: 'Basic abc' } }), 401, 'UNAUTHENTICATED');
    assertError(await call('GET', '/api/bookings'), 401, 'UNAUTHENTICATED');

    clock = NOW + TOKEN_LIFETIME_SECONDS * 1000;
    assertError(await call('GET', '/api/auth/me', { token }), 401, 'UNAUTHENTICATED');
  });

  test('S01: a token for a user that no longer exists is UNAUTHENTICATED', async () => {
    const ghost = signToken({ sub: 'no-such-user', role: 'organizer' }, { secret: SECRET, expiresInSeconds: 600, now: NOW });
    assertError(await call('GET', '/api/auth/me', { token: ghost }), 401, 'UNAUTHENTICATED');
  });

  test('the old x-user-id header no longer logs anyone in', async () => {
    const result = await call('POST', '/api/events', { headers: { 'x-user-id': 'org' }, body: event });
    assertError(result, 401, 'UNAUTHENTICATED');
  });

  // ---- Roles

  test('the role comes from the database, not from the token', async () => {
    const ada = await signup('ada@example.com');
    const promoted = signToken({ sub: ada.body.user.id, role: 'organizer' }, { secret: SECRET, expiresInSeconds: 600, now: NOW });
    assertError(await call('POST', '/api/events', { token: promoted, body: event }), 403, 'FORBIDDEN');
  });

  test('S13: an attendee cannot create an event, add a tier, publish or list organizer events', async () => {
    const attendee = await tokenOf('ada@example.com', 'attendee');
    const { eventId } = await publishedTier(await tokenOf('org@example.com', 'organizer'));
    assertError(await call('POST', '/api/events', { token: attendee, body: event }), 403, 'FORBIDDEN');
    assertError(await call('POST', `/api/events/${eventId}/tiers`, { token: attendee, body: {} }), 403, 'FORBIDDEN');
    assertError(await call('POST', `/api/events/${eventId}/publish`, { token: attendee }), 403, 'FORBIDDEN');
    assertError(await call('POST', `/api/events/${eventId}/unpublish`, { token: attendee }), 403, 'FORBIDDEN');
    assertError(await call('GET', '/api/organizer/events', { token: attendee }), 403, 'FORBIDDEN');
  });

  test('a staff account cannot use organizer routes or see other people\'s bookings', async () => {
    const staff = await tokenOf('staff@example.com', 'staff');
    const { eventId } = await publishedTier(await tokenOf('org@example.com', 'organizer'));
    assertError(await call('POST', '/api/events', { token: staff, body: event }), 403, 'FORBIDDEN');
    assertError(await call('POST', `/api/events/${eventId}/publish`, { token: staff }), 403, 'FORBIDDEN');
    assertError(await call('GET', '/api/organizer/events', { token: staff }), 403, 'FORBIDDEN');
    assert.deepEqual((await call('GET', '/api/bookings', { token: staff })).body.bookings, []);
  });

  test('S13: organizer B cannot edit organizer A\'s event', async () => {
    const orgA = await tokenOf('a@example.com', 'organizer');
    const orgB = await tokenOf('b@example.com', 'organizer');
    const { eventId } = await publishedTier(orgA);
    const tier = { name: 'VIP', priceCents: 900000, capacity: 5 };

    assertError(await call('POST', `/api/events/${eventId}/tiers`, { token: orgB, body: tier }), 403, 'FORBIDDEN');
    assertError(await call('POST', `/api/events/${eventId}/unpublish`, { token: orgB }), 403, 'FORBIDDEN');
    assertError(await call('POST', `/api/events/${eventId}/publish`, { token: orgB }), 403, 'FORBIDDEN');
    // Nothing changed, and the owner still can.
    assert.equal((await call('GET', `/api/events/${eventId}`)).body.tiers.length, 1);
    assert.equal((await call('POST', `/api/events/${eventId}/unpublish`, { token: orgA })).status, 200);
    assertError(await call('POST', `/api/events/${eventId}/tiers`, { token: orgA, body: { name: '' } }), 400, 'VALIDATION');
    assertError(await call('POST', '/api/events/missing/tiers', { token: orgB, body: tier }), 404, 'NOT_FOUND');
  });

  test('an organizer sees only their own events, drafts included, with tiers', async () => {
    const orgA = await tokenOf('a@example.com', 'organizer');
    const orgB = await tokenOf('b@example.com', 'organizer');
    await publishedTier(orgA);
    await call('POST', '/api/events', { token: orgA, body: { ...event, title: 'Draft only' } });
    await call('POST', '/api/events', { token: orgB, body: { ...event, title: 'Not yours' } });

    const mine = (await call('GET', '/api/organizer/events', { token: orgA })).body.events;
    assert.deepEqual(mine.map((e) => e.title), ['Lagos Tech Meetup', 'Draft only']);
    assert.equal(mine[0].tiers[0].seatsLeft, 5);
    assert.ok(mine.every((e) => !('organizerId' in e)));
  });

  // ---- S13 bookings

  test('S13: attendee B cannot read, pay or cancel attendee A\'s booking', async () => {
    const { tier } = await publishedTier(await tokenOf('org@example.com', 'organizer'));
    const ada = await tokenOf('ada@example.com');
    const bayo = await tokenOf('bayo@example.com');
    const { reference } = (await call('POST', '/api/bookings', { token: ada, body: { tierId: tier.id, quantity: 2 } })).body;

    assertError(await call('GET', `/api/bookings/${reference}`, { token: bayo }), 403, 'FORBIDDEN');
    assertError(await call('POST', `/api/bookings/${reference}/pay`, { token: bayo, body: { paymentToken: 'tok_success' } }), 403, 'FORBIDDEN');
    assertError(await call('POST', `/api/bookings/${reference}/cancel`, { token: bayo }), 403, 'FORBIDDEN');
    assertError(await call('GET', '/api/bookings/NOSUCHREF', { token: bayo }), 404, 'NOT_FOUND');

    const own = await call('GET', `/api/bookings/${reference}`, { token: ada });
    assert.equal(own.status, 200);
    assert.equal(own.body.status, 'pending');
    assert.equal(own.body.event.title, 'Lagos Tech Meetup');
    assert.equal(own.body.tierName, 'General');
    assert.ok(!('chargeId' in own.body));
  });

  test('S13: the booking list holds only your own bookings, newest first', async () => {
    const { tier } = await publishedTier(await tokenOf('org@example.com', 'organizer'));
    const ada = await tokenOf('ada@example.com');
    const bayo = await tokenOf('bayo@example.com');
    const first = (await call('POST', '/api/bookings', { token: ada, body: { tierId: tier.id, quantity: 1 } })).body;
    await call('POST', '/api/bookings', { token: bayo, body: { tierId: tier.id, quantity: 1 } });
    const third = (await call('POST', '/api/bookings', { token: ada, body: { tierId: tier.id, quantity: 2 } })).body;

    const adaList = (await call('GET', '/api/bookings', { token: ada })).body.bookings;
    assert.deepEqual(adaList.map((b) => b.reference), [third.reference, first.reference]);
    assert.equal((await call('GET', '/api/bookings', { token: bayo })).body.bookings.length, 1);
    const nobody = await tokenOf('cleo@example.com');
    assert.deepEqual((await call('GET', '/api/bookings', { token: nobody })).body, { bookings: [] });
  });

  test('the whole flow: organizer publishes, attendee books and pays, and sees the ticket', async () => {
    const { eventId, tier } = await publishedTier(await tokenOf('org@example.com', 'organizer'));
    const ada = await tokenOf('ada@example.com');
    const { reference } = (await call('POST', '/api/bookings', { token: ada, body: { tierId: tier.id, quantity: 2 } })).body;
    const declined = await call('POST', `/api/bookings/${reference}/pay`, { token: ada, body: { paymentToken: 'tok_declined' } });
    assertError(declined, 402, 'PAYMENT_DECLINED');
    const paid = await call('POST', `/api/bookings/${reference}/pay`, { token: ada, body: { paymentToken: 'tok_success' } });
    assert.equal(paid.body.status, 'paid');
    assert.equal((await call('GET', '/api/bookings', { token: ada })).body.bookings[0].status, 'paid');
    assert.equal((await call('GET', `/api/events/${eventId}`)).body.seatsLeft, 3);
  });
});