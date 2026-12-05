// Run with: npm start
import { AUTH_SECRET, DATABASE_PATH, PORT } from './config.js';
import { openDatabase } from './db/connection.js';
import { createSqliteRepository } from './repositories/sqlite.js';
import { createTicketingApp } from './wiring.js';

const repository = createSqliteRepository(openDatabase(DATABASE_PATH));
const server = createTicketingApp({ repository, authSecret: AUTH_SECRET });

if (!AUTH_SECRET) {
  console.warn('AUTH_SECRET is not set. A random secret was made for this run, so everyone is logged out when the server restarts.');
}

server.listen(PORT, () => {
  console.log(`Server running at http://localhost:${server.address().port}`);
  console.log(`Database: ${DATABASE_PATH}`);
});