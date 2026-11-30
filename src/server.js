// Run with: npm start
import { PORT } from './config.js';
import { createApp } from './http/app.js';

const server = createApp();

server.listen(PORT, () => {
  console.log(`Server running at http://localhost:${server.address().port}`);
});