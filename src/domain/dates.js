// Date checks shared by event creation and event search.

const DATE_ONLY = /^(\d{4})-(\d{2})-(\d{2})$/;
// Date, time and time zone, for example 2026-12-05T17:00:00Z
const DATE_TIME =
  /^(\d{4}-\d{2}-\d{2})T([01]\d|2[0-3]):[0-5]\d(:[0-5]\d(\.\d{1,3})?)?(Z|[+-]([01]\d|2[0-3]):[0-5]\d)$/;

// "2026-12-05" -> the time at the start of that UTC day, or null if invalid.
export function parseDateOnly(value) {
  const match = typeof value === 'string' ? DATE_ONLY.exec(value) : null;
  if (!match) return null;
  const [year, month, day] = match.slice(1).map(Number);
  const date = new Date(0);
  date.setUTCFullYear(year, month - 1, day);
  // JavaScript turns 30 February into 2 March, so check nothing rolled over.
  if (date.getUTCMonth() !== month - 1 || date.getUTCDate() !== day) return null;
  return date.getTime();
}

// A full date and time -> its time in milliseconds, or null if invalid.
export function parseDateTime(value) {
  const match = typeof value === 'string' ? DATE_TIME.exec(value) : null;
  if (!match || parseDateOnly(match[1]) === null) return null;
  return Date.parse(value);
}