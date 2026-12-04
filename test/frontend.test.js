// Tests for the website's plain logic (public/js). The screens themselves are checked in a browser.
import { after, before, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { createApp } from '../src/http/app.js';
import {
  ApiError,
  cancelBooking,
  createBooking,
  getEvent,
  listEvents,
  pay,
  resetMockData,
  tokenForCard,
} from '../public/js/api.js';
import { events as mockEvents } from '../public/js/mockData.js';
import { posterIndex } from '../public/js/poster.js';
import {
  formatClock,
  formatLongDate,
  formatPrice,
  formatShortDate,
  formatTime,
  maxQuantity,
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
    assert.equal(formatTime('2026-12-19T16:00:00Z'), '5:00\u00a0pm');
    assert.equal(formatTime('2027-02-13T09:00:00Z'), '10:00\u00a0am');
  });
  test('a late UTC time can be the next day in Lagos', () => {
    assert.equal(formatShortDate('2026-12-19T23:30:00Z').day, '20');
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
    assert.ok(mockEvents.every((event) => posterIndex(event.id) >= 0 && posterIndex(event.id) < 6));
  });
});

describe('mock api: listEvents', () => {
  before(resetMockData);

  test('returns published events as { events } with summary numbers', async () => {
    const { events } = await listEvents();
    assert.equal(events.length, 6);
    const meetup = events.find((event) => event.id === 'evt-lagos-tech-meetup');
    assert.equal(meetup.minPriceCents, 500000);
    assert.equal(meetup.seatsLeft, 90);
    assert.equal(meetup.tierCount, 3);
    assert.equal('tiers' in meetup, false);
  });
  test('sorts by date by default, then by price and availability', async () => {
    const dates = (await listEvents()).events.map((event) => event.startsAt);
    assert.deepEqual(dates, [...dates].sort());
    const prices = (await listEvents({ sort: 'price' })).events.map((event) => event.minPriceCents);
    assert.deepEqual(prices, [...prices].sort((a, b) => a - b));
    const seats = (await listEvents({ sort: 'availability' })).events.map((event) => event.seatsLeft);
    assert.deepEqual(seats, [...seats].sort((a, b) => b - a));
  });
  test('filters by city, text and maximum price', async () => {
    assert.deepEqual(
      (await listEvents({ city: 'lagos' })).events.map((event) => event.city),
      ['Lagos', 'Lagos'],
    );
    assert.deepEqual((await listEvents({ q: 'yaba' })).events.map((event) => event.title), ['Lagos Tech Meetup']);
    const cheap = (await listEvents({ maxPriceCents: 500000 })).events.map((event) => event.title);
    assert.deepEqual(cheap.sort(), ['Ibadan Food Fair', 'Kano Design Week', 'Lagos Tech Meetup']);
    assert.deepEqual((await listEvents({ q: 'nothing like this' })).events, []);
  });
  test('a bad sort is a VALIDATION error', async () => {
    await rejectsWith(listEvents({ sort: 'cheapest' }), 'VALIDATION');
  });
});

describe('mock api: getEvent', () => {
  before(resetMockData);

  test('returns the event with its tiers and seatsLeft', async () => {
    const event = await getEvent('evt-lagos-tech-meetup');
    assert.deepEqual(
      event.tiers.map((tier) => [tier.name, tier.seatsLeft]),
      [['General', 84], ['VIP', 6], ['Early bird', 0]],
    );
  });
  test('an unknown id is NOT_FOUND', async () => {
    await rejectsWith(getEvent('nope'), 'NOT_FOUND');
  });
});

describe('mock api: booking and paying', () => {
  before(resetMockData);

  test('a booking is pending, priced in whole cents, and takes the seats', async () => {
    const booking = await createBooking({ tierId: 'tier-ltm-general', quantity: 2 });
    assert.equal(booking.status, 'pending');
    assert.equal(booking.amountCents, 1000000);
    assert.match(booking.reference, /^[A-Z2-9]{8}$/);
    assert.equal((await getEvent('evt-lagos-tech-meetup')).tiers[0].seatsLeft, 82);
  });
  test('a sold-out tier cannot be booked', async () => {
    await rejectsWith(createBooking({ tierId: 'tier-ltm-early', quantity: 1 }), 'SOLD_OUT');
    await rejectsWith(createBooking({ tierId: 'tier-phc-general', quantity: 1 }), 'SOLD_OUT');
  });
  test('more than the seats left, or more than 10, is refused and nothing changes', async () => {
    await rejectsWith(createBooking({ tierId: 'tier-ltm-vip', quantity: 7 }), 'SOLD_OUT');
    await rejectsWith(createBooking({ tierId: 'tier-ltm-general', quantity: 11 }), 'VALIDATION');
    await rejectsWith(createBooking({ tierId: 'tier-ltm-general', quantity: 0 }), 'VALIDATION');
    await rejectsWith(createBooking({ tierId: 'missing', quantity: 1 }), 'NOT_FOUND');
    assert.equal((await getEvent('evt-lagos-tech-meetup')).tiers[1].seatsLeft, 6);
  });
  test('a declined card keeps the booking pending, and the attendee can try again', async () => {
    const { reference } = await createBooking({ tierId: 'tier-ibf-entry', quantity: 1 });
    await rejectsWith(pay(reference, { paymentToken: 'tok_declined' }), 'PAYMENT_DECLINED');
    const paid = await pay(reference, { paymentToken: 'tok_success' });
    assert.equal(paid.status, 'paid');
  });
  test('a paid booking cannot be paid or cancelled again', async () => {
    const { reference } = await createBooking({ tierId: 'tier-kdw-pass', quantity: 1 });
    await pay(reference, { paymentToken: 'tok_success' });
    await rejectsWith(pay(reference, { paymentToken: 'tok_success' }), 'INVALID_TRANSITION');
    await rejectsWith(cancelBooking(reference), 'INVALID_STATE');
  });
  test('cancelling gives the seats back, and twice is harmless', async () => {
    const before = (await getEvent('evt-abuja-jazz-night')).tiers[0].seatsLeft;
    const { reference } = await createBooking({ tierId: 'tier-ajn-general', quantity: 3 });
    assert.equal((await getEvent('evt-abuja-jazz-night')).tiers[0].seatsLeft, before - 3);
    assert.equal((await cancelBooking(reference)).status, 'cancelled');
    assert.equal((await cancelBooking(reference)).status, 'cancelled');
    assert.equal((await getEvent('evt-abuja-jazz-night')).tiers[0].seatsLeft, before);
    await rejectsWith(pay(reference, { paymentToken: 'tok_success' }), 'INVALID_TRANSITION');
  });
  test('unknown booking and bad token', async () => {
    await rejectsWith(pay('NOPE', { paymentToken: 'tok_success' }), 'NOT_FOUND');
    const { reference } = await createBooking({ tierId: 'tier-ibf-entry', quantity: 1 });
    await rejectsWith(pay(reference, { paymentToken: 'visa' }), 'VALIDATION');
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
      '/css/styles.css': 'text/css',
      '/js/api.js': 'text/javascript',
      '/js/pages/home.js': 'text/javascript',
      '/js/pages/event.js': 'text/javascript',
      '/fonts/DMSans-latin.woff': 'font/woff',
    };
    for (const [path, type] of Object.entries(expected)) {
      const response = await fetch(base + path);
      assert.equal(response.status, 200, path);
      assert.ok(response.headers.get('content-type').startsWith(type), path);
    }
  });
});

describe('no page calls fetch or innerHTML', () => {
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
      if (file.startsWith('pages/')) assert.equal(/\bfetch\s*\(/.test(source), false, `${file} calls fetch`);
    }
  });
});