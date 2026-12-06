# Security checklist (Build 9)

Each line says what we did and where to see it. "Not done" lines are on purpose, and are listed again in the AI log.

## Secrets
- [x] No secret is in Git. `.env` and `data/` are in `.gitignore`. `.env.example` lists the settings with empty values.
- [x] `AUTH_SECRET` (login tokens) and `TICKET_SECRET` (ticket codes) are different. The app refuses to start if they are equal, and a secret shorter than 32 characters is refused.
- [x] No default secret. Without `TICKET_SECRET`, production (`NODE_ENV=production`) will not start; other runs use a random secret and warn.
- [x] Passwords are stored as salted hashes (Build 7).

## Ticket codes
- [x] Signed with HMAC-SHA256 and compared in constant time (`src/lib/ticketToken.js`).
- [x] The code holds only the booking reference and the time it was made. No name, email, price or seat.
- [x] Every failure is `INVALID_TICKET`, so a forger learns nothing about why.
- [x] Check-in uses one atomic `UPDATE ... WHERE status = 'paid'`, so two simultaneous scans admit one.
- [x] Cancelled and refunded bookings are refused even with a valid code.
- [ ] Not done: the code never expires by itself. It is valid while the booking is paid.

## Access
- [x] Check-in is for `staff` only. Attendee, organizer and no login are refused.
- [x] A ticket code can only be requested by the booking's owner.
- [x] Staff cannot be limited to certain events. Any staff account can check in any event (the lecturer's text does not say how staff are assigned).
- [ ] Not done: anyone can sign up as `staff` through the API.
- [ ] Not done: `FORBIDDEN` versus `NOT_FOUND` shows that a booking exists.

## Headers and pages
- [x] Content-Security-Policy: `default-src 'self'`, `script-src 'self'`, `style-src 'self'`, `object-src 'none'`, `frame-ancestors 'none'`. A test checks that no page has inline script or style.
- [x] `X-Content-Type-Options: nosniff`, `Referrer-Policy: no-referrer`, `X-Frame-Options: DENY`, `Permissions-Policy`.
- [x] The website never writes `innerHTML` (tested since Build 7).
- [ ] Not done: the login token is in `localStorage`, so a script on the page could read it. The CSP lowers that risk, it does not remove it. There is no server-side logout.

## Rate limits
- [x] Login: 10 per IP per 15 minutes. Check-in: 120 per IP per minute. Over the limit: 429 with `Retry-After`. The numbers are our choice.
- [x] The IP comes from the socket, not from `X-Forwarded-For`, which a client can fake.
- [ ] Not done: the counters are in memory (they reset on restart and are not shared between servers). Behind one proxy, all users look like one IP.

## Known gaps in the booking rules
- [ ] A cancel that races with a check-in could refund money for a ticket that was admitted (the refund is made before the status change).
- [ ] Check-in is by pasting the code or a USB scanner. There is no camera scanning.

## Continuous integration
- [x] `.github/workflows/ci.yml` runs `npm test` on Node 22 for every push and pull request.