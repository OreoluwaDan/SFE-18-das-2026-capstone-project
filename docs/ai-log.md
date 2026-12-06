# AI log

## Build 1

### Prompt 1: Build 1 prompt (docs/build-1.md)
- **What we asked:** The lecturer's Build 1 prompt: domain modules, demo, lookup benchmark and package.json scripts. We approved the AI's plan before it coded. The AI had also read the lecturer's repository earlier in the chat.
- **What the AI returned:** package.json, errors.js, ids.js, waitlistQueue.js, inventory.js, demo.js and benchmark-lookup.js. It added a peekNextOnWaitlist function, and a NOT_SOLD_OUT check taken from Build 8's story S11. The AI also ran the demo, benchmark and temporary edge-case checks, which passed.
- **What was wrong (or "nothing was wrong"):** We found no errors when running the demo and benchmark. The prompt's function list had no way to name the next person on the waitlist. Known limits: a person can join a waitlist twice, and freed seats are not held for people waiting.
- **What we changed:** No code fixes. We accepted peekNextOnWaitlist, which names the next person without removing them, and the NOT_SOLD_OUT check.



## Build 2

### Prompt 1: S04 criteria and user stories
- **What we asked:** Help understanding and writing S04's acceptance criteria. We answered three questions about publishing and unpublishing, then continued to the backlog document.
- **What the AI returned:** Guiding questions, our answers in Given/When/Then form with added detail (INVALID_STATE, draft status, no deletion), and a draft docs/user-stories.md that closely follows the lecturer's wording.
- **What was wrong (or "nothing was wrong"):** We have not identified an error in the AI's result. Our first answer about public visibility after publishing was incorrect or unclear, and we corrected it.
- **What we changed:** We clarified that drafts are hidden and published events are visible.


### Prompt 2: Build 2 prompt (docs/build-2.md)
- **What we asked:** The Build 2 prompt: stable merge sort, publishing and event summaries, search and filters, tests and npm test. We had shared the prompt text with S04 still blank, and agreed S04's criteria in chat. We then asked to continue, which the AI took as approval of its plan.
- **What the AI returned:** sorting.js, eventSearch.js and dates.js, changes to inventory.js and package.json, and three test files. It added unpublishEvent. In the AI's copy, 33 tests passed.
- **What was wrong (or "nothing was wrong"):** Our npm test, demo and benchmark checks passed. The prompt left out an unpublish function, and S05's same-day ordering is unclear. We have not yet done a code walkthrough. Known gaps: no organizer permission checks, and draft events can be booked.
- **What we changed:** No fixes to the AI's code. We kept unpublishEvent and sorting by start time before title.



## Build 3

### Prompt 1: Build 3 prompt (docs/build-3.md)
- **What we asked:** The lecturer's Build 3 prompt: architecture diagrams, booking state machine, router, server, configuration and tests. We pasted it after seeing the AI's plan, and the AI took that as approval.
- **What the AI returned:** docs/architecture.md, bookingStateMachine.js, router.js, app.js, config.js, server.js, public/index.html, a start script and three test files. In the AI's copy, 69 tests passed.
- **What was wrong (or "nothing was wrong"):** Our tests, demo and /health check found no errors. Known gaps: the booking functions do not use the state machine yet, and request size is not limited.
- **What we changed:** No fixes to the AI's code.



## Build 4

### Prompt 1: Build 4 prompt (docs/build-4.md)
- **What we asked:** The lecturer's Build 4 prompt: in-memory repository, event and booking services, mock payment, API routes, curl examples and API tests. We pasted it after seeing the AI's plan, and the AI took that as approval.
- **What the AI returned:** The repository, services, mock gateway, routes, wiring, shared validation, API examples, architecture updates and API tests. It added unpublish and view-event routes.
- **What was wrong (or "nothing was wrong"):** We found no code errors: 89 tests passed, the demo ran and our curl checks gave the expected results. The first instructions for the curl checks were unclear to us, so the AI explained them one step at a time. Our first booking attempt returned VALIDATION ("tierId is required"), most likely because TIER_ID was not saved in Git Bash. It worked after we saved it. Known limits: requests at the same moment are not safe, and x-user-id is not secure login.
- **What we changed:** No fixes to the AI's code.



## Build 5

### Prompt 1: SQLite and reproducing overselling (docs/build-5.md)
- **What we asked:** Move the data to SQLite, add seeding and a demo of 50 simultaneous bookings for 1 seat, without fixing overselling. We pasted the Build 5 instructions after seeing the AI's plan, and the AI took that as approval for Prompt 1 only.
- **What the AI returned:** The schema, database connection, SQLite repository, seed and oversell scripts, database settings, SQLite tests and document updates. It adds placeholder user rows because login does not exist yet. In the AI's copy, 95 tests passed and the demo made 50 bookings for 1 seat while recording 1 seat sold. In the AI's separate HTTP check (5 runs of 50 requests), only 1 booking succeeded each time, so the demo shows the problem through direct service calls, not through HTTP.
- **What was wrong (or "nothing was wrong"):** We found no errors in our checks: 95 tests passed, seeding worked, data survived a server restart, and the demo showed 50 bookings for 1 seat. The overselling problem is still unfixed on purpose.
- **What we changed:** No fixes to the AI's code.

### Prompt 2: Fix overselling (docs/build-5.md)
- **What we asked:** Fix overselling in the database, with one atomic statement. Explain why a lock variable and checking twice do not work. Add an oversell test that fails without the fix, and show the demo before and after.
- **What the AI returned:** `reserveSeats` and `releaseSeats` in both repositories, a changed booking service, and `test/oversell.test.js`. It also changed `cancel`, because the old code saved a stale `sold` number that could undo the fix, and it releases seats if saving a booking fails. In the AI's copy, 104 tests passed. With the old booking code restored, 6 failed. The demo went from 50 bookings for 1 seat to 1 booking and 49 SOLD_OUT.
- **What was wrong (or "nothing was wrong"):** We found no errors in the new code: 104 tests passed and the demo showed 1 booking and 49 SOLD_OUT. We did not remove the fix ourselves to watch the tests fail. The AI did this in its own copy, and 6 tests failed. Why a lock variable fails: it only exists in one program's memory, so it cannot protect the database when more than one server runs, and checking the flag and then setting it are separate steps with the same gap. Why checking twice fails: it only makes the gap smaller, because another request can still save between the second check and the save.
- **What we changed:** No fixes to the AI's code.

## Known limits after Build 5
- Two payments or cancellations of the same booking at the same moment could still pass the state check together.
- The demo uses direct service calls, and `node:sqlite` is experimental.

## Build 6

### Prompt 1: The website on mock data (docs/build-6.md)
- **What we asked:** The lecturer's Build 6 prompt: browse page, event page with tiers, quantity picker and checkout with a hold countdown, `ui.js` with `el()`, `mockData.js`, `api.js`, page scripts and styles. Before this, we asked for a design. Two designs were rejected because they looked like generic template output. We then chose a third direction and named the app Seatly. We also chose, ourselves and not from the lecturer's brief, a light and dark theme with a switch and drawn event posters.
- **What the AI returned:** `index.html`, `event.html`, `ui.js`, `mockData.js`, `api.js`, `layout.js`, `poster.js`, `home.js`, `event.js`, `styles.css`, a DM Sans font file, and `test/frontend.test.js`. It also added a confirmation screen after payment, a `cancelBooking` function in `api.js`, and two font file types in the server. In the AI's copy, 132 tests passed (104 before, 28 new), and a browser check in Chromium passed for filters, the sold-out tier, quantity limits, the countdown, a declined card then a paid one, both themes and phone width, with no console errors.
- **What was wrong (or "nothing was wrong"):** DM Sans has no ₦ sign, so that one character comes from the system font. In the AI's screenshots the first version had too many rows of filters on a phone, the confirmation heading too close to the header, and the checkout countdown far down the page on a phone. The AI fixed all three. An old test still expected the Build 3 placeholder page, so one line of that test changed. The API has no description or image for events, so the page shows neither. The hold time of 10 minutes is a mock value. Known limits: the hold time is not enforced by the server, and the data resets when the page is refreshed.
- **What we changed:** We renamed the app from Debugrr to Seatly by hand in the page titles, the header logo, the theme storage key and the stylesheet comment. We changed nothing else in the AI's code.



## Build 7

### Prompt 1: Accounts, tokens, roles and ownership (docs/build-7.md)
- **What we asked:** The lecturer's Build 7 prompt: signup and login, password hashing, signed tokens with an expiry, roles, and ownership checks, so that one person cannot see or change another person's data. The old `x-user-id` header had to go.
- **What the AI returned:** Password hashing with scrypt (`password.js`), HS256 tokens made with `node:crypto` (`token.js`), `guards.js` (`requireUser`, `requireRole`), `authService.js`, new routes (`/api/auth/signup`, `/login`, `/me`, `/api/organizer/events`, `/api/bookings`, `/api/bookings/:reference`), ownership checks in the event and booking services, a `passwordHash` column with a migration for old databases, `AUTH_SECRET` in the settings, and 27 new tests in `test/auth.test.js`. It also changed the services to take an `actor` (id and role) instead of a user id, removed `ensureUser`, so the database now needs real users, and deleted `requireUserId.js`. In the AI's copy 161 tests passed. After we pasted the code in, 161 passed on our machine too.
- **What was wrong (or "nothing was wrong"):**
- The lecturer's Build 7 files disagree with each other in two places. The AI chose a reading itself and told us. We have not asked the lecturer yet. (1) The prompt (point 4) says another person's booking gives `NOT_FOUND`, but story S13 and the "Done when" list say it must be rejected with `FORBIDDEN`. We built `FORBIDDEN`, because those are the criteria the tests check. A booking that does not exist gives `NOT_FOUND`. (2) The prompt (point 3) lists `staff` as a role at signup, but story S01 says signup creates an attendee account. At first we allowed only `attendee` and `organizer`. We later read the lecturer's README, user stories and Build 7 to 9 files, found that none of them says how staff accounts are made, and changed it (see Prompt 3 below).
- The prompt names `src/routes/auth.js`. This project keeps its routes in `src/http/routes.js`, so the auth routes are there and no `src/routes/` folder was made.

- Problems the AI found in its own early drafts, before we saw them: the first `requireRole` error message was built with a clumsy chain of replaces, and the AI rewrote it; one test passed for the wrong reason because a default parameter filled in a missing password, and the AI changed the test so it really sends no password.
- Removing `ensureUser` made five test files need changes, because they had used made-up users.
- A mistake of ours: we pasted the new routes code into `src/http/router.js` instead of `src/http/routes.js`. `npm test` caught it (6 failing test files). We fixed it with `git checkout -- src/http/router.js` and pasted into `routes.js`, and then 161 tests passed.
- **What we changed:** The router fix above. No changes to the AI's logic.
- **Checks the AI ran in its own copy:** 161 tests, six mutation checks, and a run of every route with curl. We ran `npm test` ourselves.

### Prompt 2: The website on the real API (docs/build-7.md)
- **What we asked:** Replace the mock data with the real API, and add the login page, a My tickets page and an organizer page.
- **What the AI returned:** `api.js` rewritten to use `fetch`, `session.js` (the login kept in `localStorage`), `login.html`, `tickets.html`, `organizer.html` with their scripts, header links that depend on the login, loading and error messages with a "Try again" button, naira and Lagos-time helpers for the organizer forms, and new styles. `mockData.js` was deleted. `test/frontend.test.js` was rewritten so `api.js` runs against a real server. A test checks that only `api.js` calls `fetch` and that no file writes `innerHTML`. In the AI's copy 164 tests passed, and on our machine 164 passed.
- **What was wrong (or "nothing was wrong"):** In the AI's browser checks (Chromium, Playwright) of its first version: the phone header was 396px wide and scrolled sideways, the "Loading your events" text stayed on screen after loading, and the success message was coloured like an error. The AI fixed all three and checked again at 390px. Our first test run, after pasting only part of the website, failed because the old frontend test still imported the deleted `mockData.js`. That went away when we replaced the test file.
- **What we changed:** Nothing in the AI's code.

### Prompt 3: Allow staff at signup (docs/build-7.md)
- **What we asked:** We asked whether our block on `staff` at signup matched the lecturer's intention. The AI read the lecturer's repository instruction files only (`README.md`, `docs/user-stories.md` and `docs/build-7.md` to `docs/build-9.md`), and not their code. It found that the Build 7 prompt allows `staff` at signup, that the README says staff scan tickets "for events they are assigned to", and that no build says how staff are created or assigned. The project owner decided to follow the Build 7 prompt.
- **What the AI returned:** One change to the list of allowed signup roles, the matching error message, one changed test and one new test (a staff account cannot use organizer routes or read other people's bookings), and two docs lines. In the AI's copy 165 tests passed. With the old role list put back, 2 tests failed.
- **What was wrong (or "nothing was wrong"):** Our first choice, blocking `staff` completely, was stricter than the lecturer's text and not something any story asked for. We have not asked the lecturer about it yet.
- **What we changed:** The signup page still offers only "Buy tickets" and "Sell tickets". The staff option is added in Build 9, when staff have something to do.

## Known limits after Build 7
- The token is kept in `localStorage`, so a script running on the page could read it. There is no server-side logout or token revocation, and no limit on login attempts.
- The 10 minute hold is only enforced by the page. The server does not enforce it, so an unpaid booking keeps its seats until it is cancelled.
- No email check and no password reset.
- FORBIDDEN versus NOT_FOUND shows that a booking exists.
- Cancelling a paid booking is still not supported (Build 8).
- Events in an old database that belong to placeholder users cannot be edited by anyone.
- `node:sqlite` is experimental.
- Anyone can sign up as `staff`. A staff account can do nothing yet, and nothing assigns staff to events, although the README says staff scan tickets "for events they are assigned to". We decide this in Build 9.


## Build 8

### Prompt 1: Refunds, expiry, waitlist and the test suite (docs/build-8.md)
- **What we asked:** The lecturer's Build 8 prompt: cancel a paid booking with a refund by the policy (S09), expire unpaid bookings (S10), a waitlist for sold-out tiers (S11), offers of freed seats in order and for a limited time (S12), and a thorough test suite. The prompt also has a debugging exercise (see below). The AI also read the lecturer's public repository for its instruction documents only (README, user stories, Builds 7 to 9). It did not read any solution code from it.
- **What the AI returned:**
  - Backend: a clock that tests can control (`src/lib/clock.js`), the refund rule (`src/domain/refundPolicy.js`), the time settings (`src/domain/timing.js`), `seatService` (every way a seat comes back goes through it), `waitlistService`, the maintenance job (`src/jobs/maintenance.js`), a refund call in the mock payment gateway, a `refund-preview` route, four waitlist routes, five new error codes, new columns on bookings (`createdAt`, `refundCents`, `expiredAt`) and a `waitlist_entries` table, with a migration for old databases. The server runs the job every 30 seconds.
  - Website: a refund amount shown before a paid booking is cancelled, "Join waitlist" on sold-out tiers, offers with a countdown and an Accept button on My tickets, a waitlist section, and "Pay now" for held seats. Accepting an offer opens checkout directly.
  - Tests: `test/build8.test.js` (refund boundaries, then the S09 to S12 cases run on both the in-memory repository and SQLite, including a test that forces two cancels to both read the booking as paid), a SQLite test for old databases, and new website tests.
  - Docs: `api-examples.md`, `architecture.md` and the criteria for S09 to S12 in `user-stories.md`.
  - In the AI's copy 243 tests passed. On our machine `npm test` also showed 243 passing and 0 failing. The AI also ran the website in Chromium at 390px wide (join the waitlist, refund confirmation, offer and countdown, accept, pay) with no page errors and no sideways scrolling. The AI ran 14 mutation checks (it broke the code on purpose to see if a test fails): 13 were caught by a test, and 1 changed nothing that can be observed.
- **Decisions the lecturer's text does not give.** The AI chose these and told us. We have not asked the lecturer.
  - An unpaid booking is held for 10 minutes and an offer for 15 minutes.
  - A paid booking that is cancelled ends as `refunded` when money goes back, and as `cancelled` when the policy gives 0%.
  - One waitlist entry is one seat.
  - An offered seat is held, so it still counts as sold until it is accepted or runs out.
  - Accepting an offer makes an unpaid booking that has the normal hold.
  - The route names (`/refund-preview`, `/api/waitlist`) and the error codes `EVENT_STARTED`, `BOOKING_EXPIRED`, `NOT_SOLD_OUT`, `ALREADY_ON_WAITLIST` and `OFFER_EXPIRED`.
  - The Given/When/Then wording of the S09 to S12 criteria is ours.
- **What was wrong (or "nothing was wrong"):**
  - After the first backend change, 12 older tests failed because they built the booking service without a clock. The AI gave the booking service defaults, and they passed again.
  - Two old tests no longer matched the rules (a paid booking "cannot be cancelled yet"), so one was rewritten and one was removed.
  - On our machine, the first run after the backend parts gave 163 passing and 2 failing, which the AI had said to expect. One of those failures showed a real weakness: that old test used an event dated 5 December 2026, so it passed or failed depending on today's date. The date had passed, so cancelling gave `EVENT_STARTED`. The AI fixed this by giving the website tests a fixed clock and removing that test.
  - One of the AI's mutation checks (breaking the compare-and-set in the in-memory repository) was first missed, because the "two cancels at the same moment" test did not really run at the same moment. The AI added a test that forces both requests to read the booking as paid before either changes it, and it then caught the mutation. The AI also removed a "pay and expire at the same moment" test because it proved nothing.
  - One of the AI's own new website tests was wrong: it expected a third person to be refused the waitlist while a seat was held for someone else. A held seat counts as sold, so joining is correct. The AI fixed the test, not the code.
  - The debugging exercise is not done. The lecturer's repository does not contain the file it refers to, and we have not asked for it yet. We will write that up ourselves once we have it. We have not run the website by hand yet.
- **What we changed:** Nothing in the AI's logic. We ran `npm test` ourselves after the backend parts and after the website part.

## Known limits after Build 8
- The two hold times (10 and 15 minutes) are our choice. An unpaid booking and an offer are checked when someone pays or accepts and by the job every 30 seconds, so an expired one can stay visible for up to 30 seconds.
- If the gateway refund works but saving the booking then fails, the refund is not undone. If two cancels race, the gateway refunds each booking reference once, so the money is not paid twice.
- Joining the waitlist is not blocked after an event has started, and there is no way to leave the waitlist.
- An old database does not get the check on `refundCents`.
- Still open from Build 7: the token is kept in `localStorage`, there is no server-side logout, there is no limit on login attempts, and FORBIDDEN versus NOT_FOUND shows that a booking exists. `node:sqlite` is experimental.
- Staff accounts can be created, but nothing assigns staff to events yet (Build 9).

## Build 9

### Prompt 1: QR check-in, CI, security headers and rate limiting (docs/build-9.md)
- **What we asked:** The lecturer's Build 9 prompt: a signed ticket code (HMAC-SHA256, constant-time compare, only the booking reference and the time it was made in the payload, a secret that is separate and has no default), a QR code on the tickets page, `checkinService`, `POST /api/checkin`, a staff-only `checkin.html`, forged, repeated, cancelled and simultaneous scans handled, security headers, rate limiting, a CI workflow, `docs/security-checklist.md`, `.env.example` and tests. We also asked the AI to check whether the lecturer's repository had the `qr.js` the prompt mentions. The AI listed the file names only and read no solution code. The file is not in that repository.
- **What the AI returned:**
  - Backend: `ticketToken.js`, `ticketService.js`, `checkinService.js`, `rateLimit.js`, `securityHeaders.js`, new error codes (`INVALID_TICKET`, `WRONG_EVENT`, `ALREADY_CHECKED_IN`, `TICKET_CANCELLED`, `TICKET_NOT_PAID`, `RATE_LIMITED`), `checkedInAt` and `checkedInBy` columns with a migration for old databases, `TICKET_SECRET` in the settings, and a check-in that changes `paid` to `checked_in` in one `UPDATE ... WHERE status = 'paid'` in both repositories.
  - Website: a "Show ticket" button on My tickets with the QR picture, the code as text and a Copy button, a staff-only `checkin.html` (choose the event, paste the code), and a "Check-in" link in the header for staff only.
  - `public/js/qr.js`: **our own QR encoder**, written by the AI because the lecturer's file is missing. It draws to an SVG, with no outside package. It was not copied from or based on any lecturer code.
  - Other: `.github/workflows/ci.yml`, `.env.example`, `docs/security-checklist.md`, and updates to `api-examples.md`, `architecture.md` and `user-stories.md`.
  - Tests: `test/build9.test.js` (62 tests, including forged, duplicate, cancelled, wrong role, wrong event, a test that forces two scans to both read the booking as paid, and 20 scans at once, on the in-memory repository and on SQLite), `test/qr.test.js` (12 tests) and 4 new website tests. In the AI's copy 321 tests passed, and on our machine 321 passed after the last part.
- **Decisions the lecturer's text does not give.** The AI chose these and told us. We have not asked the lecturer.
  - Staff choose the event on the check-in page and the server compares it with the ticket (`WRONG_EVENT`). We did not build staff-to-event assignment, so any staff account can check in any event.
  - The code is made when the owner asks for it (`GET /api/bookings/:reference/ticket`, owner only, paid or checked-in bookings) and is not stored.
  - One scan admits the whole booking.
  - Rate limits of 10 logins per 15 minutes and 120 check-ins per minute, per IP address, in memory, with the IP taken from the socket.
  - Check-in by pasting or a USB scanner. No camera scanning.
  - The route name, the error codes and the exact Content-Security-Policy.
  - The Given/When/Then wording of S14, S15 and S16 is ours.
- **How the AI checked the QR code.** A QR code that looks right can still fail to scan, so the AI checked the encoder with OpenCV's decoder. The Reed-Solomon bytes match the worked example in the QR standard ("HELLO WORLD", version 1-M). Decoding with exact corner positions worked on 105 of 105 images. OpenCV's ArUco-based detector read 195 of 195, including real ticket codes at three sizes. A screenshot of the real page, taken in Chromium, decoded to the ticket code.
- **What was wrong (or "nothing was wrong"):**
  - OpenCV's plain detector failed to find 4 of 65 images. The AI did not accept that or ignore it: it decoded the same images with exact corners (all read) and with the ArUco detector (all read), which shows the detector missed them, not that the encoder was wrong.
  - The AI's first run of its mutation checks was invalid: it used a command (`node --test test/`) that cannot start the tests here, so every result said "fail". The AI noticed that every line was the same and ran it again with the right command. The valid run broke the code in 13 ways on purpose: 12 were caught by a test, and 1 changed nothing that can be observed (check-in admitting a cancelled booking, which the atomic update still refuses). A second run on the QR encoder and its drawing code broke 6 things (wrong field polynomial, wrong mask pattern, unmasked format bits, wrong block order, missing dark square, a dropped run in the drawing) and a test caught all 6.
  - In a screenshot of the check-in page the AI saw the event list showing "[object Object]" after the title, because the date helper returns an object. It fixed it with a small function, added a test, and ran the page again: the list now reads "Lagos Tech Meetup · Wednesday 16 December 2026".
  - One test file forgot an import (`qrPath`) and failed until the AI added it.
  - When we pasted Part 9A, the AI's instruction for one edit (`src/db/connection.js`) left out the closing brace of the function. Our first `npm test` showed 4 test files failing with `SyntaxError: Unexpected end of input` (125 tests passed, 4 files failed). The AI sent the whole file again, and the next run showed 243 passing and 0 failing. From then on the AI sends whole files for edited code.
  - When we pasted Part 9F (the website tests), one import line (`qrPath`) was not added to `test/frontend.test.js`. The first run showed `ReferenceError: qrPath is not defined`. We checked the imports with `Select-String`, found 4 of 5 present, added the missing line, and the run then passed.
  - After the pull request was merged, the AI cloned `main` fresh and compared every changed file with its own tested copy. The code and tests were the same and 321 tests passed. Two sentences in the docs had been garbled while we edited them by hand, because the inline code marks in the instruction were lost (`docs/api-examples.md` line 9 and the Data model paragraph in `docs/architecture.md`). We fixed both in a small follow-up pull request that changes documentation only.
  - In the AI's browser check (Chromium at 390px wide) an organizer made an event, an attendee booked and paid, the attendee's ticket QR was shown, staff scanned it (Admit), scanned it again (refused with the time of the first scan) and scanned an edited code (not valid). An attendee saw "Staff accounts only". There was no sideways scrolling, no page error and no Content-Security-Policy error.
  - We have not run the website by hand (in our own browser) for Build 9, and the debugging exercise from Build 8 is still not done.
- **What we changed:** Nothing in the AI's code. We ran `npm test` ourselves after each part.

## Known limits after Build 9
- The ticket code never expires by itself. It works while the booking is paid.
- If someone cancels a paid booking while staff check it in at the same moment, the refund can be paid for a ticket that was admitted, because the gateway refund happens before the status change.
- Rate limit counters are in memory, so they reset when the server restarts and are not shared between servers. Everyone behind one proxy shares one limit, because we read the socket address, not `X-Forwarded-For` (which a client can fake).
- Check-in is by pasting the code or a USB scanner. There is no camera scanning.
- Anyone can sign up as `staff` through the API, and staff are not assigned to events.
- The login token is in `localStorage`, there is no server-side logout, and `FORBIDDEN` versus `NOT_FOUND` shows that a booking exists.
- The times (10 and 15 minutes), the rate limits and the policy numbers are our choice, because the lecturer's text gives none.
- `node:sqlite` is experimental, and an old database has no check on `refundCents`.

## The AI got this wrong (for the demo)
When the AI first ran its mutation checks for Build 9, every line said "fail 1". A quick read suggests that every test was catching a bug. The AI saw the same result on every line and worked out that the command itself could not start the tests, so the whole run was meaningless. It reran with the right command and got the real result (12 of 13 caught, 1 equivalent). The lesson: a check that always says "fail" or always says "pass" proves nothing until it has been seen to give both answers.


