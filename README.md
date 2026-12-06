# Seatly: Event Ticketing and Booking Platform

Seatly lets organizers publish events with ticket tiers, lets attendees book and pay (mock payment), cancel with a refund by policy, join a waitlist for sold-out tiers, and lets door staff check people in by QR code. It is the capstone project for SFE-18 (DAS 2026), built in nine Builds.

Plain HTML, CSS and JavaScript on the front end. Node.js with no outside packages on the back end: `node:http`, `node:sqlite` and `node:test`. Money is stored in whole cents.

## Requirements
- Node.js 22.13 or newer (`node --version`). No `npm install` is needed, because there are no dependencies.

## Run it
```bash
npm run seed    # optional: adds a few published events to an empty database
npm start       # http://localhost:3000
```
Data is saved in `data/ticketing.db`.

Two secrets are read from the environment. They must be different, and each must be at least 32 characters. Without them the server makes random ones for that run and warns you (everyone is logged out, and old ticket codes stop working, when it restarts).

PowerShell:
```powershell
$env:AUTH_SECRET   = node -e "console.log(require('node:crypto').randomBytes(32).toString('hex'))"
$env:TICKET_SECRET = node -e "console.log(require('node:crypto').randomBytes(32).toString('hex'))"
npm start
```
`.env.example` lists every setting. Never commit a real `.env` file. `TICKET_SECRET` is required when `NODE_ENV=production`.

## Test it
```bash
npm test
```
321 tests run with `node --test`. GitHub Actions runs the same command on every push and pull request (`.github/workflows/ci.yml`, Node 22).

## Try the whole flow in a browser
1. Sign up as **Sell tickets** (organizer), create an event, add a tier, publish it. Log out.
2. Sign up as **Buy tickets** (attendee). Book tickets, then pay with the demo card `4242 4242 4242 4242` (any name, any future expiry, any 3 digit code). The card `4000 0000 0000 0002` is declined.
3. Open **My tickets**, press **Show ticket**. The QR code and the code as text appear.
4. Create a staff account (see the note below), open **Check-in**, choose the event and paste the code. The screen says Admit. Scanning it a second time is refused with the time of the first scan.

Staff accounts are not offered on the sign-up page. They are created through the API:
```bash
curl -s -X POST http://localhost:3000/api/auth/signup -d '{"email":"door@example.com","password":"correct horse battery","role":"staff"}'
```
On Windows run `curl` in Git Bash. Every route has an example in `docs/api-examples.md`.

## What it does
| Area | Behaviour |
|---|---|
| Accounts | Sign up and log in, roles attendee, organizer and staff, passwords stored as salted hashes, tokens that expire after 2 hours |
| Events | Organizers create drafts, add tiers, publish and unpublish. Attendees search, filter and sort published events |
| Booking | Never oversells: 50 people booking the last seat give 1 booking and 49 SOLD_OUT |
| Refunds | 7 days or more before the event: 100%. 2 days or more: 50%. Less: nothing. After the start: no cancelling |
| Expiry | An unpaid booking holds its seats for 10 minutes, then they are released |
| Waitlist | Sold-out tiers have a waitlist. A freed seat is offered to the first person for 15 minutes |
| Tickets | A QR code for every paid booking. The code is signed with HMAC-SHA256 and holds only the booking reference and the time it was made |
| Check-in | Staff only. Forged, repeated, cancelled and wrong-event scans are refused. Two scans at the same moment admit exactly one |
| Security | Content-Security-Policy with no inline scripts, nosniff, Referrer-Policy, per-IP rate limits for login and check-in |

## Documentation
- `docs/user-stories.md`: the backlog and the acceptance criteria
- `docs/architecture.md`: layers, data model, booking life cycle
- `docs/api-examples.md`: one `curl` example per route
- `docs/security-checklist.md`: what is protected and what is not
- `docs/ai-log.md`: every AI prompt, what came back, what was wrong and what we changed, plus the known limits after each Build

## Built with AI
An AI coding assistant (Claude) helped build this project, and its use is recorded openly. Each Build's prompts, results, mistakes and fixes are in `docs/ai-log.md`. Every Build was tested on our own machine (`npm test`) before it was merged.

## Known limits
They are listed in full in `docs/ai-log.md` and `docs/security-checklist.md`. The main ones: the login token is kept in `localStorage`, rate limit counters are in memory, check-in is by pasting a code or a USB scanner (no camera scanning), and any staff account can check in any event.