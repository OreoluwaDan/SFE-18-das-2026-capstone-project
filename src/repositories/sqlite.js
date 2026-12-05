// The same methods as memory.js, stored in SQLite. No business rules here.
// Every value is passed through a ? placeholder, never joined into the SQL.
// node:sqlite is synchronous. The methods are async to match memory.js.

// Rows are copied into normal objects. A missing row stays undefined.
const toRecord = (row) => (row === undefined ? undefined : { ...row });

// chargeId only exists after payment, as in memory.js.
function toBooking(row) {
  if (row === undefined) return undefined;
  const { chargeId, ...booking } = row;
  return chargeId === null ? booking : { ...booking, chargeId };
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
           (id, reference, userId, tierId, quantity, amountCents, status, chargeId)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
        booking.id, booking.reference, booking.userId, booking.tierId, booking.quantity,
        booking.amountCents, booking.status, booking.chargeId ?? null,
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
  };
}