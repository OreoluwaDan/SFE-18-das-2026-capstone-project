// Opens the SQLite database and creates any missing tables.
import { mkdirSync, readFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { DatabaseSync } from 'node:sqlite';

const schema = readFileSync(new URL('./schema.sql', import.meta.url), 'utf8');

// path is a file, or ':memory:' for a database that disappears when closed.
export function openDatabase(path) {
  if (path !== ':memory:') mkdirSync(dirname(path), { recursive: true });
  const db = new DatabaseSync(path);
  db.exec('PRAGMA foreign_keys = ON');
  // CREATE TABLE IF NOT EXISTS keeps existing data. It does NOT change an
  // existing table if the schema file changes later.
  db.exec(schema);
  // So the old users table (before Build 7) gets the new column too.
  const columns = db.prepare('PRAGMA table_info(users)').all();
  if (!columns.some((column) => column.name === 'passwordHash')) {
    db.exec('ALTER TABLE users ADD COLUMN passwordHash TEXT');
  }
  // Bookings made before Build 8 get the three Build 8 columns. They stay empty for old rows.
  const bookingColumns = db.prepare('PRAGMA table_info(bookings)').all().map((column) => column.name);
  if (!bookingColumns.includes('createdAt')) db.exec('ALTER TABLE bookings ADD COLUMN createdAt TEXT');
  if (!bookingColumns.includes('refundCents')) db.exec('ALTER TABLE bookings ADD COLUMN refundCents INTEGER');
  if (!bookingColumns.includes('expiredAt')) db.exec('ALTER TABLE bookings ADD COLUMN expiredAt TEXT');
  // Bookings from before Build 9 get the check-in columns.
  if (!bookingColumns.includes('checkedInAt')) db.exec('ALTER TABLE bookings ADD COLUMN checkedInAt TEXT');
  if (!bookingColumns.includes('checkedInBy')) db.exec('ALTER TABLE bookings ADD COLUMN checkedInBy TEXT');
  return db;
}