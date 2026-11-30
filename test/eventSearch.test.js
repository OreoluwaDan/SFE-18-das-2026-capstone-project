import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { filterEvents, sortEvents, searchEvents } from '../src/domain/eventSearch.js';

// Builds an event summary. Each test changes only the fields it cares about.
function summary(changes) {
  return {
    id: changes.title,
    title: 'Event',
    city: 'Lagos',
    venue: 'Hall',
    startsAt: '2026-12-05T17:00:00Z',
    status: 'published',
    tierCount: 1,
    minPriceCents: 1000,
    seatsLeft: 10,
    ...changes,
  };
}

const titles = (events) => events.map((event) => event.title);

describe('S05: search, filter and sort', () => {
  test('1: searching "JAZZ" finds only Abuja Jazz Night', () => {
    const events = [summary({ title: 'Lagos Tech Meetup' }), summary({ title: 'Abuja Jazz Night' })];
    assert.deepEqual(titles(filterEvents(events, { q: 'JAZZ' })), ['Abuja Jazz Night']);
  });

  test('2: the city filter ignores capital letters', () => {
    const events = [summary({ title: 'A', city: 'Lagos' }), summary({ title: 'B', city: 'Abuja' })];
    assert.deepEqual(titles(filterEvents(events, { city: 'lagos' })), ['A']);
  });

  test('3: maximum price, sorted cheapest first, without events that have no tiers', () => {
    const events = [
      summary({ title: 'Dear', minPriceCents: 9000 }),
      summary({ title: 'Middle', minPriceCents: 5000 }),
      summary({ title: 'No tiers', tierCount: 0, minPriceCents: null }),
      summary({ title: 'Cheap', minPriceCents: 1000 }),
    ];
    const result = searchEvents(events, { maxPriceCents: 5000 }, 'price');
    assert.deepEqual(titles(result), ['Cheap', 'Middle']);
  });

  test('4: date sort is earliest first, with title order for equal start times', () => {
    const events = [
      summary({ title: 'Zebra' }),
      summary({ title: 'Later', startsAt: '2026-12-06T09:00:00Z' }),
      summary({ title: 'Apple' }),
    ];
    assert.deepEqual(titles(sortEvents(events, 'date')), ['Apple', 'Zebra', 'Later']);
  });

  test('5: a date-only "to" includes the whole day', () => {
    const events = [
      summary({ title: '5 PM' }),
      summary({ title: 'Next day', startsAt: '2026-12-06T00:00:00Z' }),
    ];
    assert.deepEqual(titles(filterEvents(events, { to: '2026-12-05' })), ['5 PM']);
  });

  test('6: bad dates, prices and sort options are VALIDATION errors', () => {
    const badCriteria = [{ from: 'soon' }, { to: '2026-02-30' }, { maxPriceCents: 10.5 }];
    for (const criteria of badCriteria) {
      assert.throws(() => filterEvents([], criteria), { code: 'VALIDATION' });
    }
    assert.throws(() => sortEvents([], 'popularity'), { code: 'VALIDATION' });
  });

  test('7: searching, filtering and sorting leave the original unchanged', () => {
    const events = [summary({ title: 'B' }), summary({ title: 'A' })];
    const before = structuredClone(events);
    filterEvents(events, { q: 'a' });
    sortEvents(events, 'date');
    searchEvents(events, {}, 'price');
    assert.deepEqual(events, before);
  });
});

describe('search edge cases', () => {
  test('q also matches the venue, but city must match exactly', () => {
    const events = [summary({ title: 'A', venue: 'Yaba Hub' })];
    assert.equal(filterEvents(events, { q: 'yaba' }).length, 1);
    assert.equal(filterEvents(events, { city: 'Lag' }).length, 0);
  });

  test('from and to include the exact boundary, across time zones', () => {
    const events = [summary({ title: 'A', startsAt: '2026-12-05T18:00:00+01:00' })];
    const exact = '2026-12-05T17:00:00Z';
    assert.equal(filterEvents(events, { from: exact, to: exact }).length, 1);
  });

  test('onlyAvailable removes sold-out events', () => {
    const events = [summary({ title: 'Full', seatsLeft: 0 }), summary({ title: 'Open' })];
    assert.deepEqual(titles(filterEvents(events, { onlyAvailable: true })), ['Open']);
  });

  test('price sort puts no-price events last', () => {
    const events = [summary({ title: 'None', minPriceCents: null }), summary({ title: 'Priced' })];
    assert.deepEqual(titles(sortEvents(events, 'price')), ['Priced', 'None']);
  });

  test('availability sort shows the most seats first', () => {
    const events = [summary({ title: 'Few', seatsLeft: 1 }), summary({ title: 'Many', seatsLeft: 9 })];
    assert.deepEqual(titles(sortEvents(events, 'availability')), ['Many', 'Few']);
  });

  test('ties are broken by title, then id', () => {
    const events = [
      summary({ title: 'Same', id: '2' }),
      summary({ title: 'Same', id: '1' }),
    ];
    assert.deepEqual(sortEvents(events, 'price').map((event) => event.id), ['1', '2']);
  });

  test('an empty list gives an empty list', () => {
    assert.deepEqual(searchEvents([], {}, 'date'), []);
  });
});