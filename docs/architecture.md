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

The API uses these layers. `src/wiring.js` connects them and passes the repository, the mock payment gateway and the token settings into the services. The server uses `src/repositories/sqlite.js`, with tables in `src/db/schema.sql`. Most API tests use `src/repositories/memory.js`. The terminal demo still uses `src/domain/inventory.js` with its own store.
Seats are reserved and released by the repository in one SQL statement (`reserveSeats` and `releaseSeats`), so two requests cannot take the same last seat.

## Login and roles (Build 7)

```mermaid
flowchart LR
  request["Request with Authorization: Bearer token"] --> guards["guards.js: requireUser, requireRole"]
  guards --> token["token.js: verify HS256 and expiry"]
  guards --> users[("users table")]
  guards --> routes["Routes"]
  routes --> services["Services: ownership checks"]
  signup["POST /api/auth/signup and /login"] --> auth["authService.js"]
  auth --> password["password.js: scrypt"]
```

- **Passwords** are hashed with scrypt (`src/lib/password.js`) with a random salt for each password and a constant-time comparison. Only the hash is stored in `users.passwordHash`. It is never returned or logged.
- **Tokens** (`src/lib/token.js`) are HS256 signed tokens made with `node:crypto`. They hold the user id and an expiry (two hours). A token whose header says anything but HS256 is refused before its signature is checked. The secret comes from the `AUTH_SECRET` environment variable. Without it the server makes a random secret for each run.
- **Who is asking:** `requireUser` in `src/http/guards.js` checks the token and loads the user from the database. The role used for every decision comes from that row, not from the token or the page.
- **Roles:** the organizer routes call `requireRole(user, 'organizer')`. Signup allows `attendee`, `organizer` and `staff`. A staff account has no routes of its own until Build 9.
- **Ownership:** the event service refuses a change to another organizer's event (`FORBIDDEN`). The booking service refuses to show, pay or cancel another person's booking (`FORBIDDEN`), and the booking list holds only the caller's own bookings.
- A wrong password and an unknown email give the same `INVALID_CREDENTIALS` error, and an unknown email still runs one hash, so the two cases take about the same time.

## Website (Builds 6 and 7)

```mermaid
flowchart LR
  pages["Pages (home, event, login, tickets, organizer)"] --> api["api.js"]
  api --> server[("The API: fetch")]
  api --> session["session.js"]
  pages --> ui["ui.js, layout.js, poster.js"]
```

- The pages only draw the screen and react to clicks. Every piece of data comes from `public/js/api.js`, and only `api.js` calls `fetch`. A test checks this.
- `api.js` sends the login token in the `Authorization` header and turns every failure into an `ApiError` with the API's error code (plus `NETWORK` and `INTERNAL_ERROR`, made in the browser). If the server refuses the token, the session is cleared and the page sends the visitor to the login page.
- `session.js` keeps `{ token, user }` in `localStorage` (with a fallback when storage is blocked). `safeNext` only allows a path on this site as the place to go after login.
- The pages show "Loading..." while they wait and a message with a "Try again" button when a request fails.
- The header links (My tickets, Organizer) only decide what is shown. The server checks every request again.
- `ui.js` holds `el()` (builds elements with `textContent`, never `innerHTML`), the one price formatter, the date formatters, the small rules for quantity and the hold countdown, and the form helpers for naira prices and Lagos times.
- Build 8 added: a refund amount shown before a paid booking is cancelled, "Join waitlist" on sold-out tiers, and on My tickets the seat offers (with a countdown and an Accept button), the waitlist, and a "Pay now" link for held seats. Accepting an offer opens checkout straight away (`event.html?id=...&pay=REFERENCE`).
- The server only serves the files in `public/`. The website has no build step.

## Time, refunds, expiry and the waitlist (Build 8)

```mermaid
flowchart TD
  clock["clock (system or manual)"] --> bookings["bookingService"]
  clock --> waitlist["waitlistService"]
  bookings --> refund["refundPolicy (domain rule)"]
  bookings --> gateway["payment gateway (charge, refund)"]
  bookings --> seats["seatService"]
  waitlist --> seats
  seats --> repo[("repository")]
  seats -->|"a freed seat"| waitlist
  job["maintenance job (every 30 s)"] --> bookings
  job --> waitlist
```

- **The clock.** Services never call `Date.now()` themselves. They get a `now` function (`src/lib/clock.js`). Tests use `createManualClock` and move time by hand, so no test waits for real time or depends on today's date.
- **Refund policy.** `calculateRefund` (`src/domain/refundPolicy.js`) is a pure rule: 7 days or more before the start is 100%, 2 days or more is 50%, less is 0%, and an exact boundary gets the better tier. A started event throws `EVENT_STARTED`. Cents are rounded down.
- **Cancelling a paid booking** (`bookingService`): work out the refund, ask the gateway to refund it (the gateway refunds each booking reference once), then move the booking from `paid` to `refunded` (or `cancelled` if nothing came back) with a compare-and-set that only works if the booking is still `paid`. Only the request that wins that change releases the seats, so two cancels at the same moment refund once and release once.
- **Seats.** `seatService.free` releases seats and then offers them to the waitlist. Every way a seat comes back (cancel, refund, expiry, an offer that ran out) goes through it.
- **Expiry.** An unpaid booking holds its seats for 10 minutes (`src/domain/timing.js`). The maintenance job (`src/jobs/maintenance.js`, run every 30 seconds by `src/server.js`) cancels old unpaid bookings and expires old offers. The server also checks the time when someone pays or accepts, so a late payment or acceptance is refused even if the job has not run yet. Bookings made before Build 8 have no `createdAt` and never expire.
- **Waitlist.** One seat per entry. When a seat is freed, the first `waiting` entry is moved to `offered` and the seat is held for it (it still counts as sold, so nobody else can book it). The offer lasts 15 minutes. Accepting makes a normal unpaid booking for 1 seat. If the offer runs out, the seat is freed again and goes to the next entry.
- **The numbers 10 and 15 minutes** are our choices, because the lecturer's text gives none. They are kept in `src/domain/timing.js`.


## Tickets, check-in and security (Build 9)

```mermaid
flowchart TD
  owner["attendee (owner)"] -->|"GET /api/bookings/:ref/ticket"| tickets["ticketService"]
  tickets --> token["ticketToken (HMAC-SHA256)"]
  staff["staff"] -->|"POST /api/checkin"| limit["rateLimit (per IP)"]
  limit --> checkin["checkinService"]
  checkin --> token
  checkin -->|"UPDATE ... WHERE status = 'paid'"| repo[("repository")]
```

- **Ticket code.** `src/lib/ticketToken.js` builds `base64url(payload) + "." + base64url(HMAC-SHA256(payload))`. The payload is only the booking reference and the time it was made. Checking recomputes the signature and compares it in constant time (`timingSafeEqual`). Every failure gives the same `INVALID_TICKET`, without saying why. The code is made when the owner asks for it and is not stored.
- **Second secret.** `TICKET_SECRET` (at least 32 characters) is separate from `AUTH_SECRET`, and the app refuses to start if they are equal. There is no default: in production (`NODE_ENV=production`) the server will not start without it, and in any other run it makes a random one and warns (old codes stop working at restart).
- **Check-in** (`checkinService`): verify the code, find the booking, compare its event with the event staff chose (`WRONG_EVENT`), refuse any booking that is not `paid` (`TICKET_CANCELLED`, `TICKET_NOT_PAID`, `ALREADY_CHECKED_IN` with the first time), then change it from `paid` to `checked_in` in one statement, `UPDATE ... WHERE status = 'paid'`. Only the scan that changes a row admits; a scan that loses re-reads the booking and gets `ALREADY_CHECKED_IN`. Both repositories do this. The booking records `checkedInAt` and `checkedInBy`; `checkedInBy` is not shown to attendees.
- **Staff and events.** Staff pick the event on the check-in page and the server compares it with the ticket. The lecturer's text does not say how staff are created or assigned to events, so we did not build assignment; any staff account can check in any event.
- **Security headers** (`src/http/securityHeaders.js`) are set on every response: a Content-Security-Policy with `script-src 'self'` and `style-src 'self'` (so no inline script or style), `X-Content-Type-Options: nosniff`, `Referrer-Policy: no-referrer`, `X-Frame-Options: DENY` and a Permissions-Policy. A test scans every page in `public/` for inline script and style.
- **Rate limits** (`src/lib/rateLimit.js`): a fixed window per IP address, kept in memory, read from the socket (not from `X-Forwarded-For`, which a client can fake). Defaults: login 10 per 15 minutes, check-in 120 per minute.
- **QR picture.** `public/js/qr.js` is our own encoder (byte mode, versions 1 to 10, Reed-Solomon over GF(256)), because the lecturer's `qr.js` was not in the repository. The page draws the result as an SVG with `public/js/ui.js`. We checked it against OpenCV's QR decoder (see the AI log).
- **CI.** `.github/workflows/ci.yml` runs `npm test` on Node 22 for every push and pull request.

## Data model

The tables are in `src/db/schema.sql`. Build 8 added `createdAt`, `refundCents` and `expiredAt` to bookings and a `waitlist_entries` table. Build 9 added `checkedInAt` and `checkedInBy` to bookings; an older database gets the new columns when it is opened (an old bookings table does not get the check on `refundCents`). Since Build 7. Since Build 7, `organizerId` and `userId` are ids of real accounts, and the database refuses a booking or event for a user that does not exist. A database made before Build 7 gets the `passwordHash` column when it is opened. Old placeholder user rows have no email, so nobody can log in as them. Events made by the terminal demo have no `organizerId`.

```mermaid
erDiagram
  USERS ||--o{ EVENTS : organizes
  USERS ||--o{ BOOKINGS : makes
  EVENTS ||--o{ TICKET_TIERS : offers
  TICKET_TIERS ||--o{ BOOKINGS : has
  TICKET_TIERS ||--o{ WAITLIST_ENTRIES : queues
  USERS ||--o{ WAITLIST_ENTRIES : joins

  USERS {
    string id PK
    string name "not used yet"  
    string email UK "lower case"
    string role "attendee, organizer or staff"
    string passwordHash "scrypt hash, never the password"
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
    string createdAt "when it was made (Build 8)"
    int refundCents "set when refunded (Build 8)"
    string expiredAt "set when the hold ran out (Build 8)"
  }
  WAITLIST_ENTRIES {
    string id PK
    string tierId FK
    string userId FK
    string status "waiting, offered, accepted or expired"
    string joinedAt
    string offeredAt
    string offerExpiresAt
    string bookingReference "set when accepted"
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

Build 8: a paid booking that is cancelled ends as `refunded` when money goes back, and as `cancelled` when the policy gives 0%. An unpaid booking that runs out of time ends as `cancelled` and records `expiredAt`.

Every other move, including staying in the same state, throws `INVALID_TRANSITION`. The rules are in `src/domain/bookingStateMachine.js`. The API booking service uses it. The older functions in `inventory.js` do not.  