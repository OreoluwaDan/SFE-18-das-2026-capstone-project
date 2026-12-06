// Every page gets its data from here and nowhere else. Pages never call fetch.
// This is the only file that talks to the server.
//
// Each function returns what the real API returns (see docs/api-examples.md).
// A failure rejects with an ApiError. Its `code` is the API's error code, such as
// SOLD_OUT or UNAUTHENTICATED. Two codes are made here, not by the server:
//   NETWORK         the server could not be reached
//   INTERNAL_ERROR  the server answered with something that is not an API error
import { clearSession, getSession, saveSession } from './session.js';

export class ApiError extends Error {
  // `details` is extra facts from the server, such as when a ticket was first used.
  constructor(code, message, status = 0, details = undefined) {
    super(message);
    this.name = 'ApiError';
    this.code = code;
    this.status = status;
    this.details = details;
  }
}

// Tests point this at a server on another port. In the browser it stays empty.
let baseUrl = '';
export function setApiBase(url) {
  baseUrl = url;
}

async function request(method, path, { body, auth = false } = {}) {
  const headers = {};
  if (body !== undefined) headers['content-type'] = 'application/json';
  const session = auth ? getSession() : null;
  if (session) headers.authorization = `Bearer ${session.token}`;

  let response;
  try {
    response = await fetch(baseUrl + path, {
      method,
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  } catch {
    throw new ApiError('NETWORK', 'Could not reach the server. Check your connection, then try again.');
  }

  let data = null;
  try {
    data = await response.json();
  } catch {
    // Not JSON. Handled below.
  }

  if (!response.ok) {
    const code = data?.error?.code ?? 'INTERNAL_ERROR';
    // The server refused our token, so keep none. The page then asks for a login.
    if (auth && code === 'UNAUTHENTICATED') clearSession();
    throw new ApiError(code, data?.error?.message ?? 'Something went wrong. Try again.', response.status, data?.error?.details);
  }
  return data;
}

const enc = encodeURIComponent;

// ---- Accounts

export async function signup({ email, password, role }) {
  const result = await request('POST', '/api/auth/signup', { body: { email, password, role } });
  saveSession(result);
  return result.user;
}

export async function login({ email, password }) {
  const result = await request('POST', '/api/auth/login', { body: { email, password } });
  saveSession(result);
  return result.user;
}

export function logout() {
  clearSession();
}

// ---- Events (public)

// criteria: { q, city, maxPriceCents, sort }. Every part is optional.
export function listEvents({ q = '', city = '', maxPriceCents, sort = 'date' } = {}) {
  const query = new URLSearchParams();
  if (q.trim() !== '') query.set('q', q.trim());
  if (city.trim() !== '') query.set('city', city.trim());
  if (maxPriceCents !== undefined && maxPriceCents !== null) query.set('maxPriceCents', String(maxPriceCents));
  query.set('sort', sort);
  return request('GET', `/api/events?${query}`);
}

export function getEvent(id) {
  return request('GET', `/api/events/${enc(id)}`);
}

// ---- Bookings (a logged-in user)

export function createBooking({ tierId, quantity }) {
  return request('POST', '/api/bookings', { body: { tierId, quantity }, auth: true });
}

export function pay(reference, { paymentToken }) {
  return request('POST', `/api/bookings/${enc(reference)}/pay`, { body: { paymentToken }, auth: true });
}

export function cancelBooking(reference) {
  return request('POST', `/api/bookings/${enc(reference)}/cancel`, { auth: true });
}

// -> { bookings: [...] }, only this user's, newest first
export function listMyBookings() {
  return request('GET', '/api/bookings', { auth: true });
}

// The code for the QR picture of a paid booking. -> { reference, status, code }
export function getTicket(reference) {
  return request('GET', `/api/bookings/${enc(reference)}/ticket`, { auth: true });
}

// What cancelling would refund right now. Changes nothing.
// -> { reference, amountCents, percent, refundCents, paid }
export function getRefundPreview(reference) {
  return request('GET', `/api/bookings/${enc(reference)}/refund-preview`, { auth: true });
}

// ---- Waitlist (a logged-in user)

// Join the line for a sold-out tier. -> an entry with `position`, `tierName` and `event`
export function joinWaitlist(tierId) {
  return request('POST', '/api/waitlist', { body: { tierId }, auth: true });
}

// -> { entries: [...] }, only this user's, newest first
export function listMyWaitlist() {
  return request('GET', '/api/waitlist', { auth: true });
}

// Accepting an offer makes an unpaid booking for one seat. -> that booking
export function acceptOffer(entryId) {
  return request('POST', `/api/waitlist/${enc(entryId)}/accept`, { auth: true });
}

// ---- Staff

// Staff check a ticket in at the door. -> { reference, quantity, tierName, eventTitle, checkedInAt }
export function checkIn({ code, eventId }) {
  return request('POST', '/api/checkin', { body: { code, eventId }, auth: true });
}

// ---- Organizer

// -> { events: [...] } with their tiers, drafts included
export function listMyEvents() {
  return request('GET', '/api/organizer/events', { auth: true });
}

export function createEvent({ title, city, venue, startsAt }) {
  return request('POST', '/api/events', { body: { title, city, venue, startsAt }, auth: true });
}

export function addTier(eventId, { name, priceCents, capacity }) {
  return request('POST', `/api/events/${enc(eventId)}/tiers`, { body: { name, priceCents, capacity }, auth: true });
}

export function publishEvent(eventId) {
  return request('POST', `/api/events/${enc(eventId)}/publish`, { auth: true });
}

export function unpublishEvent(eventId) {
  return request('POST', `/api/events/${enc(eventId)}/unpublish`, { auth: true });
}

// The checkout form has no real card processing. The two demo cards from the screen
// become the two test tokens the server's mock payment provider understands.
// Any other number is not accepted.
export function tokenForCard(cardNumber) {
  const digits = String(cardNumber).replace(/\D/g, '');
  if (digits === '4242424242424242') return 'tok_success';
  if (digits === '4000000000000002') return 'tok_declined';
  return null;
}