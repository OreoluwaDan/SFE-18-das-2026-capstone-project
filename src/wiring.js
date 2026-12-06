// The one place where the layers are connected. The server and tests use it.
import { randomBytes } from 'node:crypto';
import { createApp } from './http/app.js';
import { createGuards } from './http/guards.js';
import { Router } from './http/router.js';
import { registerRoutes } from './http/routes.js';
import { runMaintenance } from './jobs/maintenance.js';
import { systemClock } from './lib/clock.js';
import { createMockPaymentGateway } from './lib/mockPaymentGateway.js';
import { createRateLimiter } from './lib/rateLimit.js';
import { signToken, verifyToken } from './lib/token.js';
import { createMemoryRepository } from './repositories/memory.js';
import { createAuthService } from './services/authService.js';
import { createBookingService } from './services/bookingService.js';
import { createCheckinService } from './services/checkinService.js';
import { createEventService } from './services/eventService.js';
import { createSeatService } from './services/seatService.js';
import { createTicketService } from './services/ticketService.js';
import { createWaitlistService } from './services/waitlistService.js';

// A login lasts two hours.
export const TOKEN_LIFETIME_SECONDS = 2 * 60 * 60;

// How many tries one address gets in each window. Tests pass their own numbers.
export const DEFAULT_RATE_LIMITS = {
  login: { limit: 10, windowMs: 15 * 60 * 1000 },
  checkin: { limit: 120, windowMs: 60 * 1000 },
};

// authSecret signs login tokens and ticketSecret signs ticket codes. They must be
// different. Without them, random secrets are made for this run.
// `now` is the clock; tests replace it to check expiry without waiting.
export function createTicketingApp({
  repository = createMemoryRepository(),
  paymentGateway = createMockPaymentGateway(),
  authSecret = randomBytes(32).toString('hex'),
  ticketSecret = randomBytes(32).toString('hex'),
  rateLimits = DEFAULT_RATE_LIMITS,
  now = systemClock,
  bookingHoldMs,
  offerHoldMs,
} = {}) {
  if (ticketSecret === authSecret) {
    throw new RangeError('TICKET_SECRET must be different from AUTH_SECRET');
  }
  const issueToken = (user) =>
    signToken(
      { sub: user.id, role: user.role },
      { secret: authSecret, expiresInSeconds: TOKEN_LIFETIME_SECONDS, now: now() },
    );
  const verify = (token) => verifyToken(token, { secret: authSecret, now: now() });

  const authService = createAuthService({ repository, issueToken });
  const guards = createGuards({ repository, verify });
  const eventService = createEventService({ repository });
  const seatService = createSeatService({ repository, now, offerHoldMs });
  const bookingService = createBookingService({ repository, paymentGateway, seatService, now, bookingHoldMs });
  const waitlistService = createWaitlistService({ repository, seatService, bookingService, now });
  const ticketService = createTicketService({ repository, ticketSecret, now });
  const checkinService = createCheckinService({ repository, ticketSecret, now });
  const rateLimiters = {
    login: createRateLimiter({ ...rateLimits.login, now }),
    checkin: createRateLimiter({ ...rateLimits.checkin, now }),
  };
  const router = registerRoutes(new Router(), {
    eventService, bookingService, waitlistService, authService, ticketService, checkinService, guards, rateLimiters,
  });
  const server = createApp({ router });
  // The server runs this on a timer. Tests call it directly.
  server.runMaintenance = () => runMaintenance({ repository, bookingService, waitlistService, now, bookingHoldMs });
  return server;
}