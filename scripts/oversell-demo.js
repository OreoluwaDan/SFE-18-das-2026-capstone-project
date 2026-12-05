// Run with: npm run oversell
// 50 people try to book the only seat at the same moment.
// It uses a temporary in-memory SQLite database, so your saved data is safe.
import { openDatabase } from '../src/db/connection.js';
import { createMockPaymentGateway } from '../src/lib/mockPaymentGateway.js';
import { createSqliteRepository } from '../src/repositories/sqlite.js';
import { createBookingService } from '../src/services/bookingService.js';
import { createEventService } from '../src/services/eventService.js';

const PEOPLE = 50;

const db = openDatabase(':memory:');
const repository = createSqliteRepository(db);
const eventService = createEventService({ repository });
const bookingService = createBookingService({
  repository,
  paymentGateway: createMockPaymentGateway(),
});

// The database needs real user rows. These have no password: nobody can log in as them.
const addUser = async (name, role) => {
  await repository.insertUser({ id: name, email: `${name}@example.invalid`, role, passwordHash: 'no-password' });
  return { id: name, role };
};
const organizer = await addUser('demo-organizer', 'organizer');
const attendees = [];
for (let index = 1; index <= PEOPLE; index += 1) attendees.push(await addUser(`attendee-${index}`, 'attendee'));

const event = await eventService.createEvent(organizer, {
  title: 'Last Ticket Show',
  city: 'Lagos',
  startsAt: '2026-12-19T17:00:00Z',
});
const tier = await eventService.addTier(organizer, event.id, {
  name: 'General',
  priceCents: 500000,
  capacity: 1,
});
await eventService.publishEvent(organizer, event.id);

// All 50 requests start before any has finished. Each one catches its own
// refusal, so Promise.all waits for all of them.
const results = await Promise.all(
  attendees.map((attendee) =>
    bookingService.book(attendee, { tierId: tier.id, quantity: 1 }).then(
      () => 'booked',
      (error) => error.code ?? error.message,
    ),
  ),
);

const refused = results.filter((result) => result !== 'booked');
const stored = db
  .prepare('SELECT COALESCE(SUM(quantity), 0) AS tickets FROM bookings WHERE tierId = ?')
  .get(tier.id);
const { sold, capacity } = await repository.findTier(tier.id);

console.log(`Seats available:              ${capacity}`);
console.log(`Booking requests:             ${PEOPLE}`);
console.log(`Successful bookings:          ${results.length - refused.length}`);
console.log(`Refused:                      ${refused.length}`);
console.log(`Tickets in saved bookings:    ${stored.tickets}`);
console.log(`Seats recorded as sold:       ${sold}`);
if (refused.length > 0) console.log(`Refusal reasons: ${[...new Set(refused)].join(', ')}`);
console.log(stored.tickets > capacity ? 'OVERSOLD!' : 'Not oversold.');

db.close();