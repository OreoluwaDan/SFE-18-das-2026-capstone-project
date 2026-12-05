-- The database rules. Money is whole cents, so money columns are INTEGER.
-- STRICT makes SQLite refuse a value of the wrong type.

CREATE TABLE IF NOT EXISTS users (
  id           TEXT PRIMARY KEY NOT NULL,
  name         TEXT,
  -- Saved in lower case. NULL only for old rows made before signup existed.
  email        TEXT UNIQUE,
  role         TEXT CHECK (role IN ('organizer', 'attendee', 'staff')),
  -- The scrypt hash. The password itself is never stored.
  passwordHash TEXT
) STRICT;

CREATE TABLE IF NOT EXISTS events (
  id          TEXT PRIMARY KEY NOT NULL,
  organizerId TEXT NOT NULL REFERENCES users (id),
  title       TEXT NOT NULL CHECK (length(trim(title)) > 0),
  city        TEXT NOT NULL CHECK (length(trim(city)) > 0),
  venue       TEXT NOT NULL DEFAULT '',
  startsAt    TEXT NOT NULL,
  status      TEXT NOT NULL CHECK (status IN ('draft', 'published'))
) STRICT;

CREATE TABLE IF NOT EXISTS ticket_tiers (
  id         TEXT PRIMARY KEY NOT NULL,
  eventId    TEXT NOT NULL REFERENCES events (id),
  name       TEXT NOT NULL CHECK (length(trim(name)) > 0),
  priceCents INTEGER NOT NULL CHECK (priceCents >= 0),
  capacity   INTEGER NOT NULL CHECK (capacity >= 1),
  sold       INTEGER NOT NULL DEFAULT 0,
  CHECK (sold >= 0 AND sold <= capacity)
) STRICT;

CREATE TABLE IF NOT EXISTS bookings (
  id          TEXT PRIMARY KEY NOT NULL,
  reference   TEXT NOT NULL UNIQUE,
  userId      TEXT NOT NULL REFERENCES users (id),
  tierId      TEXT NOT NULL REFERENCES ticket_tiers (id),
  quantity    INTEGER NOT NULL CHECK (quantity BETWEEN 1 AND 10),
  amountCents INTEGER NOT NULL CHECK (amountCents >= 0),
  status      TEXT NOT NULL
    CHECK (status IN ('pending', 'paid', 'cancelled', 'refunded', 'checked_in')),
  chargeId    TEXT
) STRICT;