// Settings that come from environment variables.
import { fileURLToPath } from 'node:url';

export function parsePort(value) {
  if (value === undefined || value === '') return 3000;
  const port = Number(value);
  if (!/^\d+$/.test(value) || port > 65535) {
    throw new RangeError('PORT must be a whole number from 0 to 65535');
  }
  return port;
}

export const PORT = parsePort(process.env.PORT);

// By default the database is data/ticketing.db inside the project folder.
export const DATABASE_PATH =
  process.env.DATABASE_PATH || fileURLToPath(new URL('../data/ticketing.db', import.meta.url));