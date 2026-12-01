// Run with: npm start
import { PORT } from './config.js';
import { createTicketingApp } from './wiring.js';

const server = createTicketingApp();

server.listen(PORT, () => {
  console.log(`Server running at http://localhost:${server.address().port}`);
});