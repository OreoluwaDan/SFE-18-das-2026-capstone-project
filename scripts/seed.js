// Run with: npm run seed
// Adds a few published events, only if the database has no events yet.
import { DATABASE_PATH } from '../src/config.js';
import { openDatabase } from '../src/db/connection.js';
import { createSqliteRepository } from '../src/repositories/sqlite.js';
import { createEventService } from '../src/services/eventService.js';

const samples = [
  {
    event: { title: 'Lagos Tech Meetup', city: 'Lagos', venue: 'Yaba Hub', startsAt: '2026-12-19T17:00:00Z' },
    tiers: [
      { name: 'General', priceCents: 500000, capacity: 100 },
      { name: 'VIP', priceCents: 1500000, capacity: 20 },
    ],
  },
  {
    event: { title: 'Abuja Jazz Night', city: 'Abuja', venue: 'City Hall', startsAt: '2027-01-16T19:00:00Z' },
    tiers: [{ name: 'General', priceCents: 750000, capacity: 80 }],
  },
  {
    event: { title: 'Ibadan Food Fair', city: 'Ibadan', venue: 'Cultural Centre', startsAt: '2027-02-13T10:00:00Z' },
    tiers: [{ name: 'Entry', priceCents: 200000, capacity: 200 }],
  },
];

const db = openDatabase(DATABASE_PATH);
const repository = createSqliteRepository(db);
const events = createEventService({ repository });

if ((await repository.listEvents()).length > 0) {
  console.log('The database already has events. Nothing added.');
} else {
  for (const { event, tiers } of samples) {
    const { id } = await events.createEvent('seed-organizer', event);
    for (const tier of tiers) await events.addTier('seed-organizer', id, tier);
    await events.publishEvent('seed-organizer', id);
  }
  console.log(`Added ${samples.length} published events.`);
}

db.close();