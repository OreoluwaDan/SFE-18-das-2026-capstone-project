// The one place where the layers are connected. The server and tests use it.
import { randomBytes } from 'node:crypto';
import { createApp } from './http/app.js';
import { createGuards } from './http/guards.js';
import { Router } from './http/router.js';
import { registerRoutes } from './http/routes.js';
import { createMockPaymentGateway } from './lib/mockPaymentGateway.js';
import { signToken, verifyToken } from './lib/token.js';
import { createMemoryRepository } from './repositories/memory.js';
import { createAuthService } from './services/authService.js';
import { createBookingService } from './services/bookingService.js';
import { createEventService } from './services/eventService.js';

// A login lasts two hours.
export const TOKEN_LIFETIME_SECONDS = 2 * 60 * 60;

// authSecret signs the tokens. Without one, a random secret is made for this run.
// `now` is the clock; tests replace it to check expiry without waiting.
export function createTicketingApp({
  repository = createMemoryRepository(),
  paymentGateway = createMockPaymentGateway(),
  authSecret = randomBytes(32).toString('hex'),
  now = () => Date.now(),
} = {}) {
  const issueToken = (user) =>
    signToken(
      { sub: user.id, role: user.role },
      { secret: authSecret, expiresInSeconds: TOKEN_LIFETIME_SECONDS, now: now() },
    );
  const verify = (token) => verifyToken(token, { secret: authSecret, now: now() });

  const authService = createAuthService({ repository, issueToken });
  const guards = createGuards({ repository, verify });
  const eventService = createEventService({ repository });
  const bookingService = createBookingService({ repository, paymentGateway });
  const router = registerRoutes(new Router(), { eventService, bookingService, authService, guards });
  return createApp({ router });
}