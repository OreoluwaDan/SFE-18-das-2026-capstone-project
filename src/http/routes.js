// Each route only turns an HTTP request into a service call. No business rules.

// Query values arrive as text. Convert the ones that clearly are numbers or
// true/false. Anything else is passed on, and the domain rules reject it.
const toNumber = (value) => (/^\d+$/.test(value ?? '') ? Number(value) : value);
const toBoolean = (value) => ({ true: true, false: false })[value] ?? value;

export function registerRoutes(router, { eventService, bookingService }) {
  const user = (headers) => headers['x-user-id'];
  const ok = (body) => ({ status: 200, body });
  const created = (body) => ({ status: 201, body });

  router.add('POST', '/api/events', async ({ headers, body }) =>
    created(await eventService.createEvent(user(headers), body)));

  router.add('POST', '/api/events/:id/tiers', async ({ headers, params, body }) =>
    created(await eventService.addTier(user(headers), params.id, body)));

  router.add('POST', '/api/events/:id/publish', async ({ headers, params }) =>
    ok(await eventService.publishEvent(user(headers), params.id)));

  router.add('POST', '/api/events/:id/unpublish', async ({ headers, params }) =>
    ok(await eventService.unpublishEvent(user(headers), params.id)));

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
    created(await bookingService.book(user(headers), body)));

  router.add('POST', '/api/bookings/:reference/pay', async ({ headers, params, body }) =>
    ok(await bookingService.pay(user(headers), params.reference, body)));

  router.add('POST', '/api/bookings/:reference/cancel', async ({ headers, params }) =>
    ok(await bookingService.cancel(user(headers), params.reference)));

  return router;
}