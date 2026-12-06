// Each route only turns an HTTP request into a service call. No business rules.
import { requireRole } from './guards.js';

// Query values arrive as text. Convert the ones that clearly are numbers or
// true/false. Anything else is passed on, and the domain rules reject it.
const toNumber = (value) => (/^\d+$/.test(value ?? '') ? Number(value) : value);
const toBoolean = (value) => ({ true: true, false: false })[value] ?? value;

export function registerRoutes(
  router,
  { eventService, bookingService, waitlistService, authService, ticketService, checkinService, guards, rateLimiters },
) {
  const ok = (body) => ({ status: 200, body });
  const created = (body) => ({ status: 201, body });

  // Who is asking? Throws UNAUTHENTICATED without a good token.
  const asUser = (headers) => guards.requireUser(headers);
  // Organizer-only routes. The role comes from the database, not from the page.
  const asOrganizer = async (headers) => requireRole(await asUser(headers), 'organizer');
  // Staff-only routes (checking people in).
  const asStaff = async (headers) => requireRole(await asUser(headers), 'staff');

  router.add('POST', '/api/auth/signup', async ({ body }) => created(await authService.signup(body)));

  // Every login attempt counts, right or wrong, so guessing passwords is slowed down.
  router.add('POST', '/api/auth/login', async ({ body, ip }) => {
    rateLimiters.login.hit(ip);
    return ok(await authService.login(body));
  });

  router.add('GET', '/api/auth/me', async ({ headers }) => ok({ user: await asUser(headers) }));

  router.add('POST', '/api/events', async ({ headers, body }) =>
    created(await eventService.createEvent(await asOrganizer(headers), body)));

  router.add('POST', '/api/events/:id/tiers', async ({ headers, params, body }) =>
    created(await eventService.addTier(await asOrganizer(headers), params.id, body)));

  router.add('POST', '/api/events/:id/publish', async ({ headers, params }) =>
    ok(await eventService.publishEvent(await asOrganizer(headers), params.id)));

  router.add('POST', '/api/events/:id/unpublish', async ({ headers, params }) =>
    ok(await eventService.unpublishEvent(await asOrganizer(headers), params.id)));

  router.add('GET', '/api/organizer/events', async ({ headers }) =>
    ok({ events: await eventService.listOwnEvents(await asOrganizer(headers)) }));

  router.add('GET', '/api/events', async ({ query }) => {
    const { q, city, from, to } = query;
    const criteria = {
      q,
      city,
      from,
      to,
      maxPriceCents: toNumber(query.maxPriceCents),
      onlyAvailable: toBoolean(query.onlyAvailable),
    };
    return ok({ events: await eventService.searchPublished(criteria, query.sort) });
  });

  router.add('GET', '/api/events/:id', async ({ params }) =>
    ok(await eventService.getPublishedEvent(params.id)));

  router.add('POST', '/api/bookings', async ({ headers, body }) =>
    created(await bookingService.book(await asUser(headers), body)));

  router.add('GET', '/api/bookings', async ({ headers }) =>
    ok({ bookings: await bookingService.listMine(await asUser(headers)) }));

  router.add('GET', '/api/bookings/:reference', async ({ headers, params }) =>
    ok(await bookingService.getMine(await asUser(headers), params.reference)));

  router.add('POST', '/api/bookings/:reference/pay', async ({ headers, params, body }) =>
    ok(await bookingService.pay(await asUser(headers), params.reference, body)));

  router.add('POST', '/api/bookings/:reference/cancel', async ({ headers, params }) =>
    ok(await bookingService.cancel(await asUser(headers), params.reference)));

  // The code for the QR picture. Only for the owner of a paid booking.
  router.add('GET', '/api/bookings/:reference/ticket', async ({ headers, params }) =>
    ok(await ticketService.issue(await asUser(headers), params.reference)));

  // Staff scan a ticket at the door. Counted per address, so guessing is slowed down.
  router.add('POST', '/api/checkin', async ({ headers, body, ip }) => {
    const staff = await asStaff(headers);
    rateLimiters.checkin.hit(ip);
    return ok(await checkinService.checkIn(staff, body));
  });

  // What cancelling would give back. Nothing changes.
  router.add('GET', '/api/bookings/:reference/refund-preview', async ({ headers, params }) =>
    ok(await bookingService.refundPreview(await asUser(headers), params.reference)));

  router.add('POST', '/api/waitlist', async ({ headers, body }) =>
    created(await waitlistService.join(await asUser(headers), body)));

  router.add('GET', '/api/waitlist', async ({ headers }) =>
    ok({ entries: await waitlistService.listMine(await asUser(headers)) }));

  // Accepting an offer makes an unpaid booking, so the answer is that booking.
  router.add('POST', '/api/waitlist/:id/accept', async ({ headers, params }) =>
    created(await waitlistService.accept(await asUser(headers), params.id)));

  return router;
}