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

// The secret that signs login tokens. It must come from the environment and is
// never written in the code. Not set is allowed: the server then makes a random
// one for each run. A set one must be long enough to be hard to guess.
export function parseAuthSecret(value) {
  if (value === undefined || value === '') return undefined;
  if (value.length < 32) throw new RangeError('AUTH_SECRET must be at least 32 characters');
  return value;
}

export const AUTH_SECRET = parseAuthSecret(process.env.AUTH_SECRET);

// By default the database is data/ticketing.db inside the project folder.
export const DATABASE_PATH =
  process.env.DATABASE_PATH || fileURLToPath(new URL('../data/ticketing.db', import.meta.url));