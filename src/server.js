// Run with: npm start
import { DATABASE_PATH, PORT } from './config.js';
import { openDatabase } from './db/connection.js';
import { createSqliteRepository } from './repositories/sqlite.js';
import { createTicketingApp } from './wiring.js';

const repository = createSqliteRepository(openDatabase(DATABASE_PATH));
const server = createTicketingApp({ repository });

server.listen(PORT, () => {
  console.log(`Server running at http://localhost:${server.address().port}`);
  console.log(`Database: ${DATABASE_PATH}`);
});