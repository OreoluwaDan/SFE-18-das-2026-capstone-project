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
// How long the server holds seats for an unpaid booking. It is the same 10 minutes as
// BOOKING_HOLD_MS in src/domain/timing.js. The server enforces it; the pages only show it.
export const HOLD_SECONDS = 10 * 60;

export function secondsLeft(deadlineMs, nowMs) {
  return Math.max(0, Math.ceil((deadlineMs - nowMs) / 1000));
}

// 582 -> '09:42'
export function formatClock(totalSeconds) {
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  return `${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`;
}

// ---- QR picture

// The dark squares as one SVG path. A run of dark squares on a row is one rectangle.
export function qrPath(modules) {
  const parts = [];
  modules.forEach((row, y) => {
    let x = 0;
    while (x < row.length) {
      if (!row[x]) {
        x += 1;
      } else {
        let end = x;
        while (end < row.length && row[end]) end += 1;
        parts.push(`M${x} ${y}h${end - x}v1h${x - end}z`);
        x = end;
      }
    }
  });
  return parts.join('');
}

// The QR code is always black on white, in both themes, so a phone can read it. The empty
// border of 4 squares around it is part of the standard.
const QUIET_ZONE = 4;
export function drawQr(modules, label) {
  const size = modules.length + QUIET_ZONE * 2;
  return svg(
    'svg',
    {
      class: 'qr',
      viewBox: `${-QUIET_ZONE} ${-QUIET_ZONE} ${size} ${size}`,
      role: 'img',
      'aria-label': label,
      'shape-rendering': 'crispEdges',
    },
    [
      svg('rect', { x: -QUIET_ZONE, y: -QUIET_ZONE, width: size, height: size, fill: '#fff' }),
      svg('path', { d: qrPath(modules), fill: '#000' }),
    ],
  );
}

// ---- Check-in

// The line for an event in the check-in list: its name and its date, as text.
export function checkinOption({ title, startsAt }) {
  return `${title} · ${formatLongDate(startsAt)}`;
}

// What the door sees when a scan is refused: a short title, and one sentence.
export function checkinProblem({ code, message, details = {} }) {
  const when = details.checkedInAt
    ? ` at ${formatTime(details.checkedInAt)} on ${formatLongDate(details.checkedInAt)}`
    : '';
  switch (code) {
    case 'INVALID_TICKET':
      return { title: 'Do not admit', text: 'This is not a valid ticket code.' };
    case 'ALREADY_CHECKED_IN':
      return { title: 'Do not admit', text: `This ticket was already used${when}.` };
    case 'WRONG_EVENT':
      return { title: 'Wrong event', text: `This ticket is for ${details.eventTitle ?? 'a different event'}.` };
    case 'TICKET_CANCELLED':
      return { title: 'Do not admit', text: 'This booking was cancelled or refunded.' };
    case 'TICKET_NOT_PAID':
      return { title: 'Do not admit', text: 'This booking was never paid.' };
    case 'RATE_LIMITED':
      return { title: 'Too many tries', text: message };
    case 'FORBIDDEN':
      return { title: 'Staff only', text: 'Only staff accounts can check people in.' };
    default:
      return { title: 'Could not check in', text: message || 'Try again.' };
  }
}

// ---- Refunds

// The sentence shown before someone cancels. `preview` is what the refund-preview call returns.
export function describeRefund({ amountCents, percent, refundCents, paid }) {
  if (!paid) return 'This booking is not paid, so nothing will be charged or refunded.';
  if (refundCents <= 0) {
    return `No money comes back: the event is less than 2 days away. Your ${formatPrice(amountCents)} is not refunded.`;
  }
  if (percent === 100) return `You get back ${formatPrice(refundCents)}, all of what you paid.`;
  return `You get back ${formatPrice(refundCents)}, ${percent}% of the ${formatPrice(amountCents)} you paid.`;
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


// ---- Organizer form helpers

// What an organizer types as a price, in naira, becomes whole cents.
// '5000' -> 500000, '5,000.50' -> 500050, '12.345' -> null (not a price).
export function nairaToCents(text) {
  const clean = String(text).trim().replace(/[,\s₦]/g, '');
  if (!/^\d{1,9}(\.\d{1,2})?$/.test(clean)) return null;
  const [naira, kobo = ''] = clean.split('.');
  return Number(naira) * 100 + Number(kobo.padEnd(2, '0'));
}

// A date and time typed as Lagos time ('2026-12-19T17:00') becomes the
// universal time the API wants ('2026-12-19T16:00:00.000Z'). Null if it is not a real time.
export function lagosInputToIso(text) {
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(text)) return null;
  const time = Date.parse(`${text}:00+01:00`);
  if (Number.isNaN(time)) return null;
  // JavaScript turns 30 February into 2 March, so check nothing rolled over.
  const lagosClock = new Date(time + 60 * 60 * 1000).toISOString().slice(0, 16);
  return lagosClock === text ? new Date(time).toISOString() : null;
}

// ---- Form fields shared by the login and organizer pages

// A label, an input and a place for its error message, joined with aria-describedby.
export function formField({ id, label, type = 'text', autocomplete, inputmode, placeholder, className }) {
  const error = el('p', { class: 'error', id: `${id}-error` });
  const input = el('input', {
    id,
    name: id,
    type,
    class: className,
    placeholder,
    autocomplete,
    inputmode,
    'aria-describedby': `${id}-error`,
  });
  return { input, error, wrap: el('div', { class: 'field' }, [el('label', { for: id, text: label }), input, error]) };
}

export function clearFieldProblems(fields) {
  for (const { input, error } of Object.values(fields)) {
    input.removeAttribute('aria-invalid');
    error.textContent = '';
  }
}

// problems is { fieldName: message }. Returns true if there were any, and moves focus to the first.
export function showFieldProblems(fields, problems) {
  const names = Object.keys(problems);
  for (const name of names) {
    fields[name].input.setAttribute('aria-invalid', 'true');
    fields[name].error.textContent = problems[name];
  }
  if (names.length > 0) fields[names[0]].input.focus();
  return names.length > 0;
}