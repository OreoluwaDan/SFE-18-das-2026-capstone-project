# API examples

One `curl` call for each route. On Windows, run these in **Git Bash**, not PowerShell.

Start the server in one terminal with `npm start`, and run the calls in a second one. Data is saved in `data/ticketing.db`, so it stays after the server stops.

Calls that change data, and calls about your own bookings, need a login token in an `Authorization: Bearer ...` header. Section 0 shows how to get one. The old `x-user-id` header is gone.

Tokens last two hours. Build 9 adds a second secret, `TICKET_SECRET`, for ticket codes (see section 16). If you start the server without an `AUTH_SECRET` setting, it makes a random secret for each run, so every token stops working when the server restarts. To keep tokens across restarts, set `AUTH_SECRET` (at least 32 characters, never saved in the project) before `npm start`.

## Errors

Every error looks like this:

```json
{ "error": { "code": "SOLD_OUT", "message": "Only 1 ticket(s) left in General" } }
```

| Code | Status |
|---|---|
| `VALIDATION`, `INVALID_JSON` | 400 |
| `UNAUTHENTICATED`, `INVALID_CREDENTIALS` | 401 |
| `PAYMENT_DECLINED` | 402 |
| `FORBIDDEN` | 403 |
| `NOT_FOUND` | 404 |
| `SOLD_OUT`, `EMAIL_TAKEN`, `INVALID_STATE`, `INVALID_TRANSITION` | 409 |
| `EVENT_STARTED`, `BOOKING_EXPIRED`, `NOT_SOLD_OUT`, `ALREADY_ON_WAITLIST`, `OFFER_EXPIRED` (Build 8) | 409 |
| `WRONG_EVENT`, `ALREADY_CHECKED_IN`, `TICKET_CANCELLED`, `TICKET_NOT_PAID` (Build 9) | 409 |
| `INVALID_TICKET` (Build 9) | 400 |
| `RATE_LIMITED` (Build 9) | 429 |
| `INTERNAL_ERROR` | 500 |

## 0. Sign up and log in

Make an organizer and an attendee. The password needs at least 8 characters. `role` is `attendee` (the default), `organizer` or `staff`. A staff account cannot do anything yet. The check-in routes come in Build 9.

```bash
curl -s -X POST http://localhost:3000/api/auth/signup -d '{"email":"org@example.com","password":"correct horse battery","role":"organizer"}'
curl -s -X POST http://localhost:3000/api/auth/signup -d '{"email":"ada@example.com","password":"correct horse battery"}'
```

Each returns 201 with `{ "token": "...", "user": { "id", "email", "role" } }`. Copy the tokens:

```bash
ORG_TOKEN=paste-the-organizer-token
ADA_TOKEN=paste-the-attendee-token
```

Log in again later with the same details. A wrong password and an unknown email give the same 401 `INVALID_CREDENTIALS`. A repeated email gives 409 `EMAIL_TAKEN`.

```bash
curl -s -X POST http://localhost:3000/api/auth/login -d '{"email":"ada@example.com","password":"correct horse battery"}'
```

Check who a token belongs to:

```bash
curl -s http://localhost:3000/api/auth/me -H "authorization: Bearer $ADA_TOKEN"
```

A missing, edited or expired token gives 401 `UNAUTHENTICATED`.

## 1. Create an event

Only an organizer can do this. An attendee gets 403 `FORBIDDEN`.

```bash
curl -s -X POST http://localhost:3000/api/events -H "authorization: Bearer $ORG_TOKEN" -d '{"title":"Lagos Tech Meetup","city":"Lagos","venue":"Yaba Hub","startsAt":"2026-12-05T17:00:00Z"}'
```

Returns 201 and a draft. Copy its `id`:

```bash
EVENT_ID=paste-event-id
```

## 2. Add a ticket tier

`priceCents` is in kobo: 500000 is ₦5,000.

```bash
curl -s -X POST "http://localhost:3000/api/events/$EVENT_ID/tiers" -H "authorization: Bearer $ORG_TOKEN" -d '{"name":"General","priceCents":500000,"capacity":100}'
```

Returns 201. Copy the tier's `id`:

```bash
TIER_ID=paste-tier-id
```

## 3. Publish

```bash
curl -s -X POST "http://localhost:3000/api/events/$EVENT_ID/publish" -H "authorization: Bearer $ORG_TOKEN"
```

An organizer can only change their own events. Another organizer gets 403 `FORBIDDEN`.

## 4. Unpublish, then publish again

```bash
curl -s -X POST "http://localhost:3000/api/events/$EVENT_ID/unpublish" -H "authorization: Bearer $ORG_TOKEN"
curl -s -X POST "http://localhost:3000/api/events/$EVENT_ID/publish" -H "authorization: Bearer $ORG_TOKEN"
```

## 5. Search published events

All options are optional: `q`, `city`, `from`, `to`, `maxPriceCents`, `onlyAvailable` (`true` or `false`) and `sort` (`date`, `price` or `availability`). In a date with a `+01:00` time zone, write `+` as `%2B`.

```bash
curl -s "http://localhost:3000/api/events?city=lagos&maxPriceCents=600000&sort=price"
```

## 6. View one published event

```bash
curl -s "http://localhost:3000/api/events/$EVENT_ID"
```

## 7. Book tickets

```bash
curl -s -X POST http://localhost:3000/api/bookings -H "authorization: Bearer $ADA_TOKEN" -d "{\"tierId\":\"$TIER_ID\",\"quantity\":2}"
```

Returns 201 and a `pending` booking. Copy its `reference`:

```bash
REF=paste-reference
```

## 8. Pay: declined card

Returns 402 `PAYMENT_DECLINED`. The booking stays pending.

```bash
curl -s -X POST "http://localhost:3000/api/bookings/$REF/pay" -H "authorization: Bearer $ADA_TOKEN" -d '{"paymentToken":"tok_declined"}'
```

## 9. Pay: successful card

Returns 200 with `"status":"paid"` and the reference. Running it again returns 409.

```bash
curl -s -X POST "http://localhost:3000/api/bookings/$REF/pay" -H "authorization: Bearer $ADA_TOKEN" -d '{"paymentToken":"tok_success"}'
```

## 10. Cancel an unpaid booking

Make another booking, then set `REF` to its new reference:

```bash
curl -s -X POST http://localhost:3000/api/bookings -H "authorization: Bearer $ADA_TOKEN" -d "{\"tierId\":\"$TIER_ID\",\"quantity\":1}"
```

```bash
REF=paste-new-reference
```

```bash
curl -s -X POST "http://localhost:3000/api/bookings/$REF/cancel" -H "authorization: Bearer $ADA_TOKEN"
```

## 11. My bookings

Only your own bookings, newest first. Each has the event and tier name.

```bash
curl -s http://localhost:3000/api/bookings -H "authorization: Bearer $ADA_TOKEN"
curl -s "http://localhost:3000/api/bookings/$REF" -H "authorization: Bearer $ADA_TOKEN"
```

Another attendee asking for your booking gets 403 `FORBIDDEN`.

## 12. Cancel a paid booking and get a refund (Build 8)

The refund depends on how far away the event is when you cancel: 7 days or more gives 100%, 2 days or more gives 50%, less than 2 days gives nothing. Once the event has started it cannot be cancelled (409 `EVENT_STARTED`). The examples above use a date in the past, so make a new event with a `startsAt` more than 7 days from now and pay for a booking on it first.

Ask what you would get back. This changes nothing:

```bash
curl -s "http://localhost:3000/api/bookings/$REF/refund-preview" -H "authorization: Bearer $ADA_TOKEN"
```

```json
{ "reference": "K7M2QXWA", "amountCents": 1000000, "percent": 100, "refundCents": 1000000, "paid": true }
```

Then cancel. The seats go back, and the first person on the waitlist (if any) is offered them:

```bash
curl -s -X POST "http://localhost:3000/api/bookings/$REF/cancel" -H "authorization: Bearer $ADA_TOKEN"
```

The booking comes back with `status` `refunded` and `refundCents`. If nothing is refunded (less than 2 days away) the status is `cancelled`. Cancelling again gives 409 `INVALID_TRANSITION` and the refund is not paid twice. Another attendee gets 403 `FORBIDDEN`.

## 13. Unpaid bookings expire (Build 8)

An unpaid booking keeps its seats for 10 minutes. After that the server cancels it and gives the seats back (a job runs every 30 seconds). Paying a booking that is past its time gives 409 `BOOKING_EXPIRED`, even if the job has not run yet. Nothing is charged.

## 14. Waitlist (Build 8)

When a tier is sold out, an attendee can join the line. Make a tier with 1 seat, book it with one account, then use another account (`BAYO_TOKEN`):

```bash
curl -s -X POST http://localhost:3000/api/waitlist -H "authorization: Bearer $BAYO_TOKEN" -d "{\"tierId\":\"$TIER_ID\"}"
```

Returns 201 with `status` `waiting` and your `position` in line (1 is next). A tier that still has seats gives 409 `NOT_SOLD_OUT`, and joining twice gives 409 `ALREADY_ON_WAITLIST`.

```bash
curl -s http://localhost:3000/api/waitlist -H "authorization: Bearer $BAYO_TOKEN"
```

When the first account cancels, the seat is held for the first person in line. Their entry becomes `offered` and has an `offerExpiresAt` 15 minutes later. Accept it:

```bash
ENTRY_ID=paste-entry-id
curl -s -X POST "http://localhost:3000/api/waitlist/$ENTRY_ID/accept" -H "authorization: Bearer $BAYO_TOKEN"
```

Returns 201 and an unpaid booking for 1 seat. Pay it as in section 9 within 10 minutes. If the 15 minutes pass first, the seat goes to the next person and accepting gives 409 `OFFER_EXPIRED`. Someone else's entry gives 403 `FORBIDDEN`, and an entry that is not offered gives 409 `INVALID_STATE`.

## 15. My events (organizer)

All of the organizer's own events, drafts included, with their tiers.

```bash
curl -s http://localhost:3000/api/organizer/events -H "authorization: Bearer $ORG_TOKEN"
```
## 16. Ticket code and check-in (Build 9)

Only the person who owns a paid booking can ask for its ticket code:

```bash
curl -s "http://localhost:3000/api/bookings/$REF/ticket" -H "authorization: Bearer $ADA_TOKEN"
```

```json
{ "reference": "K7M2QXWA", "status": "paid", "code": "eyJyIjoiSzdNMlFYV0EiLCJ0IjoxNzY1MDI0MDAwfQ.q3v...signature" }
```

The code holds only the booking reference and the time it was made, and a signature. It has no name, email or price. The website turns it into a QR picture. An unpaid, cancelled or refunded booking gives 409 `INVALID_STATE`, and another attendee's booking gives 403 `FORBIDDEN`.

Staff scan the code. Log in as a `staff` account (`STAFF_TOKEN`) and send the code with the event the staff member is working at:

```bash
curl -s -X POST http://localhost:3000/api/checkin -H "authorization: Bearer $STAFF_TOKEN" -d "{\"code\":\"$CODE\",\"eventId\":\"$EVENT_ID\"}"
```

```json
{ "reference": "K7M2QXWA", "quantity": 2, "tierName": "General", "eventTitle": "Lagos Tech Meetup", "checkedInAt": "2026-12-16T16:50:00.000Z" }
```

One scan admits the whole booking (all of its seats). Refusals:

| Case | Status and code |
|---|---|
| Edited, made-up or wrong-secret code | 400 `INVALID_TICKET` |
| Real ticket for another event (the message names it) | 409 `WRONG_EVENT` |
| Second scan of the same code (`details.checkedInAt` has the first time) | 409 `ALREADY_CHECKED_IN` |
| Booking was cancelled or refunded | 409 `TICKET_CANCELLED` |
| Booking is not paid | 409 `TICKET_NOT_PAID` |
| Not logged in | 401 `UNAUTHENTICATED` |
| Attendee or organizer account | 403 `FORBIDDEN` |

Two scans of the same code at the same moment admit exactly one; the other gets `ALREADY_CHECKED_IN`.

## 17. Rate limits (Build 9)

Login is limited to 10 tries per IP address in 15 minutes, and check-in to 120 per IP address per minute (these numbers are our choice). Over the limit, the server answers 429 `RATE_LIMITED` with a `Retry-After` header (seconds) and `details.retryAfterSeconds`. A check-in from a non-staff account is refused with 403 before it counts against the limit.

## Health check

```bash
curl -s http://localhost:3000/health
```