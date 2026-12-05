# Product Backlog: User Stories

Source: the lecturer's course backlog and Build instructions. S04's acceptance criteria are our own.

## Roles

| Role | Does |
|---|---|
| Organizer | Creates, edits and publishes events and ticket tiers |
| Attendee | Browses, books, pays, cancels and joins waitlists |
| Staff | Checks people in at the door |

## Backlog

| ID | As a... | I want to... | So that... | Priority | Build |
|---|---|---|---|---|---|
| S01 | visitor | sign up and log in | my bookings are private | Must | 7 |
| S02 | organizer | create an event with title, city, venue and date | people can find it | Must | 2 (rules), 4 (API), 7 (screen) |
| S03 | organizer | add ticket tiers with a price and capacity | I can sell different kinds of ticket | Must | 2, 4, 7 |
| S04 | organizer | publish and unpublish an event | I control when it goes public | Must | 2, 4, 7 |
| S05 | attendee | search, filter and sort published events | I can find one I like | Must | 2, 4, 6 |
| S06 | attendee | book a number of tickets from a tier | I get a place | Must | 2, 4, 6 |
| S07 | attendee | pay for a booking (mock payment) | the booking is confirmed | Must | 4, 6 |
| S08 | attendee | be certain the last ticket is sold to only one person | nobody turns up to a full event | Must | 5 |
| S09 | attendee | cancel a booking and get a refund by the policy | I am not stuck if plans change | Must | 8 |
| S10 | attendee | have unpaid bookings expire | seats are not locked forever | Must | 8 |
| S11 | attendee | join a waitlist for a sold-out tier | I can still get a seat if one frees up | Should | 8 |
| S12 | attendee | be offered a freed seat, in order, for a limited time | the process is fair | Should | 8 |
| S13 | attendee | see only my own bookings | my data is private | Must | 7 |
| S14 | staff | scan a ticket's QR code at the door | I can admit the right people | Must | 9 |
| S15 | staff | have forged and repeated scans rejected | nobody gets in twice or with a fake | Must | 9 |
| S16 | team | run automated tests on every push | we notice breakage early | Should | 2 to 9 |

**Stretch:** organizer sales dashboard, per-seat tickets, promo codes, waitlist notifications, partial refunds, organizer cancels the whole event.

## Acceptance criteria

Criteria for the other stories will be added in the Builds that deliver them.

### S02: Create an event
1. **Given** an organizer, **when** they create an event with a title, city, venue and a valid date, **then** the event is saved as a draft with a new id, and it is not on the public list.
2. **Given** a missing title or city, or a date that is not a real date, **when** the organizer creates the event, **then** the request is rejected with `VALIDATION` and nothing is saved.

### S03: Add ticket tiers
1. **Given** a draft event, **when** the organizer adds a tier "General" at 500000 kobo with capacity 100, **then** the tier is saved with 0 sold and 100 seats left.
2. **Given** any event, **when** the price is not a whole number, or the capacity is less than 1, **then** the request is rejected with `VALIDATION`.
3. **Given** an event id that does not exist, **when** the organizer adds a tier, **then** the request is rejected with `NOT_FOUND`.

### S04: Publish and unpublish an event
1. **Given** a draft event with at least one ticket tier, **when** the organizer publishes it, **then** the event becomes published and appears on the public list.
2. **Given** a draft event with no ticket tiers, **when** the organizer tries to publish it, **then** the request is rejected with `INVALID_STATE`, and the event stays a draft that the public cannot see.
3. **Given** a published event, **when** the organizer unpublishes it, **then** the event becomes a draft again and is removed from the public list. It is not deleted.

### S05: Search, filter and sort events
1. **Given** events titled "Lagos Tech Meetup" and "Abuja Jazz Night", **when** the attendee searches for "JAZZ", **then** only Abuja Jazz Night is returned.
2. **Given** events in Lagos and Abuja, **when** the attendee filters by city "lagos", **then** only the Lagos events are returned, whatever the capital letters.
3. **Given** events with different prices, **when** the attendee sets a maximum price and sorts by price, **then** only events whose cheapest tier is within the maximum are returned, cheapest first, and events with no tiers are left out.
4. **Given** two events on the same day, **when** the attendee sorts by date, **then** the earlier one comes first, and the two events on the same day stay in title order.
5. **Given** an event at 5 PM on 5 December, **when** the attendee filters up to the date 2026-12-05, **then** that event is included.
6. **Given** a bad date, a price that is not a whole number, or an unknown sort option, **when** the attendee searches, **then** the request is rejected with `VALIDATION`.
7. **Given** any list of events, **when** it is searched, filtered or sorted, **then** the original list is unchanged.
8. (Build 6, on the screen) **Given** the browse page, **when** the attendee types a search or picks a city, a maximum price or a sort, **then** the list on the screen updates and the address keeps the choices.

### S06: Book tickets
1. **Given** a published event with 3 seats left in General, **when** an attendee books 2, **then** a pending booking is created for 2 seats, priced in whole cents, and 1 seat is left.
2. **Given** 1 seat left, **when** an attendee books 2, **then** the booking is rejected with `SOLD_OUT` and nothing changes.
3. **Given** any tier, **when** the quantity is 0, negative, fractional or more than 10, **then** the request is rejected with `VALIDATION`.
4. (Build 6, on the screen) **Given** a sold-out tier, **when** the attendee views the event, **then** the tier is marked "Sold out" and cannot be booked.
5. (Build 6, on the screen) **Given** a tier with 6 seats left, **when** the attendee picks a quantity, **then** it cannot go above 6, and never above 10.

### S07: Pay for a booking (mock payment)
1. **Given** a pending booking, **when** the attendee pays with a valid mock card, **then** the booking becomes paid and the reference code is shown.
2. **Given** a pending booking, **when** the mock card is declined, **then** the request is rejected with `PAYMENT_DECLINED`, the booking stays pending, and the attendee can try again.
3. **Given** a cancelled booking, **when** someone tries to pay for it, **then** the request is rejected with `INVALID_TRANSITION`.
4. **Given** a booking that is already paid, **when** the attendee pays again, **then** the request is rejected and the card is charged only once.
5. (Build 6, on the screen) **Given** a booking in checkout, **then** a countdown shows how long the seats are held.
6. (Build 6, on the screen) **Given** a declined mock card, **when** the attendee pays, **then** an error is shown, the typed details stay, and the attendee can try again.

### S08: The last ticket is sold to only one person
1. **Given** exactly 1 seat left, **when** 50 attendees try to book it at the same moment, **then** exactly 1 booking succeeds, 49 get `SOLD_OUT`, and seats sold never exceeds capacity.
2. **Given** the database fix is removed, **when** the overselling test runs, **then** the test fails.

### S01: Sign up and log in (criteria from Build 7)
1. **Given** a new email and a password of at least 8 characters, **when** a visitor signs up, **then** an attendee account is created, the password is stored only as a hash, and a signed token is returned.
2. **Given** an email that is already registered, **when** someone signs up with it, **then** the request is rejected with `EMAIL_TAKEN`.
3. **Given** correct credentials, **when** the user logs in, **then** a signed token is returned.
4. **Given** a wrong password or an unknown email, **when** someone logs in, **then** the request is rejected with `INVALID_CREDENTIALS`, and the message is the same for both cases.
5. **Given** a missing, edited or expired token, **when** any protected request is made, **then** it is rejected with `UNAUTHENTICATED`.
6. (Build 7, on the screen) **Given** the login page, **when** a visitor signs up or logs in, **then** they go back to the page they came from, and a wrong password shows an error and lets them try again.

### S13: See only my own bookings (criteria from Build 7)
1. **Given** attendee A has a booking, **when** attendee B asks for it, **then** the request is rejected with `FORBIDDEN`.
2. **Given** an attendee, **when** they ask for the list of bookings, **then** only their own bookings are returned.
3. **Given** organizer A's event, **when** organizer B tries to edit it, **then** the request is rejected with `FORBIDDEN`.
4. **Given** an attendee account, **when** it tries to create an event, **then** the request is rejected with `FORBIDDEN`.
5. (Build 7, on the screen) **Given** a logged-in attendee, **when** they open My tickets, **then** they see only their own bookings.

### S02 to S04 on the organizer screen (Build 7)
1. **Given** a logged-in organizer, **when** they fill in the new event form, **then** a draft is created and appears in their list, and a missing title, city or date shows an error next to the field.
2. **Given** a draft with no tier, **then** the Publish button is disabled and says why.
3. **Given** an organizer, **when** they add a tier with a price in naira and a number of seats, **then** it is saved in whole cents and shown with its sold count.
4. **Given** a draft with a tier, **when** the organizer publishes it, **then** it shows on the browse page, and unpublishing hides it again.

### S16: Automated tests
1. (Build 2) **Given** the project, **when** someone runs `npm test`, **then** every test runs and the command fails if any test fails.
2. (Build 9) **Given** a push to GitHub, **when** the workflow runs, **then** `npm test` runs automatically, and a failing test shows as a failed check.

## Definition of done (every story)

1. The rule works and has at least one test, including an edge case.
2. It is reachable the way a user would reach it (API, and screen where it applies).
3. The AI log has an entry for anything the AI got wrong.
4. It is merged through a pull request.