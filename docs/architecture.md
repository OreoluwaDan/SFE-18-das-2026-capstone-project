# Architecture

Parts marked **planned** do not exist in the code yet.

## Layers

```mermaid
flowchart TD
  routes["Routes (HTTP)"] --> services["Services (planned)"]
  services --> rules["Domain rules"]
  services --> repositories["Repositories (planned)"]
  repositories --> data[("Data store (planned)")]
```

- **Routes** may translate between HTTP and service calls, but may not contain business rules or access data directly.
- **Services** (planned) may coordinate domain rules and repositories, but may not depend on HTTP or call routes.
- **Domain rules** may check and apply business rules, but may not use HTTP, files or a database, or call services, repositories or routes.
- **Repositories** (planned) may read and write data, but may not make business decisions or call services, rules or routes.
- **Data store** (planned) may hold data, but may not call any application layer.

Today the server has only the `/health` route and serves files from `public/`. The Build 1 and 2 rules in `src/domain/inventory.js` still keep their own data in memory.

## Data model

This is the intended model. Today there are no user records: a booking stores `userId` as plain text, and events have no `organizerId`.

```mermaid
erDiagram
  USERS ||--o{ EVENTS : "organizes (planned)"
  USERS ||--o{ BOOKINGS : "makes (planned)"
  EVENTS ||--o{ TICKET_TIERS : offers
  TICKET_TIERS ||--o{ BOOKINGS : has

  USERS {
    string id PK "planned"
    string name "planned"
    string email "planned"
    string role "planned"
  }
  EVENTS {
    string id PK
    string organizerId FK "planned"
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
    string userId FK "no user record yet"
    string tierId FK
    int quantity
    int amountCents
    string status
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

Every other move, including staying in the same state, throws `INVALID_TRANSITION`. The rules are in `src/domain/bookingStateMachine.js`. The booking functions in `inventory.js` do not use it yet.