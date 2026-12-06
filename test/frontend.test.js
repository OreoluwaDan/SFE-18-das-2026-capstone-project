// Tests for the website's plain logic (public/js). The screens themselves are checked in a browser.
import { after, before, beforeEach, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { createApp } from '../src/http/app.js';
import { createTicketingApp } from '../src/wiring.js';
import {
  ApiError,
  acceptOffer,
  addTier,
  cancelBooking,
  checkIn,
  createBooking,
  createEvent,
  getEvent,
  getRefundPreview,
  getTicket,
  joinWaitlist,
  listEvents,
  listMyBookings,
  listMyEvents,
  listMyWaitlist,
  login,
  logout,
  pay,
  publishEvent,
  setApiBase,
  signup,
  tokenForCard,
  unpublishEvent,
} from '../public/js/api.js';
import { posterIndex } from '../public/js/poster.js';
import { clearSession, getSession, loginUrl, safeNext, saveSession } from '../public/js/session.js';
import {
  HOLD_SECONDS,
  checkinOption,
  checkinProblem,
  describeRefund,
  formatClock,
  formatLongDate,
  formatPrice,
  formatShortDate,
  formatTime,
  lagosInputToIso,
  maxQuantity,
  nairaToCents,
  qrPath,
  secondsLeft,
  stockInfo,
  validateCardForm,
} from '../public/js/ui.js';

const rejectsWith = (promise, code) =>
  assert.rejects(promise, (error) => error instanceof ApiError && error.code === code);

describe('formatPrice', () => {
  test('formats whole cents as naira', () => {
    assert.equal(formatPrice(250000), '₦2,500');
    assert.equal(formatPrice(500000), '₦5,000');
    assert.equal(formatPrice(1500000), '₦15,000');
    assert.equal(formatPrice(0), '₦0');
  });
  test('shows kobo only when there are some', () => {
    assert.equal(formatPrice(250050), '₦2,500.50');
    assert.equal(formatPrice(105), '₦1.05');
  });
  test('refuses anything that is not whole cents', () => {
    for (const bad of [-1, 1.5, '100', NaN, undefined, null]) {
      assert.throws(() => formatPrice(bad), RangeError);
    }
  });
});

describe('dates and times (Lagos time)', () => {
  test('short and long dates', () => {
    assert.deepEqual(formatShortDate('2026-12-19T16:00:00Z'), { day: '19', weekday: 'Sat', month: 'Dec' });
    assert.equal(formatLongDate('2026-12-19T16:00:00Z'), 'Saturday 19 December 2026');
  });
  test('time uses a non-breaking space', () => {
    assert.equal(formatTime('2026-12-19T16:00:00Z'), '5:00 pm');
    assert.equal(formatTime('2027-02-13T09:00:00Z'), '10:00 am');
  });
  test('a late UTC time can be the next day in Lagos', () => {
    assert.equal(formatShortDate('2026-12-19T23:30:00Z').day, '20');
  });
});

describe('QR picture helpers', () => {
  test('qrPath draws each run of dark squares on a row as one rectangle', () => {
    assert.equal(qrPath([[true, true, false, true], [false, false, false, false], [true, false, false, false]]), 'M0 0h2v1h-2zM3 0h1v1h-1zM0 2h1v1h-1z');
    assert.equal(qrPath([]), '');
    assert.equal(qrPath([[false, false]]), '');
  });
});

describe('check-in messages', () => {
  test('the event list names the event and its date as text', () => {
    assert.equal(
      checkinOption({ title: 'Lagos Tech Meetup', startsAt: '2026-12-19T17:00:00Z' }),
      'Lagos Tech Meetup · Saturday 19 December 2026',
    );
  });
  test('every refusal tells the door what to do, in one sentence', () => {
    const when = '2026-12-06T11:02:00Z';
    assert.deepEqual(checkinProblem({ code: 'INVALID_TICKET' }), { title: 'Do not admit', text: 'This is not a valid ticket code.' });
    assert.deepEqual(checkinProblem({ code: 'ALREADY_CHECKED_IN', details: { checkedInAt: when } }), {
      title: 'Do not admit',
      text: 'This ticket was already used at 12:02\u00a0pm on Sunday 6 December 2026.',
    });
    assert.deepEqual(checkinProblem({ code: 'ALREADY_CHECKED_IN' }), { title: 'Do not admit', text: 'This ticket was already used.' });
    assert.deepEqual(checkinProblem({ code: 'WRONG_EVENT', details: { eventTitle: 'Abuja Jazz Night' } }), {
      title: 'Wrong event',
      text: 'This ticket is for Abuja Jazz Night.',
    });
    assert.equal(checkinProblem({ code: 'TICKET_CANCELLED' }).text, 'This booking was cancelled or refunded.');
    assert.equal(checkinProblem({ code: 'TICKET_NOT_PAID' }).text, 'This booking was never paid.');
    assert.equal(checkinProblem({ code: 'RATE_LIMITED', message: 'Too many attempts. Try again in 9 seconds.' }).text, 'Too many attempts. Try again in 9 seconds.');
    assert.equal(checkinProblem({ code: 'SOMETHING_NEW', message: 'Oops' }).text, 'Oops');
    assert.equal(checkinProblem({ code: 'SOMETHING_NEW' }).text, 'Try again.');
  });
});

describe('describeRefund', () => {
  test('says what comes back, in naira', () => {
    assert.equal(
      describeRefund({ amountCents: 1000000, percent: 100, refundCents: 1000000, paid: true }),
      'You get back ₦10,000, all of what you paid.',
    );
    assert.equal(
      describeRefund({ amountCents: 1000000, percent: 50, refundCents: 500000, paid: true }),
      'You get back ₦5,000, 50% of the ₦10,000 you paid.',
    );
  });
  test('says plainly when nothing comes back, and for an unpaid booking', () => {
    assert.match(describeRefund({ amountCents: 1000000, percent: 0, refundCents: 0, paid: true }), /No money comes back/);
    assert.match(describeRefund({ amountCents: 1000000, percent: 0, refundCents: 0, paid: false }), /not paid/);
  });
  test('the hold shown on the pages is the 10 minutes the server enforces', () => {
    assert.equal(HOLD_SECONDS, 600);
  });
});

describe('quantity, stock and countdown', () => {
  test('quantity never goes above 10 or above the seats left', () => {
    assert.equal(maxQuantity(100), 10);
    assert.equal(maxQuantity(10), 10);
    assert.equal(maxQuantity(6), 6);
    assert.equal(maxQuantity(0), 0);
    assert.equal(maxQuantity(-3), 0);
  });
  test('stock text always has words', () => {
    assert.deepEqual(stockInfo(0), { level: 'out', text: 'Sold out' });
    assert.deepEqual(stockInfo(6), { level: 'low', text: '6 left' });
    assert.deepEqual(stockInfo(140), { level: 'ok', text: '140 left' });
  });
  test('clock counts down and stops at zero', () => {
    assert.equal(formatClock(582), '09:42');
    assert.equal(formatClock(600), '10:00');
    assert.equal(formatClock(0), '00:00');
    assert.equal(secondsLeft(10_000, 1_000), 9);
    assert.equal(secondsLeft(10_000, 9_500), 1);
    assert.equal(secondsLeft(10_000, 20_000), 0);
  });
});

describe('card form', () => {
  const good = { name: 'Ada Okafor', number: '4242 4242 4242 4242', expiry: '08 / 28', code: '123' };
  test('a good form has no problems', () => {
    assert.deepEqual(validateCardForm(good, tokenForCard), {});
  });
  test('each empty or wrong field is named', () => {
    const problems = validateCardForm({ name: ' ', number: '', expiry: '13/28', code: '12' }, tokenForCard);
    assert.deepEqual(Object.keys(problems), ['name', 'number', 'expiry', 'code']);
  });
  test('only the two demo cards are accepted', () => {
    assert.equal(tokenForCard('4242 4242 4242 4242'), 'tok_success');
    assert.equal(tokenForCard('4000000000000002'), 'tok_declined');
    assert.equal(tokenForCard('1111 1111 1111 1111'), null);
    assert.ok(validateCardForm({ ...good, number: '1111 1111 1111 1111' }, tokenForCard).number);
  });
});

describe('poster', () => {
  test('an event always gets the same picture', () => {
    assert.equal(posterIndex('evt-abuja-jazz-night'), posterIndex('evt-abuja-jazz-night'));
    for (const id of ['a', 'evt-1', 'f3cf6b0a-2a37-4851-94cc-81e6fde1e817', '']) {
      assert.ok(posterIndex(id) >= 0 && posterIndex(id) < 6);
    }
  });
});

describe('api.js talks to the real server', () => {
  let server;
  let base;

  const eventDetails = { title: 'Lagos Tech Meetup', city: 'Lagos', venue: 'Yaba Hub', startsAt: '2026-12-19T17:00:00Z' };

  before(async () => {
    // A fixed clock, so these tests do not depend on today's date.
    server = createTicketingApp({ authSecret: 'test-secret-test-secret-test-1234', now: () => Date.parse('2026-12-01T09:00:00Z') });
    await new Promise((resolve) => server.listen(0, resolve));
    base = `http://localhost:${server.address().port}`;
    setApiBase(base);
  });
  after(() => new Promise((resolve) => server.close(resolve)));
  beforeEach(() => clearSession());

  // The organizer makes a published event with the given tiers. Returns it with its tiers.
  async function publishedEvent(email, title, tiers, city = 'Lagos') {
    await signup({ email, password: 'correct horse battery', role: 'organizer' });
    const event = await createEvent({ ...eventDetails, title, city });
    const made = [];
    for (const tier of tiers) made.push(await addTier(event.id, tier));
    await publishEvent(event.id);
    clearSession();
    return { event, tiers: made };
  }

  test('signup and login keep a session, and logout clears it', async () => {
    const user = await signup({ email: 'ada@example.com', password: 'correct horse battery', role: 'attendee' });
    assert.equal(user.role, 'attendee');
    assert.equal(getSession().user.email, 'ada@example.com');
    assert.ok(getSession().token);
    logout();
    assert.equal(getSession(), null);
    assert.equal((await login({ email: 'ADA@example.com', password: 'correct horse battery' })).id, user.id);
    assert.ok(getSession());
  });

  test('a wrong password, a repeated email and a short password carry the API error code', async () => {
    await rejectsWith(login({ email: 'ada@example.com', password: 'wrong password' }), 'INVALID_CREDENTIALS');
    assert.equal(getSession(), null);
    await rejectsWith(signup({ email: 'ada@example.com', password: 'correct horse battery', role: 'attendee' }), 'EMAIL_TAKEN');
    await rejectsWith(signup({ email: 'new@example.com', password: 'short', role: 'attendee' }), 'VALIDATION');
  });

  test('listEvents sends the filters and the server answers with { events }', async () => {
    await publishedEvent('org1@example.com', 'Cheap Lagos Show', [{ name: 'General', priceCents: 200000, capacity: 50 }]);
    await publishedEvent('org2@example.com', 'Abuja Jazz Night', [{ name: 'General', priceCents: 900000, capacity: 50 }], 'Abuja');
    const all = await listEvents();
    assert.ok(all.events.length >= 2);
    assert.deepEqual((await listEvents({ city: 'abuja' })).events.map((e) => e.title), ['Abuja Jazz Night']);
    assert.deepEqual((await listEvents({ q: 'cheap' })).events.map((e) => e.title), ['Cheap Lagos Show']);
    assert.ok((await listEvents({ maxPriceCents: 300000 })).events.every((e) => e.minPriceCents <= 300000));
    const prices = (await listEvents({ sort: 'price' })).events.map((e) => e.minPriceCents);
    assert.deepEqual(prices, [...prices].sort((a, b) => a - b));
    await rejectsWith(listEvents({ sort: 'cheapest' }), 'VALIDATION');
  });

  test('getEvent returns tiers with seatsLeft, and an unknown id is NOT_FOUND', async () => {
    const { event } = await publishedEvent('org3@example.com', 'Tiered Show', [
      { name: 'General', priceCents: 500000, capacity: 10 },
      { name: 'VIP', priceCents: 1500000, capacity: 2 },
    ]);
    const found = await getEvent(event.id);
    assert.deepEqual(found.tiers.map((t) => [t.name, t.seatsLeft]), [['General', 10], ['VIP', 2]]);
    await rejectsWith(getEvent('nope'), 'NOT_FOUND');
  });

  test('booking needs a login, and a refused login is forgotten', async () => {
    const { tiers } = await publishedEvent('org4@example.com', 'Login Show', [{ name: 'General', priceCents: 1000, capacity: 5 }]);
    await rejectsWith(createBooking({ tierId: tiers[0].id, quantity: 1 }), 'UNAUTHENTICATED');
    saveSession({ token: 'not.a.token', user: { id: 'x', email: 'x@example.com', role: 'attendee' } });
    await rejectsWith(createBooking({ tierId: tiers[0].id, quantity: 1 }), 'UNAUTHENTICATED');
    assert.equal(getSession(), null);
  });

  test('a sold-out tier cannot be booked, and too many or too few is refused', async () => {
    const { tiers } = await publishedEvent('org5@example.com', 'Small Show', [{ name: 'General', priceCents: 1000, capacity: 2 }]);
    await signup({ email: 'bayo@example.com', password: 'correct horse battery', role: 'attendee' });
    await createBooking({ tierId: tiers[0].id, quantity: 2 });
    await rejectsWith(createBooking({ tierId: tiers[0].id, quantity: 1 }), 'SOLD_OUT');
    await rejectsWith(createBooking({ tierId: tiers[0].id, quantity: 11 }), 'VALIDATION');
    await rejectsWith(createBooking({ tierId: tiers[0].id, quantity: 0 }), 'VALIDATION');
    await rejectsWith(createBooking({ tierId: 'missing', quantity: 1 }), 'NOT_FOUND');
  });

  test('a declined card keeps the booking pending, the attendee tries again, then it shows in my tickets', async () => {
    const { event, tiers } = await publishedEvent('org6@example.com', 'Pay Show', [{ name: 'General', priceCents: 250000, capacity: 5 }]);
    await signup({ email: 'cleo@example.com', password: 'correct horse battery', role: 'attendee' });
    const booking = await createBooking({ tierId: tiers[0].id, quantity: 2 });
    assert.equal(booking.status, 'pending');
    assert.equal(booking.amountCents, 500000);
    assert.match(booking.reference, /^[A-Z2-9]{8}$/);
    assert.equal((await getEvent(event.id)).tiers[0].seatsLeft, 3);

    await rejectsWith(pay(booking.reference, { paymentToken: 'tok_declined' }), 'PAYMENT_DECLINED');
    assert.equal((await pay(booking.reference, { paymentToken: 'tok_success' })).status, 'paid');
    await rejectsWith(pay(booking.reference, { paymentToken: 'tok_success' }), 'INVALID_TRANSITION');

    const { bookings } = await listMyBookings();
    assert.equal(bookings.length, 1);
    assert.equal(bookings[0].event.title, 'Pay Show');
    assert.equal(bookings[0].tierName, 'General');
  });

  test('cancelling a pending booking gives the seats back', async () => {
    const { event, tiers } = await publishedEvent('org7@example.com', 'Cancel Show', [{ name: 'General', priceCents: 1000, capacity: 4 }]);
    await signup({ email: 'dayo@example.com', password: 'correct horse battery', role: 'attendee' });
    const { reference } = await createBooking({ tierId: tiers[0].id, quantity: 3 });
    assert.equal((await cancelBooking(reference)).status, 'cancelled');
    assert.equal((await getEvent(event.id)).tiers[0].seatsLeft, 4);
  });

  test('another attendee cannot reach the booking, and an attendee cannot use organizer calls', async () => {
    const { tiers } = await publishedEvent('org8@example.com', 'Private Show', [{ name: 'General', priceCents: 1000, capacity: 4 }]);
    await signup({ email: 'ella@example.com', password: 'correct horse battery', role: 'attendee' });
    const { reference } = await createBooking({ tierId: tiers[0].id, quantity: 1 });
    await signup({ email: 'femi@example.com', password: 'correct horse battery', role: 'attendee' });
    await rejectsWith(cancelBooking(reference), 'FORBIDDEN');
    assert.deepEqual((await listMyBookings()).bookings, []);
    await rejectsWith(createEvent(eventDetails), 'FORBIDDEN');
    await rejectsWith(listMyEvents(), 'FORBIDDEN');
  });

    test('a tier with seats left cannot be waitlisted', async () => {
    const { tiers } = await publishedEvent('org12@example.com', 'Open Show', [{ name: 'General', priceCents: 1000, capacity: 5 }]);
    await signup({ email: 'kay@example.com', password: 'correct horse battery', role: 'attendee' });
    await rejectsWith(joinWaitlist(tiers[0].id), 'NOT_SOLD_OUT');
  });

  test('a paid booking shows its refund first, then cancelling refunds it', async () => {
    const { event, tiers } = await publishedEvent('org10@example.com', 'Refund Show', [{ name: 'General', priceCents: 250000, capacity: 5 }]);
    await signup({ email: 'gina@example.com', password: 'correct horse battery', role: 'attendee' });
    const { reference } = await createBooking({ tierId: tiers[0].id, quantity: 2 });
    await rejectsWith(cancelBooking('missing'), 'NOT_FOUND');
    const unpaid = await getRefundPreview(reference);
    assert.equal(unpaid.paid, false);
    await pay(reference, { paymentToken: 'tok_success' });

    // The event is 18 days after the fixed clock, so the whole price comes back.
    const preview = await getRefundPreview(reference);
    assert.deepEqual(preview, { reference, amountCents: 500000, percent: 100, refundCents: 500000, paid: true });
    assert.equal((await getEvent(event.id)).tiers[0].seatsLeft, 3);

    const cancelled = await cancelBooking(reference);
    assert.equal(cancelled.status, 'refunded');
    assert.equal(cancelled.refundCents, 500000);
    assert.equal((await getEvent(event.id)).tiers[0].seatsLeft, 5);
    await rejectsWith(cancelBooking(reference), 'INVALID_TRANSITION');
    await rejectsWith(getRefundPreview(reference), 'INVALID_TRANSITION');
  });

  test('a sold-out tier: join the waitlist, get the freed seat offered, accept it', async () => {
    const { event, tiers } = await publishedEvent('org11@example.com', 'Waitlist Show', [{ name: 'General', priceCents: 1000, capacity: 1 }]);
    await signup({ email: 'hana@example.com', password: 'correct horse battery', role: 'attendee' });
    const held = await createBooking({ tierId: tiers[0].id, quantity: 1 });
    const hana = getSession();

    await signup({ email: 'ife@example.com', password: 'correct horse battery', role: 'attendee' });
    const entry = await joinWaitlist(tiers[0].id);
    assert.equal(entry.status, 'waiting');
    assert.equal(entry.position, 1);
    assert.equal(entry.event.title, 'Waitlist Show');
    await rejectsWith(joinWaitlist(tiers[0].id), 'ALREADY_ON_WAITLIST');
    assert.equal((await listMyWaitlist()).entries.length, 1);

    // Hana gives the seat up, so Ife is offered it.
    saveSession(hana);
    await cancelBooking(held.reference);
    await rejectsWith(joinWaitlist('missing'), 'NOT_FOUND');
    // The freed seat is held for Ife, so the tier still counts as sold out. Jo can join the line.
    await signup({ email: 'jo@example.com', password: 'correct horse battery', role: 'attendee' });
    assert.equal((await joinWaitlist(tiers[0].id)).position, 1);

    await login({ email: 'ife@example.com', password: 'correct horse battery' });
    const [offer] = (await listMyWaitlist()).entries;
    assert.equal(offer.status, 'offered');
    assert.ok(Date.parse(offer.offerExpiresAt) > Date.parse('2026-12-01T09:00:00Z'));
    assert.equal((await getEvent(event.id)).tiers[0].seatsLeft, 0);

    const booking = await acceptOffer(offer.id);
    assert.equal(booking.status, 'pending');
    assert.equal(booking.quantity, 1);
    await rejectsWith(acceptOffer(offer.id), 'INVALID_STATE');
    assert.equal((await pay(booking.reference, { paymentToken: 'tok_success' })).status, 'paid');
  });

    test('a paid booking has a ticket code, staff check it in once, and forged codes are refused', async () => {
    const { event, tiers } = await publishedEvent('org13@example.com', 'Door Show', [{ name: 'General', priceCents: 1000, capacity: 5 }]);
    const { event: other } = await publishedEvent('org14@example.com', 'Other Show', [{ name: 'General', priceCents: 1000, capacity: 5 }]);
    await signup({ email: 'lola@example.com', password: 'correct horse battery', role: 'attendee' });
    const booking = await createBooking({ tierId: tiers[0].id, quantity: 2 });
    await rejectsWith(getTicket(booking.reference), 'INVALID_STATE');
    await pay(booking.reference, { paymentToken: 'tok_success' });
    const { code } = await getTicket(booking.reference);
    assert.equal(code.split('.').length, 2);

    // An attendee cannot scan, even their own ticket.
    await rejectsWith(checkIn({ code, eventId: event.id }), 'FORBIDDEN');

    await signup({ email: 'door13@example.com', password: 'correct horse battery', role: 'staff' });
    await rejectsWith(checkIn({ code, eventId: other.id }), 'WRONG_EVENT');
    await rejectsWith(checkIn({ code: `${code.slice(0, -3)}AAA`, eventId: event.id }), 'INVALID_TICKET');
    const admitted = await checkIn({ code, eventId: event.id });
    assert.deepEqual(
      { quantity: admitted.quantity, tierName: admitted.tierName, eventTitle: admitted.eventTitle, reference: admitted.reference },
      { quantity: 2, tierName: 'General', eventTitle: 'Door Show', reference: booking.reference },
    );
    assert.equal(admitted.checkedInAt, '2026-12-01T09:00:00.000Z');

    // The second scan is refused, and the error carries when the first one happened.
    await assert.rejects(checkIn({ code, eventId: event.id }), (error) => {
      assert.ok(error instanceof ApiError);
      assert.equal(error.code, 'ALREADY_CHECKED_IN');
      assert.equal(error.details.checkedInAt, '2026-12-01T09:00:00.000Z');
      return true;
    });
  });

  test('an organizer sees their own events and can unpublish one', async () => {
    await signup({ email: 'org9@example.com', password: 'correct horse battery', role: 'organizer' });
    const event = await createEvent({ ...eventDetails, title: 'Mine' });
    await addTier(event.id, { name: 'General', priceCents: 1000, capacity: 5 });
    await publishEvent(event.id);
    assert.equal((await listMyEvents()).events[0].status, 'published');
    await unpublishEvent(event.id);
    assert.equal((await listMyEvents()).events[0].status, 'draft');
    await rejectsWith(getEvent(event.id), 'NOT_FOUND');
  });

  test('a server that cannot be reached is NETWORK, and a reply that is not an API error is INTERNAL_ERROR', async () => {
    setApiBase('http://localhost:1');
    await rejectsWith(listEvents(), 'NETWORK');

    const broken = createServer((request, response) => {
      response.writeHead(500, { 'content-type': 'text/html' });
      response.end('<h1>Bad gateway</h1>');
    });
    await new Promise((resolve) => broken.listen(0, resolve));
    try {
      setApiBase(`http://localhost:${broken.address().port}`);
      await assert.rejects(listEvents(), (error) => error.code === 'INTERNAL_ERROR' && error.status === 500);
    } finally {
      await new Promise((resolve) => broken.close(resolve));
      setApiBase(base);
    }
  });
});

describe('session', () => {
  beforeEach(() => clearSession());

  test('a session is kept, and cleared', () => {
    assert.equal(getSession(), null);
    const session = { token: 't', user: { id: '1', email: 'a@example.com', role: 'attendee' } };
    saveSession(session);
    assert.deepEqual(getSession(), session);
    clearSession();
    assert.equal(getSession(), null);
  });

  test('"where to go after login" can only be a path on this site', () => {
    assert.equal(safeNext('/event.html?id=1'), '/event.html?id=1');
    for (const bad of [null, undefined, '', 'https://evil.example', '//evil.example', '/\\evil.example', 'javascript:alert(1)', 'event.html']) {
      assert.equal(safeNext(bad), '/');
    }
    assert.equal(loginUrl('/tickets.html'), '/login.html?next=%2Ftickets.html');
    assert.equal(loginUrl('//evil.example'), '/login.html?next=%2F');
  });
});

describe('organizer form helpers', () => {
  test('a naira price becomes whole cents', () => {
    assert.equal(nairaToCents('5000'), 500000);
    assert.equal(nairaToCents('5,000'), 500000);
    assert.equal(nairaToCents('₦2500.5'), 250050);
    assert.equal(nairaToCents('0'), 0);
    assert.equal(nairaToCents('0.05'), 5);
  });
  test('anything that is not a price is null', () => {
    for (const bad of ['', 'abc', '-5', '12.345', '1e5', '5.', '.5', '1234567890']) assert.equal(nairaToCents(bad), null, bad);
  });
  test('a Lagos date and time becomes universal time, and a fake date is null', () => {
    assert.equal(lagosInputToIso('2026-12-19T17:00'), '2026-12-19T16:00:00.000Z');
    assert.equal(lagosInputToIso('2026-12-19T00:30'), '2026-12-18T23:30:00.000Z');
    for (const bad of ['', '2026-02-30T10:00', '2026-13-01T10:00', '2026-12-19', '2026-12-19T25:00', 'soon']) {
      assert.equal(lagosInputToIso(bad), null, bad);
    }
  });
});

describe('the server serves the website files', () => {
  let server;
  let base;
  before(async () => {
    server = createApp();
    await new Promise((resolve) => server.listen(0, resolve));
    base = `http://localhost:${server.address().port}`;
  });
  after(() => new Promise((resolve) => server.close(resolve)));

  test('pages, scripts, styles and the font have the right types', async () => {
    const expected = {
      '/': 'text/html',
      '/event.html': 'text/html',
      '/login.html': 'text/html',
      '/tickets.html': 'text/html',
      '/organizer.html': 'text/html',
      '/css/styles.css': 'text/css',
      '/js/api.js': 'text/javascript',
      '/js/pages/home.js': 'text/javascript',
      '/js/pages/event.js': 'text/javascript',
      '/js/pages/login.js': 'text/javascript',
      '/js/pages/tickets.js': 'text/javascript',
      '/js/pages/organizer.js': 'text/javascript',
      '/js/session.js': 'text/javascript',
      '/fonts/DMSans-latin.woff': 'font/woff',
    };
    for (const [path, type] of Object.entries(expected)) {
      const response = await fetch(base + path);
      assert.equal(response.status, 200, path);
      assert.ok(response.headers.get('content-type').startsWith(type), path);
    }
  });
});

describe('only api.js calls fetch, and nothing writes innerHTML', () => {
  test('source files stay clean', async () => {
    const { readdir, readFile } = await import('node:fs/promises');
    const root = new URL('../public/js/', import.meta.url);
    const files = [
      ...(await readdir(root)).filter((name) => name.endsWith('.js')).map((name) => `${name}`),
      ...(await readdir(new URL('pages/', root))).map((name) => `pages/${name}`),
    ];
    for (const file of files) {
      // Whole-line comments are ignored, because some of them mention these words.
      const source = (await readFile(new URL(file, root), 'utf8')).replace(/^\s*\/\/.*$/gm, '');
      assert.equal(/innerHTML|outerHTML|insertAdjacentHTML|document\.write/.test(source), false, `${file} writes HTML`);
      if (file !== 'api.js') assert.equal(/\bfetch\s*\(/.test(source), false, `${file} calls fetch`);
    }
  });
});