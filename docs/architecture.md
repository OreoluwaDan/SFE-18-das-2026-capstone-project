# Architecture

Parts marked **planned** do not exist in the code yet.

## Layers

```mermaid
flowchart TD
  routes["Routes (HTTP)"] --> services["Services"]
  services --> rules["Domain rules"]
  services --> repositories["Repositories"]
  repositories --> data[("Data store (SQLite)")]
```

- **Routes** may translate between HTTP and service calls, but may not contain business rules or access data directly.
- **Services** may coordinate domain rules and repositories, but may not depend on HTTP or call routes.
- **Domain rules** may check and apply business rules, but may not use HTTP, files or a database, or call services, repositories or routes.
- **Repositories** may read and write data, but may not make business decisions or call services, rules or routes.
- **Data store** may hold data, but may not call any application layer.

The API uses these layers. `src/wiring.js` connects them and passes the repository and mock payment gateway (`src/lib/`) into the services. The server uses `src/repositories/sqlite.js`, with tables in `src/db/schema.sql`. Most API tests use `src/repositories/memory.js`. The terminal demo still uses `src/domain/inventory.js` with its own store.
Seats are reserved and released by the repository in one SQL statement (`reserveSeats` and `releaseSeats`), so two requests cannot take the same last seat.

## Data model

The tables are in `src/db/schema.sql`. Until Build 7, `organizerId` and `userId` come from the `x-user-id` header. SQLite saves a placeholder user row with only the id. It is not an account. The in-memory repository has no user records, and events made by the terminal demo have no `organizerId`.

```mermaid
erDiagram
  USERS ||--o{ EVENTS : organizes
  USERS ||--o{ BOOKINGS : makes
  EVENTS ||--o{ TICKET_TIERS : offers
  TICKET_TIERS ||--o{ BOOKINGS : has

  USERS {
    string id PK
    string name "empty until signup"
    string email UK "empty until signup"
    string role "empty until signup"
  }
  EVENTS {
    string id PK
    string organizerId FK
    string title
    string city
    string venue
    string startsAt
    string status "draft or published"
  }
  TICKET_TIERS {
    string id PK
    string eventId FK
    string name
    int priceCents
    int capacity
    int sold
  }
  BOOKINGS {
    string id PK
    string reference UK
    string userId FK
    string tierId FK
    int quantity
    int amountCents
    string status
    string chargeId "set after payment"
  }
```

## Booking life cycle

```mermaid
stateDiagram-v2
  [*] --> pending
  pending --> paid
  pending --> cancelled
  paid --> checked_in
  paid --> refunded
  paid --> cancelled
  cancelled --> [*]
  refunded --> [*]
  checked_in --> [*]
```

| From | Allowed moves |
|---|---|
| `pending` | `paid`, `cancelled` |
| `paid` | `checked_in`, `refunded`, `cancelled` |
| `cancelled` | none (final) |
| `refunded` | none (final) |
| `checked_in` | none (final) |

Every other move, including staying in the same state, throws `INVALID_TRANSITION`. The rules are in `src/domain/bookingStateMachine.js`. The API booking service uses it. The older functions in `inventory.js` do not.  