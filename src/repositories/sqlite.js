// The same methods as memory.js, stored in SQLite. No business rules here.
// Every value is passed through a ? placeholder, never joined into the SQL.
// node:sqlite is synchronous. The methods are async to match memory.js.

// Rows are copied into normal objects. A missing row stays undefined.
const toRecord = (row) => (row === undefined ? undefined : { ...row });

// These columns are NULL until they have a value. memory.js leaves such fields
// out, so the same is done here and both repositories return the same shapes.
const OPTIONAL_BOOKING_COLUMNS = ['chargeId', 'createdAt', 'refundCents', 'expiredAt', 'checkedInAt', 'checkedInBy'];
function toBooking(row) {
  if (row === undefined) return undefined;
  const booking = { ...row };
  for (const column of OPTIONAL_BOOKING_COLUMNS) {
    if (booking[column] === null) delete booking[column];
  }
  return booking;
}

// The same for the optional waitlist columns.
const OPTIONAL_WAITLIST_COLUMNS = ['offeredAt', 'offerExpiresAt', 'bookingReference'];
function toEntry(row) {
  if (row === undefined) return undefined;
  const entry = { ...row };
  for (const column of OPTIONAL_WAITLIST_COLUMNS) {
    if (entry[column] === null) delete entry[column];
  }
  return entry;
}

export function createSqliteRepository(db) {
  const get = (sql, ...values) => db.prepare(sql).get(...values);
  const all = (sql, ...values) => db.prepare(sql).all(...values).map(toRecord);
  const run = (sql, ...values) => db.prepare(sql).run(...values);

  const USER_COLUMNS = 'id, email, role, passwordHash';
  const findUser = (sql, value) => toRecord(get(sql, value));

  const findEvent = (id) => toRecord(get('SELECT * FROM events WHERE id = ?', id));
  const findTier = (id) => toRecord(get('SELECT * FROM ticket_tiers WHERE id = ?', id));
  const findBooking = (reference) =>
    toBooking(get('SELECT * FROM bookings WHERE reference = ?', reference));
  const findEntry = (id) => toEntry(get('SELECT * FROM waitlist_entries WHERE id = ?', id));

  return {
    async insertUser(user) {
      run(
        'INSERT INTO users (id, email, role, passwordHash) VALUES (?, ?, ?, ?)',
        user.id, user.email, user.role, user.passwordHash,
      );
      return findUser(`SELECT ${USER_COLUMNS} FROM users WHERE id = ?`, user.id);
    },
    async findUserById(id) {
      return findUser(`SELECT ${USER_COLUMNS} FROM users WHERE id = ?`, id);
    },
    async findUserByEmail(email) {
      return findUser(`SELECT ${USER_COLUMNS} FROM users WHERE email = ?`, email);
    },

    async insertEvent(event) {
      run(
        `INSERT INTO events (id, organizerId, title, city, venue, startsAt, status)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
        event.id, event.organizerId, event.title, event.city, event.venue,
        event.startsAt, event.status,
      );
      return findEvent(event.id);
    },
    async findEvent(id) {
      return findEvent(id);
    },
    async updateEvent(event) {
      run(
        `UPDATE events SET title = ?, city = ?, venue = ?, startsAt = ?, status = ?
         WHERE id = ?`,
        event.title, event.city, event.venue, event.startsAt, event.status, event.id,
      );
      return findEvent(event.id);
    },
    async listEvents() {
      return all('SELECT * FROM events ORDER BY rowid');
    },

    async insertTier(tier) {
      run(
        `INSERT INTO ticket_tiers (id, eventId, name, priceCents, capacity, sold)
         VALUES (?, ?, ?, ?, ?, ?)`,
        tier.id, tier.eventId, tier.name, tier.priceCents, tier.capacity, tier.sold,
      );
      return findTier(tier.id);
    },
    async findTier(id) {
      return findTier(id);
    },
    // Saves whatever "sold" the caller worked out earlier.
    async updateTier(tier) {
      run(
        `UPDATE ticket_tiers SET name = ?, priceCents = ?, capacity = ?, sold = ?
         WHERE id = ?`,
        tier.name, tier.priceCents, tier.capacity, tier.sold, tier.id,
      );
      return findTier(tier.id);
    },
    // Takes the seats in ONE statement, so the check and the change cannot be
    // split by another request. Returns true if we got them, false if not enough
    // seats were left. This is the Build 5 overselling fix.
    async reserveSeats(tierId, quantity) {
      const result = run(
        'UPDATE ticket_tiers SET sold = sold + ? WHERE id = ? AND sold + ? <= capacity',
        quantity, tierId, quantity,
      );
      return result.changes === 1;
    },
    // Gives seats back in one statement. Returns false if that would take sold
    // below 0, so the same seats cannot be given back twice.
    async releaseSeats(tierId, quantity) {
      const result = run(
        'UPDATE ticket_tiers SET sold = sold - ? WHERE id = ? AND sold - ? >= 0',
        quantity, tierId, quantity,
      );
      return result.changes === 1;
    },
    async listTiersForEvent(eventId) {
      return all('SELECT * FROM ticket_tiers WHERE eventId = ? ORDER BY rowid', eventId);
    },

    async insertBooking(booking) {
      run(
        `INSERT INTO bookings
           (id, reference, userId, tierId, quantity, amountCents, status, chargeId, createdAt)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        booking.id, booking.reference, booking.userId, booking.tierId, booking.quantity,
        booking.amountCents, booking.status, booking.chargeId ?? null, booking.createdAt ?? null,
      );
      return findBooking(booking.reference);
    },
    async findBookingByReference(reference) {
      return findBooking(reference);
    },
    // Newest first.
    async listBookingsForUser(userId) {
      return db
        .prepare('SELECT * FROM bookings WHERE userId = ? ORDER BY rowid DESC')
        .all(userId)
        .map(toBooking);
    },
    // Only the status and the charge id can change.
    async updateBooking(booking) {
      run(
        'UPDATE bookings SET status = ?, chargeId = ? WHERE reference = ?',
        booking.status, booking.chargeId ?? null, booking.reference,
      );
      return findBooking(booking.reference);
    },
    // Compare and set in ONE statement: the row changes only if its status is still
    // `from`. Of two requests that arrive together, exactly one gets a change.
    // Returns the new booking, or undefined if someone changed it first.
    async transitionBooking(reference, from, to, changes = {}) {
      const result = run(
        `UPDATE bookings
         SET status = ?, chargeId = COALESCE(?, chargeId),
             refundCents = COALESCE(?, refundCents), expiredAt = COALESCE(?, expiredAt),
             checkedInAt = COALESCE(?, checkedInAt), checkedInBy = COALESCE(?, checkedInBy)
         WHERE reference = ? AND status = ?`,
        to, changes.chargeId ?? null, changes.refundCents ?? null, changes.expiredAt ?? null,
        changes.checkedInAt ?? null, changes.checkedInBy ?? null,
        reference, from,
      );
      return result.changes === 1 ? findBooking(reference) : undefined;
    },
    // Unpaid bookings made at or before the cutoff (a UTC date string).
    async listPendingBookingsCreatedAtOrBefore(cutoff) {
      return all(
        "SELECT * FROM bookings WHERE status = 'pending' AND createdAt IS NOT NULL AND createdAt <= ? ORDER BY rowid",
        cutoff,
      ).map(toBooking);
    },

    async insertWaitlistEntry(entry) {
      run(
        `INSERT INTO waitlist_entries (id, tierId, userId, status, joinedAt)
         VALUES (?, ?, ?, ?, ?)`,
        entry.id, entry.tierId, entry.userId, entry.status, entry.joinedAt,
      );
      return findEntry(entry.id);
    },
    async findWaitlistEntry(id) {
      return findEntry(id);
    },
    async findActiveWaitlistEntry(userId, tierId) {
      return toEntry(
        get(
          "SELECT * FROM waitlist_entries WHERE userId = ? AND tierId = ? AND status IN ('waiting', 'offered')",
          userId, tierId,
        ),
      );
    },
    // First in line first: the order people joined.
    async listWaitingForTier(tierId) {
      return all("SELECT * FROM waitlist_entries WHERE tierId = ? AND status = 'waiting' ORDER BY rowid", tierId)
        .map(toEntry);
    },
    async listWaitlistForUser(userId) {
      return all('SELECT * FROM waitlist_entries WHERE userId = ? ORDER BY rowid', userId).map(toEntry);
    },
    // Compare and set in ONE statement, like transitionBooking.
    async transitionWaitlistEntry(id, from, to, changes = {}) {
      const result = run(
        `UPDATE waitlist_entries
         SET status = ?, offeredAt = COALESCE(?, offeredAt),
             offerExpiresAt = COALESCE(?, offerExpiresAt),
             bookingReference = COALESCE(?, bookingReference)
         WHERE id = ? AND status = ?`,
        to, changes.offeredAt ?? null, changes.offerExpiresAt ?? null, changes.bookingReference ?? null,
        id, from,
      );
      return result.changes === 1 ? findEntry(id) : undefined;
    },
    // Offers whose deadline has passed (a UTC date string).
    async listOffersExpiredBefore(cutoff) {
      return all(
        "SELECT * FROM waitlist_entries WHERE status = 'offered' AND offerExpiresAt <= ? ORDER BY rowid",
        cutoff,
      ).map(toEntry);
    },
  };
}