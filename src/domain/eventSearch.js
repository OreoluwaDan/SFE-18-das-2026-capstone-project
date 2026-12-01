// Pure functions: event summaries go in, a new list comes out.

import { parseDateOnly, parseDateTime } from './dates.js';
import { DomainError } from './errors.js';
import { mergeSort } from './sorting.js';

const LAST_MS_OF_DAY = 24 * 60 * 60 * 1000 - 1;

function invalid(message) {
  return new DomainError('VALIDATION', message);
}

function requireList(summaries) {
  if (!Array.isArray(summaries)) throw invalid('summaries must be a list');
}

function optionalText(value, field) {
  if (value === undefined) return '';
  if (typeof value !== 'string') throw invalid(`${field} must be text`);
  return value.trim().toLowerCase();
}

// Turns a 'from' or 'to' value into milliseconds. A date with no time means the
// whole UTC day, so for 'to' we use the last millisecond of that day.
function boundary(value, field, isEnd) {
  if (value === undefined) return undefined;
  const dayStart = parseDateOnly(value);
  if (dayStart !== null) return isEnd ? dayStart + LAST_MS_OF_DAY : dayStart;
  const time = parseDateTime(value);
  if (time === null) throw invalid(`${field} must be a valid date`);
  return time;
}

export function filterEvents(summaries, criteria = {}) {
  requireList(summaries);
  if (criteria === null || typeof criteria !== 'object') throw invalid('criteria must be an object');
  const { q, city, from, to, maxPriceCents, onlyAvailable } = criteria;

  // Check all the criteria first, so bad input fails even if the list is empty.
  const text = optionalText(q, 'q');
  const wantedCity = optionalText(city, 'city');
  const fromTime = boundary(from, 'from', false);
  const toTime = boundary(to, 'to', true);
  if (maxPriceCents !== undefined && !(Number.isSafeInteger(maxPriceCents) && maxPriceCents >= 0)) {
    throw invalid('maxPriceCents must be a whole number, 0 or more');
  }
  if (onlyAvailable !== undefined && typeof onlyAvailable !== 'boolean') {
    throw invalid('onlyAvailable must be true or false');
  }

  return summaries.filter((event) => {
    const matchesText =
      event.title.toLowerCase().includes(text) || event.venue.toLowerCase().includes(text);
    if (!matchesText) return false;
    if (wantedCity && event.city.toLowerCase() !== wantedCity) return false;

    const startsAt = Date.parse(event.startsAt);
    if (fromTime !== undefined && startsAt < fromTime) return false;
    if (toTime !== undefined && startsAt > toTime) return false;

    // minPriceCents is null when an event has no tiers.
    if (maxPriceCents !== undefined) {
      if (event.minPriceCents === null || event.minPriceCents > maxPriceCents) return false;
    }
    return !onlyAvailable || event.seatsLeft > 0;
  });
}

const compareValues = (a, b) => (a < b ? -1 : a > b ? 1 : 0);

const byTitleThenId = (a, b) =>
  compareValues(a.title.toLowerCase(), b.title.toLowerCase()) || compareValues(a.id, b.id);

function byPrice(a, b) {
  // Events with no price go last.
  if (a.minPriceCents === null || b.minPriceCents === null) {
    return compareValues(a.minPriceCents === null, b.minPriceCents === null);
  }
  return compareValues(a.minPriceCents, b.minPriceCents);
}

const SORTERS = {
  // Compare real times, because dates can use different time zones.
  date: (a, b) => compareValues(Date.parse(a.startsAt), Date.parse(b.startsAt)),
  price: byPrice,
  availability: (a, b) => compareValues(b.seatsLeft, a.seatsLeft), // most first
};

export function sortEvents(summaries, sortBy = 'date') {
  requireList(summaries);
  if (typeof sortBy !== 'string' || !Object.hasOwn(SORTERS, sortBy)) {
    throw invalid('sortBy must be date, price or availability');
  }
  return mergeSort(summaries, (a, b) => SORTERS[sortBy](a, b) || byTitleThenId(a, b));
}

export function searchEvents(summaries, criteria, sortBy) {
  return sortEvents(filterEvents(summaries, criteria), sortBy);
}



// What an event list shows: the event plus numbers worked out from its tiers.
export function summarizeEvent(event, tiers) {
  return {
    ...event,
    tierCount: tiers.length,
    minPriceCents: tiers.length ? Math.min(...tiers.map((tier) => tier.priceCents)) : null,
    seatsLeft: tiers.reduce((total, tier) => total + tier.capacity - tier.sold, 0),
  };
}