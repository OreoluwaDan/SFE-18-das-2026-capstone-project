# API examples

One `curl` call for each route. On Windows, run these in **Git Bash**, not PowerShell.

Start the server in one terminal with `npm start`, and run the calls in a second one. Data is saved in `data/ticketing.db`, so it stays after the server stops.

Calls that change data need an `x-user-id` header. This is **not secure login**.

## Errors

Every error looks like this:

```json
{ "error": { "code": "SOLD_OUT", "message": "Only 1 ticket(s) left in General" } }
```

| Code | Status |
|---|---|
| `VALIDATION`, `INVALID_JSON` | 400 |
| `UNAUTHENTICATED` | 401 |
| `PAYMENT_DECLINED` | 402 |
| `FORBIDDEN` | 403 |
| `NOT_FOUND` | 404 |
| `SOLD_OUT`, `INVALID_STATE`, `INVALID_TRANSITION` | 409 |
| `INTERNAL_ERROR` | 500 |

## 1. Create an event

```bash
curl -s -X POST http://localhost:3000/api/events -H "x-user-id: org-1" -d '{"title":"Lagos Tech Meetup","city":"Lagos","venue":"Yaba Hub","startsAt":"2026-12-05T17:00:00Z"}'
```

Returns 201 and a draft. Copy its `id`:

```bash
EVENT_ID=paste-event-id
```

## 2. Add a ticket tier

`priceCents` is in kobo: 500000 is ₦5,000.

```bash
curl -s -X POST "http://localhost:3000/api/events/$EVENT_ID/tiers" -H "x-user-id: org-1" -d '{"name":"General","priceCents":500000,"capacity":100}'
```

Returns 201. Copy the tier's `id`:

```bash
TIER_ID=paste-tier-id
```

## 3. Publish

```bash
curl -s -X POST "http://localhost:3000/api/events/$EVENT_ID/publish" -H "x-user-id: org-1"
```

## 4. Unpublish, then publish again

```bash
curl -s -X POST "http://localhost:3000/api/events/$EVENT_ID/unpublish" -H "x-user-id: org-1"
curl -s -X POST "http://localhost:3000/api/events/$EVENT_ID/publish" -H "x-user-id: org-1"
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
curl -s -X POST http://localhost:3000/api/bookings -H "x-user-id: ada" -d "{\"tierId\":\"$TIER_ID\",\"quantity\":2}"
```

Returns 201 and a `pending` booking. Copy its `reference`:

```bash
REF=paste-reference
```

## 8. Pay: declined card

Returns 402 `PAYMENT_DECLINED`. The booking stays pending.

```bash
curl -s -X POST "http://localhost:3000/api/bookings/$REF/pay" -H "x-user-id: ada" -d '{"paymentToken":"tok_declined"}'
```

## 9. Pay: successful card

Returns 200 with `"status":"paid"` and the reference. Running it again returns 409.

```bash
curl -s -X POST "http://localhost:3000/api/bookings/$REF/pay" -H "x-user-id: ada" -d '{"paymentToken":"tok_success"}'
```

## 10. Cancel an unpaid booking

Make another booking, then set `REF` to its new reference:

```bash
curl -s -X POST http://localhost:3000/api/bookings -H "x-user-id: ada" -d "{\"tierId\":\"$TIER_ID\",\"quantity\":1}"
```

```bash
REF=paste-new-reference
```

```bash
curl -s -X POST "http://localhost:3000/api/bookings/$REF/cancel" -H "x-user-id: ada"
```

## Health check

```bash
curl -s http://localhost:3000/health
```