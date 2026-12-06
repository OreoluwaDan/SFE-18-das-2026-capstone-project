// Run with: npm start
import { AUTH_SECRET, DATABASE_PATH, PORT, TICKET_SECRET } from './config.js';
import { openDatabase } from './db/connection.js';
import { MAINTENANCE_INTERVAL_MS } from './domain/timing.js';
import { createSqliteRepository } from './repositories/sqlite.js';
import { createTicketingApp } from './wiring.js';

const repository = createSqliteRepository(openDatabase(DATABASE_PATH));
const server = createTicketingApp({ repository, authSecret: AUTH_SECRET, ticketSecret: TICKET_SECRET });

if (!AUTH_SECRET) {
  console.warn('AUTH_SECRET is not set. A random secret was made for this run, so everyone is logged out when the server restarts.');
}

if (!TICKET_SECRET) {
  console.warn('TICKET_SECRET is not set. A random secret was made for this run, so ticket codes shown before a restart stop working.');
}

// Every 30 seconds: cancel unpaid bookings whose time is up and expire old waitlist offers.
// unref() lets the server stop even if this timer is still waiting.
setInterval(() => {
  server.runMaintenance().catch((error) => console.error('Maintenance job failed:', error.message));
}, MAINTENANCE_INTERVAL_MS).unref();

server.listen(PORT, () => {
  console.log(`Server running at http://localhost:${server.address().port}`);
  console.log(`Database: ${DATABASE_PATH}`);
});