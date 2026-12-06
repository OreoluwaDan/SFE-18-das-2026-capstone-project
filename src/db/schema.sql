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
  chargeId    TEXT,
  -- When the booking was made, as a UTC date string. The expiry job needs it.
  -- NULL only for old rows made before Build 8, which never expire.
  createdAt   TEXT,
  -- Money given back when a paid booking was cancelled. NULL if none.
  refundCents INTEGER CHECK (refundCents IS NULL OR refundCents >= 0),
  -- Set when the expiry job cancelled an unpaid booking.
  expiredAt   TEXT,
  -- Set when staff scanned the ticket at the door, and which staff account did it.
  checkedInAt TEXT,
  checkedInBy TEXT REFERENCES users (id)
) STRICT;

-- One row each time someone joins the line for a sold-out tier, one seat per row.
-- Order in the line is the order of rowid. A seat offered to someone is already
-- counted in ticket_tiers.sold, so nobody else can book it while the offer lasts.
CREATE TABLE IF NOT EXISTS waitlist_entries (
  id               TEXT PRIMARY KEY NOT NULL,
  tierId           TEXT NOT NULL REFERENCES ticket_tiers (id),
  userId           TEXT NOT NULL REFERENCES users (id),
  status           TEXT NOT NULL
    CHECK (status IN ('waiting', 'offered', 'accepted', 'expired')),
  joinedAt         TEXT NOT NULL,
  offeredAt        TEXT,
  offerExpiresAt   TEXT,
  bookingReference TEXT
) STRICT;