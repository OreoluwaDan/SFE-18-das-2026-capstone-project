// The code on a ticket. It is "payload.signature", both parts in base64url.
// The payload is only the booking reference and the time the code was made. It never
// holds a name or an email, because anyone who sees the QR code can read the payload.
// The signature is HMAC-SHA256 with TICKET_SECRET, which is NOT the login secret, so a
// login token can never pass as a ticket and a ticket can never pass as a login.
// It proves nobody edited or invented the code. It does not prove the ticket is still
// good: the server checks the booking's status when the code is scanned.
import { createHmac, timingSafeEqual } from 'node:crypto';
import { DomainError } from '../domain/errors.js';

const MIN_SECRET_LENGTH = 32;
const BASE64URL = /^[A-Za-z0-9_-]+$/;
const REFERENCE = /^[A-Z0-9]{4,32}$/;

const invalid = () => new DomainError('INVALID_TICKET', 'This is not a valid ticket code');
const sign = (text, secret) => createHmac('sha256', secret).update(text).digest();

function requireSecret(secret) {
  if (typeof secret !== 'string' || secret.length < MIN_SECRET_LENGTH) {
    throw new RangeError(`The ticket secret must be text of at least ${MIN_SECRET_LENGTH} characters`);
  }
}

// `now` is in milliseconds. Tests pass it.
export function signTicket({ reference }, { secret, now = Date.now() }) {
  requireSecret(secret);
  if (typeof reference !== 'string' || !REFERENCE.test(reference)) {
    throw new RangeError('A ticket needs a booking reference');
  }
  const payload = Buffer.from(JSON.stringify({ r: reference, t: Math.floor(now / 1000) })).toString('base64url');
  return `${payload}.${sign(payload, secret).toString('base64url')}`;
}

// Returns { reference, issuedAt } (issuedAt in seconds), or throws INVALID_TICKET.
// The reason is never given: a forger learns nothing from the error.
export function verifyTicket(code, { secret }) {
  requireSecret(secret);
  if (typeof code !== 'string' || code.length > 300) throw invalid();
  const parts = code.trim().split('.');
  if (parts.length !== 2 || !parts.every((part) => BASE64URL.test(part))) throw invalid();

  const expected = sign(parts[0], secret);
  const given = Buffer.from(parts[1], 'base64url');
  // Compared in constant time, so the time taken does not hint at how much matched.
  if (given.length !== expected.length || !timingSafeEqual(given, expected)) throw invalid();

  let payload;
  try {
    payload = JSON.parse(Buffer.from(parts[0], 'base64url').toString('utf8'));
  } catch {
    throw invalid();
  }
  if (
    payload === null ||
    typeof payload !== 'object' ||
    typeof payload.r !== 'string' ||
    !REFERENCE.test(payload.r) ||
    !Number.isSafeInteger(payload.t)
  ) {
    throw invalid();
  }
  return { reference: payload.r, issuedAt: payload.t };
}