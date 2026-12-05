// Stores data in memory. It only reads and writes: no business rules here.
// Records are copied in and out, like a real database, so changing a returned
// object does not change what is stored. All data is lost on restart.
const copy = (record) => (record === undefined ? undefined : structuredClone(record));

export function createMemoryRepository() {
  const events = new Map(); // id -> event
  const tiers = new Map(); // id -> tier
  const bookings = new Map(); // reference -> booking
  const users = new Map(); // id -> user

  const save = (map, key, record) => {
    map.set(key, copy(record));
    return copy(record);
  };

  return {
    async insertUser(user) {
      // Like the database, refuse a second account with the same email.
      if ([...users.values()].some((existing) => existing.email === user.email)) {
        throw new Error('UNIQUE constraint failed: users.email');
      }
      return save(users, user.id, user);
    },
    async findUserById(id) {
      return copy(users.get(id));
    },
    async findUserByEmail(email) {
      return copy([...users.values()].find((user) => user.email === email));
    },

    async insertEvent(event) {
      return save(events, event.id, event);
    },
    async findEvent(id) {
      return copy(events.get(id));
    },
    async updateEvent(event) {
      return save(events, event.id, event);
    },
    async listEvents() {
      return [...events.values()].map(copy);
    },

    async insertTier(tier) {
      return save(tiers, tier.id, tier);
    },
    async findTier(id) {
      return copy(tiers.get(id));
    },
    async updateTier(tier) {
      return save(tiers, tier.id, tier);
    },
    // Same job as the SQLite version. There is no "await" inside, so no other
    // request can run between the check and the change.
    async reserveSeats(tierId, quantity) {
      const tier = tiers.get(tierId);
      if (!tier || tier.sold + quantity > tier.capacity) return false;
      tier.sold += quantity;
      return true;
    },
    async releaseSeats(tierId, quantity) {
      const tier = tiers.get(tierId);
      if (!tier || tier.sold - quantity < 0) return false;
      tier.sold -= quantity;
      return true;
    },
    async listTiersForEvent(eventId) {
      return [...tiers.values()].filter((tier) => tier.eventId === eventId).map(copy);
    },

    async insertBooking(booking) {
      return save(bookings, booking.reference, booking);
    },
    async findBookingByReference(reference) {
      return copy(bookings.get(reference));
    },
    async updateBooking(booking) {
      return save(bookings, booking.reference, booking);
    },
    // Newest first.
    async listBookingsForUser(userId) {
      return [...bookings.values()].filter((booking) => booking.userId === userId).map(copy).reverse();
    },
  };
}