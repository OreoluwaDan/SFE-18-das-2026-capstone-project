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
  return db;
}