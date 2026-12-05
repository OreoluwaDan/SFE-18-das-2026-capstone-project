// Input rules shared by the in-memory store (inventory.js) and the API services.
// Pure functions: they return a clean value or throw a DomainError.
import { parseDateTime } from './dates.js';
import { DomainError } from './errors.js';

const MAX_TICKETS_PER_BOOKING = 10;
// The largest price for which price * 10 is still an exact whole number.
const MAX_PRICE_CENTS = Math.floor(Number.MAX_SAFE_INTEGER / MAX_TICKETS_PER_BOOKING);

export function invalid(message) {
  return new DomainError('VALIDATION', message);
}

export function requireObject(value) {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) {
    throw invalid('Details must be an object');
  }
  return value;
}

export function requireText(value, field) {
  if (typeof value !== 'string' || value.trim() === '') {
    throw invalid(`${field} is required`);
  }
  return value.trim();
}

function requireWholeNumber(value, field, min, max = Number.MAX_SAFE_INTEGER) {
  if (!Number.isSafeInteger(value) || value < min || value > max) {
    throw invalid(`${field} must be a whole number from ${min} to ${max}`);
  }
  return value;
}

function requireDate(value, field) {
  if (parseDateTime(value) === null) {
    throw invalid(`${field} must be a real date and time such as 2026-12-05T17:00:00Z`);
  }
  return value;
}

export function requireQuantity(quantity) {
  return requireWholeNumber(quantity, 'quantity', 1, MAX_TICKETS_PER_BOOKING);
}

export function validateEventDetails(details) {
  const { title, city, venue = '', startsAt } = requireObject(details);
  if (typeof venue !== 'string') throw invalid('venue must be text');
  return {
    title: requireText(title, 'title'),
    city: requireText(city, 'city'),
    venue: venue.trim(),
    startsAt: requireDate(startsAt, 'startsAt'),
  };
}

export function validateTierDetails(details) {
  const { name, priceCents, capacity } = requireObject(details);
  return {
    name: requireText(name, 'name'),
    priceCents: requireWholeNumber(priceCents, 'priceCents', 0, MAX_PRICE_CENTS),
    capacity: requireWholeNumber(capacity, 'capacity', 1),
  };
}

export function assertCanPublish(tiers) {
  if (tiers.length === 0) {
    throw new DomainError('INVALID_STATE', 'Add a ticket tier before publishing');
  }
}

export function assertSeatsAvailable(tier, quantity) {
  const seatsLeft = tier.capacity - tier.sold;
  if (quantity > seatsLeft) {
    throw new DomainError('SOLD_OUT', `Only ${seatsLeft} ticket(s) left in ${tier.name}`);
  }
}


// ---- Accounts

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const MAX_EMAIL_LENGTH = 254;
export const MIN_PASSWORD_LENGTH = 8;
// A very long password only makes hashing slow, so there is an upper limit.
const MAX_PASSWORD_LENGTH = 128;
// The lecturer's Build 7 prompt allows all three roles at signup. "admin" is not a role.
// Staff can sign up, but they cannot do anything yet: every organizer route needs the
// organizer role, and the check-in routes come in Build 9.
export const SIGNUP_ROLES = ['attendee', 'organizer', 'staff'];

// The same address in any capital letters is the same account.
export function normalizeEmail(value) {
  if (typeof value !== 'string') throw invalid('email is required');
  const email = value.trim().toLowerCase();
  if (email.length > MAX_EMAIL_LENGTH || !EMAIL_PATTERN.test(email)) {
    throw invalid('email must be a valid address such as ada@example.com');
  }
  return email;
}

export function validateSignup(input) {
  const { email, password, role = 'attendee' } = requireObject(input);
  if (typeof password !== 'string') throw invalid('password is required');
  if (password.length < MIN_PASSWORD_LENGTH || password.length > MAX_PASSWORD_LENGTH) {
    throw invalid(`password must be ${MIN_PASSWORD_LENGTH} to ${MAX_PASSWORD_LENGTH} characters`);
  }
  if (!SIGNUP_ROLES.includes(role)) throw invalid('role must be attendee, organizer or staff');
  return { email: normalizeEmail(email), password, role };
}