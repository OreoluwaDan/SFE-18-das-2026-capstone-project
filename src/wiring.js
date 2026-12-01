// The one place where the layers are connected. The server and tests use it.
import { createApp } from './http/app.js';
import { Router } from './http/router.js';
import { registerRoutes } from './http/routes.js';
import { createMockPaymentGateway } from './lib/mockPaymentGateway.js';
import { createMemoryRepository } from './repositories/memory.js';
import { createBookingService } from './services/bookingService.js';
import { createEventService } from './services/eventService.js';

export function createTicketingApp({
  repository = createMemoryRepository(),
  paymentGateway = createMockPaymentGateway(),
} = {}) {
  const eventService = createEventService({ repository });
  const bookingService = createBookingService({ repository, paymentGateway });
  const router = registerRoutes(new Router(), { eventService, bookingService });
  return createApp({ router });
}