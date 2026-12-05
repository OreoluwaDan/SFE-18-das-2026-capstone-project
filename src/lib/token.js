// Signed tokens (HS256) made with node:crypto. A token is three parts joined by
// dots: header.payload.signature. The payload can be READ by anyone, so never put
// a secret in it. The signature proves that nobody changed it.
import { createHmac, timingSafeEqual } from 'node:crypto';
import { DomainError } from '../domain/errors.js';

const BASE64URL = /^[A-Za-z0-9_-]+$/;
const MIN_SECRET_LENGTH = 16;

const encode = (value) => Buffer.from(JSON.stringify(value)).toString('base64url');
const sign = (text, secret) => createHmac('sha256', secret).update(text).digest();
const unauthenticated = (message = 'Log in to continue') => new DomainError('UNAUTHENTICATED', message);

function requireSecret(secret) {
  if (typeof secret !== 'string' || secret.length < MIN_SECRET_LENGTH) {
    throw new RangeError(`The token secret must be text of at least ${MIN_SECRET_LENGTH} characters`);
  }
}

// `now` is in milliseconds. Tests pass it, so they never have to wait.
export function signToken(payload, { secret, expiresInSeconds, now = Date.now() }) {
  requireSecret(secret);
  if (!Number.isSafeInteger(expiresInSeconds)) throw new RangeError('expiresInSeconds is required');
  const issuedAt = Math.floor(now / 1000);
  const header = encode({ alg: 'HS256', typ: 'JWT' });
  const body = encode({ ...payload, iat: issuedAt, exp: issuedAt + expiresInSeconds });
  const signature = sign(`${header}.${body}`, secret).toString('base64url');
  return `${header}.${body}.${signature}`;
}

function readJson(part) {
  try {
    const value = JSON.parse(Buffer.from(part, 'base64url').toString('utf8'));
    return value !== null && typeof value === 'object' && !Array.isArray(value) ? value : null;
  } catch {
    return null;
  }
}

// Returns the payload, or throws UNAUTHENTICATED.
export function verifyToken(token, { secret, now = Date.now() }) {
  requireSecret(secret);
  if (typeof token !== 'string') throw unauthenticated();
  const parts = token.split('.');
  if (parts.length !== 3 || !parts.every((part) => BASE64URL.test(part))) throw unauthenticated();

  // Only HS256 is accepted. A header that says "none", or any other algorithm,
  // is refused BEFORE the signature is looked at.
  const header = readJson(parts[0]);
  if (header === null || header.alg !== 'HS256') throw unauthenticated();

  const expected = sign(`${parts[0]}.${parts[1]}`, secret);
  const given = Buffer.from(parts[2], 'base64url');
  if (given.length !== expected.length || !timingSafeEqual(given, expected)) throw unauthenticated();

  const payload = readJson(parts[1]);
  if (payload === null || !Number.isSafeInteger(payload.exp)) throw unauthenticated();
  if (Math.floor(now / 1000) >= payload.exp) throw unauthenticated('Your session has expired. Log in again.');
  return payload;
}