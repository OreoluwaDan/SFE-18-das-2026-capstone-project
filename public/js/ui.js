// Small helpers shared by every page.
// Data is only ever put on the page with textContent or text nodes, never innerHTML.

export const MAX_QUANTITY = 10;
export const LOW_STOCK = 10;

const SVG_NAMESPACE = 'http://www.w3.org/2000/svg';

function applyProps(node, props) {
  for (const [name, value] of Object.entries(props)) {
    if (value === undefined || value === null || value === false) continue;
    if (name === 'text') node.textContent = value;
    else if (name === 'class') node.setAttribute('class', value);
    else if (name.startsWith('on') && typeof value === 'function') {
      node.addEventListener(name.slice(2), value);
    } else if (value === true) node.setAttribute(name, '');
    else node.setAttribute(name, String(value));
  }
}

function addChildren(node, children) {
  for (const child of [].concat(children)) {
    if (child === undefined || child === null || child === false) continue;
    node.append(child); // a string becomes a text node, never HTML
  }
  return node;
}

// el('a', { href: '/', class: 'logo' }, ['Home'])
export function el(tag, props = {}, children = []) {
  const node = document.createElement(tag);
  applyProps(node, props);
  return addChildren(node, children);
}

// Same as el(), for SVG elements.
export function svg(tag, props = {}, children = []) {
  const node = document.createElementNS(SVG_NAMESPACE, tag);
  applyProps(node, props);
  return addChildren(node, children);
}

// ---- Prices: whole cents in, text out. This is the only place that formats money.

export function formatPrice(cents) {
  if (!Number.isSafeInteger(cents) || cents < 0) {
    throw new RangeError('A price must be a whole number of cents, 0 or more');
  }
  const naira = Math.trunc(cents / 100).toLocaleString('en-US');
  const kobo = cents % 100;
  return `₦${naira}${kobo === 0 ? '' : `.${String(kobo).padStart(2, '0')}`}`;
}

// ---- Dates. Every event is in Nigeria, which has one time zone and no daylight saving,
// so times are shown in Lagos time for every viewer. A time zone can be passed in (tests do).

export const EVENT_TIME_ZONE = 'Africa/Lagos';

function dateParts(iso, timeZone = EVENT_TIME_ZONE) {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone,
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  }).formatToParts(new Date(iso));
  const get = (type) => parts.find((part) => part.type === type).value;
  return { weekday: get('weekday'), day: get('day'), month: get('month'), year: get('year') };
}

// { day: '19', weekday: 'Sat', month: 'Dec' }
export function formatShortDate(iso, timeZone) {
  const { weekday, day, month } = dateParts(iso, timeZone);
  return { day, weekday: weekday.slice(0, 3), month: month.slice(0, 3) };
}

// 'Saturday 19 December 2026'
export function formatLongDate(iso, timeZone) {
  const { weekday, day, month, year } = dateParts(iso, timeZone);
  return `${weekday} ${day} ${month} ${year}`;
}

// '5:00 pm' (the space is a non-breaking one, so it never wraps)
export function formatTime(iso, timeZone = EVENT_TIME_ZONE) {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone,
    hour: 'numeric',
    minute: '2-digit',
    hour12: true,
  }).formatToParts(new Date(iso));
  const get = (type) => parts.find((part) => part.type === type).value;
  return `${get('hour')}:${get('minute')}\u00a0${get('dayPeriod').toLowerCase()}`;
}

// ---- Seats

// A quantity cannot go above 10 or above the seats left.
export function maxQuantity(seatsLeft) {
  return Math.max(0, Math.min(MAX_QUANTITY, seatsLeft));
}

// level is 'out', 'low' or 'ok'. The words are always shown, so colour is never the only signal.
export function stockInfo(seatsLeft) {
  if (seatsLeft <= 0) return { level: 'out', text: 'Sold out' };
  if (seatsLeft <= LOW_STOCK) return { level: 'low', text: `${seatsLeft} left` };
  return { level: 'ok', text: `${seatsLeft} left` };
}

// ---- Hold countdown

export function secondsLeft(deadlineMs, nowMs) {
  return Math.max(0, Math.ceil((deadlineMs - nowMs) / 1000));
}

// 582 -> '09:42'
export function formatClock(totalSeconds) {
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  return `${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`;
}

// ---- Checkout form

// Returns { fieldName: message } for every problem, or {} when the form is fine.
// `tokenForCard` is passed in, so this file does not depend on api.js.
export function validateCardForm({ name, number, expiry, code }, tokenForCard) {
  const problems = {};
  if (name.trim() === '') problems.name = 'Enter the name on the card.';
  if (number.trim() === '') problems.number = 'Enter the card number.';
  else if (tokenForCard(number) === null) {
    problems.number = 'Use a demo card: 4242 4242 4242 4242 or 4000 0000 0000 0002.';
  }
  if (!/^(0[1-9]|1[0-2])\s*\/?\s*\d{2}$/.test(expiry.trim())) {
    problems.expiry = 'Enter the expiry as MM / YY.';
  }
  if (!/^\d{3,4}$/.test(code.trim())) problems.code = 'Enter the 3 or 4 digit security code.';
  return problems;
}