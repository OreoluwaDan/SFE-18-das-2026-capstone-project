// One event: choose tickets, check out with a hold countdown, then a confirmation.
// The page has three views. Only one is on screen at a time.
import { ApiError, cancelBooking, createBooking, getEvent, joinWaitlist, listMyBookings, pay, tokenForCard } from '../api.js';
import { mountHeader } from '../layout.js';
import { poster } from '../poster.js';
import { getSession, redirectToLogin } from '../session.js';
import {
  HOLD_SECONDS,
  el,
  formatClock,
  formatLongDate,
  formatPrice,
  formatTime,
  maxQuantity,
  secondsLeft,
  stockInfo,
  validateCardForm,
} from '../ui.js';


mountHeader(document.getElementById('header'));
const main = document.getElementById('main');
const params = new URLSearchParams(location.search);
const eventId = params.get('id');
// ?pay=REFERENCE opens checkout for a booking that is already held (for example after accepting a waitlist offer).
const payReference = params.get('pay');

const state = { event: null, tierId: null, quantity: 1, booking: null, deadline: 0, timer: null };

const tierOf = (tierId) => state.event.tiers.find((tier) => tier.id === tierId);
const selectedTier = () => (state.tierId ? tierOf(state.tierId) : undefined);
const placeOf = (event) => [event.venue, event.city].filter(Boolean).join(', ');

function stopTimer() {
  clearInterval(state.timer);
  state.timer = null;
}

// Replaces the page content. The heading gets focus so screen readers announce the change.
function show(title, nodes, { moveFocus = true } = {}) {
  stopTimer();
  document.title = `${title} · Seatly`;
  main.replaceChildren(...nodes);
  if (moveFocus) {
    const heading = main.querySelector('h1');
    heading?.setAttribute('tabindex', '-1');
    heading?.focus();
  }
}

function fillAlert(box, title, text) {
  box.replaceChildren(el('strong', { text: title }), text);
  box.hidden = false;
}

const alertBox = () => el('div', { class: 'alert', role: 'alert', tabindex: '-1', hidden: true });

// ---- Messages for a missing or broken event

function showNotice(title, text, moveFocus = false) {
  show(
    title,
    [
      el('div', { class: 'notice' }, [
        el('h1', { text: title }),
        text,
        el('div', {}, [el('a', { class: 'btn', href: '/', text: 'See all events' })]),
      ]),
    ],
    { moveFocus },
  );
}

// ---- View 1: choose tickets

function ensureSelection() {
  const current = selectedTier();
  const tier = current && current.seatsLeft > 0 ? current : state.event.tiers.find((t) => t.seatsLeft > 0);
  state.tierId = tier?.id ?? null;
  state.quantity = tier ? Math.min(Math.max(state.quantity, 1), maxQuantity(tier.seatsLeft)) : 1;
}

function priceRange(tiers) {
  if (tiers.length === 0) return 'No tickets on sale yet';
  const prices = tiers.map((tier) => tier.priceCents);
  const low = Math.min(...prices);
  const high = Math.max(...prices);
  return low === high ? `Tickets ${formatPrice(low)}` : `Tickets from ${formatPrice(low)} to ${formatPrice(high)}`;
}

// Sold-out tiers get a "Join waitlist" button. Joining puts the attendee at the end of the line.
function waitlistBlock(soldOutTiers) {
  if (soldOutTiers.length === 0) return null;
  const rows = soldOutTiers.map((tier) => {
    const result = el('p', { class: 'waitlist-result', role: 'status' });
    const button = el('button', { type: 'button', class: 'btn ghost small', text: 'Join waitlist' });
    button.addEventListener('click', async () => {
      if (getSession() === null) return redirectToLogin();
      button.disabled = true;
      button.textContent = 'Joining…';
      try {
        const entry = await joinWaitlist(tier.id);
        button.remove();
        result.textContent = `You are number ${entry.position} in line. If a seat frees up, it is offered to you in My tickets.`;
      } catch (error) {
        if (error instanceof ApiError && error.code === 'UNAUTHENTICATED') return redirectToLogin();
        if (error instanceof ApiError && error.code === 'ALREADY_ON_WAITLIST') {
          button.remove();
          result.textContent = 'You are already on this waitlist. See My tickets for your place in line.';
          return;
        }
        button.disabled = false;
        button.textContent = 'Join waitlist';
        result.textContent =
          error instanceof ApiError && error.code === 'NOT_SOLD_OUT'
            ? 'Seats just opened up. Reload the page to book them.'
            : error instanceof ApiError
              ? error.message
              : 'Try again.';
      }
    });
    return el('div', { class: 'waitlist-row' }, [
      el('p', {}, [el('b', { text: tier.name }), ' is sold out.']),
      button,
      result,
    ]);
  });
  return el('div', { class: 'waitlist' }, [
    el('h2', { text: 'Waitlist' }),
    el('p', { class: 'note', text: 'If someone cancels, the first person in line is offered the seat for 15 minutes.' }),
    ...rows,
  ]);
}

function showChoose({ message, moveFocus = true } = {}) {
  const { event } = state;
  ensureSelection();

  const messageBox = alertBox();
  const output = el('output', { id: 'quantity', class: 'num' });
  const quantityLabel = el('label', { for: 'quantity' });
  const minus = el('button', { type: 'button', 'aria-label': 'Decrease quantity', text: '−' });
  const plus = el('button', { type: 'button', 'aria-label': 'Increase quantity', text: '+' });
  const total = el('b', { class: 'num' });
  const submit = el('button', { type: 'submit', class: 'btn' });
  const note = el('p', { class: 'note' });

  // Redraws the numbers and buttons that depend on the tier and quantity.
  function update() {
    const tier = selectedTier();
    const max = tier ? maxQuantity(tier.seatsLeft) : 0;
    output.textContent = String(tier ? state.quantity : 0);
    quantityLabel.textContent = tier ? `Quantity · up to ${max}` : 'Quantity';
    minus.disabled = !tier || state.quantity <= 1;
    plus.disabled = !tier || state.quantity >= max;
    total.textContent = formatPrice(tier ? tier.priceCents * state.quantity : 0);
    submit.disabled = !tier;
    const loggedIn = getSession() !== null;
    submit.textContent = tier ? (loggedIn ? 'Continue to checkout' : 'Log in to book') : 'Sold out';
    note.textContent = !tier
      ? 'There are no tickets left for this event.'
      : loggedIn
        ? 'Your seats are held for 10 minutes.'
        : 'You need an account to book. You will come back to this page.';
  }
  const setQuantity = (value) => {
    state.quantity = value;
    update();
  };
  minus.addEventListener('click', () => setQuantity(state.quantity - 1));
  plus.addEventListener('click', () => setQuantity(state.quantity + 1));

  const tierRows = event.tiers.map((tier) => {
    const stock = stockInfo(tier.seatsLeft);
    return el('label', { class: 'tier' }, [
      el('input', {
        type: 'radio',
        name: 'tier',
        value: tier.id,
        checked: tier.id === state.tierId,
        disabled: tier.seatsLeft <= 0,
        onchange: () => {
          state.tierId = tier.id;
          state.quantity = Math.min(state.quantity, maxQuantity(tier.seatsLeft));
          update();
        },
      }),
      el('span', { class: 'dot', 'aria-hidden': 'true' }),
      el('span', {}, [el('b', { text: tier.name }), el('small', { class: stock.level === 'low' && 'low', text: stock.text })]),
      el('span', { class: 'p num', text: formatPrice(tier.priceCents) }),
    ]);
  });

  const form = el(
    'form',
    {
      onsubmit: async (submitEvent) => {
        submitEvent.preventDefault();
        await continueToCheckout(submit);
      },
    },
    [
      el('div', { class: 'panel-in' }, [
        messageBox,
        el('fieldset', {}, [el('legend', { text: 'Choose tickets' }), ...tierRows]),
        el('div', { class: 'qty' }, [quantityLabel, el('div', { class: 'stepper' }, [minus, output, plus])]),
      ]),
      el('div', { class: 'perf' }),
      el('div', { class: 'panel-bottom' }, [
        el('div', { class: 'total' }, [el('span', { text: 'Total' }), total]),
        submit,
        note,
      ]),
    ],
  );

  show(
    event.title,
    [
      el('a', { class: 'back', href: '/', text: '‹ All events' }),
      el('div', { class: 'event' }, [
        el('div', {}, [
          poster(event),
          el('h1', { text: event.title }),
          el('p', { class: 'range num', text: priceRange(event.tiers) }),
          el('dl', { class: 'facts' }, [
            el('div', {}, [
              el('dt', { text: 'When' }),
              el('dd', { text: `${formatLongDate(event.startsAt)}, ${formatTime(event.startsAt)}` }),
            ]),
            el('div', {}, [el('dt', { text: 'Where' }), el('dd', { text: placeOf(event) })]),
          ]),
        ]),
        el('aside', { class: 'panel', 'aria-label': 'Tickets' }, [form, waitlistBlock(event.tiers.filter((tier) => tier.seatsLeft <= 0))]),
      ]),
    ],
    { moveFocus },
  );
  update();
  if (message) {
    fillAlert(messageBox, message.title, message.text);
    messageBox.focus();
  }
}

async function continueToCheckout(button) {
  const tier = selectedTier();
  if (!tier) return;
  if (getSession() === null) return redirectToLogin();
  button.disabled = true;
  button.textContent = 'Holding your seats…';
  try {
    state.booking = await createBooking({ tierId: tier.id, quantity: state.quantity });
    state.deadline = Date.now() + HOLD_SECONDS * 1000;
    showCheckout();
  } catch (error) {
    if (error instanceof ApiError && error.code === 'UNAUTHENTICATED') return redirectToLogin();
    // Seat numbers may have changed, so load the event again before showing the message.
    try {
      state.event = await getEvent(eventId);
    } catch {
      // Keep the numbers we already have.
    }
    const soldOut = error instanceof ApiError && error.code === 'SOLD_OUT';
    showChoose({
      message: soldOut
        ? { title: 'Those seats are gone.', text: 'Someone booked them first. Choose fewer tickets or another tier.' }
        : {
            title: 'We could not hold your seats.',
            text: error instanceof ApiError ? error.message : 'Something went wrong. Try again.',
          },
    });
  }
}

// ---- View 2: checkout

function field({ id, label, placeholder, autocomplete, inputmode, className }) {
  const error = el('p', { class: 'error', id: `${id}-error` });
  const input = el('input', {
    id,
    name: id,
    type: 'text',
    class: className,
    placeholder,
    autocomplete,
    inputmode,
    'aria-describedby': `${id}-error`,
  });
  return { input, error, wrap: el('div', { class: 'field' }, [el('label', { for: id, text: label }), input, error]) };
}

function showCheckout() {
  const { event, booking } = state;
  const tier = tierOf(booking.tierId);
  const price = formatPrice(booking.amountCents);

  const declined = alertBox();
  const name = field({ id: 'card-name', label: 'Name on card', autocomplete: 'cc-name' });
  const number = field({
    id: 'card-number',
    label: 'Card number',
    placeholder: '4242 4242 4242 4242',
    autocomplete: 'cc-number',
    inputmode: 'numeric',
    className: 'num',
  });
  const expiry = field({
    id: 'card-expiry',
    label: 'Expiry',
    placeholder: 'MM / YY',
    autocomplete: 'cc-exp',
    inputmode: 'numeric',
    className: 'num',
  });
  const code = field({
    id: 'card-code',
    label: 'Security code',
    placeholder: '123',
    autocomplete: 'cc-csc',
    inputmode: 'numeric',
    className: 'num',
  });
  const fields = { name, number, expiry, code };
  const payButton = el('button', { type: 'submit', class: 'btn', text: `Pay ${price}` });
  const clock = el('b', { class: 'num', role: 'timer' });
  const status = el('p', { class: 'sr', role: 'status' });

  function clearProblems() {
    declined.hidden = true;
    for (const { input, error } of Object.values(fields)) {
      input.removeAttribute('aria-invalid');
      error.textContent = '';
    }
  }

  async function submitPayment(submitEvent) {
    submitEvent.preventDefault();
    clearProblems();
    const problems = validateCardForm(
      { name: name.input.value, number: number.input.value, expiry: expiry.input.value, code: code.input.value },
      tokenForCard,
    );
    const failed = Object.keys(problems);
    if (failed.length > 0) {
      for (const key of failed) {
        fields[key].input.setAttribute('aria-invalid', 'true');
        fields[key].error.textContent = problems[key];
      }
      fields[failed[0]].input.focus();
      return;
    }

    payButton.disabled = true;
    payButton.textContent = 'Paying…';
    try {
      state.booking = await pay(booking.reference, { paymentToken: tokenForCard(number.input.value) });
      showDone();
    } catch (error) {
      payButton.disabled = false;
      payButton.textContent = `Pay ${price}`;
      if (error instanceof ApiError && error.code === 'UNAUTHENTICATED') return redirectToLogin();
      if (error instanceof ApiError && error.code === 'BOOKING_EXPIRED') {
        stopTimer();
        payButton.disabled = true;
        fillAlert(declined, 'Your hold ended.', 'The seats were released. Go back to choose your tickets again.');
      } else if (error instanceof ApiError && error.code === 'PAYMENT_DECLINED') {
        // The typed values stay, so the attendee can fix the card and pay again.
        fillAlert(declined, 'Card declined', 'Check the card details or use another card, then pay again.');
        number.input.setAttribute('aria-invalid', 'true');
        number.input.focus();
      } else {
        fillAlert(declined, 'Payment did not go through', error instanceof ApiError ? error.message : 'Try again.');
      }
    }
  }

  function tick() {
    const left = secondsLeft(state.deadline, Date.now());
    clock.textContent = formatClock(left);
    if (left === 60) status.textContent = 'One minute left to pay.';
    if (left === 0) holdEnded();
  }

  // Time ran out: free the seats and send the attendee back to choose again.
  function holdEnded() {
    stopTimer();
    payButton.disabled = true;
    cancelBooking(booking.reference).catch(() => {});
    fillAlert(declined, 'Your hold ended.', 'The seats were released. Go back to choose your tickets again.');
    status.textContent = 'Your hold ended.';
  }

  const back = el('button', {
    type: 'button',
    class: 'link-button',
    text: '‹ Back to event',
    onclick: async () => {
      stopTimer();
      await cancelBooking(booking.reference).catch(() => {}); // frees the seats
      try {
        state.event = await getEvent(eventId);
      } catch {
        // Keep the numbers we already have.
      }
      showChoose();
    },
  });

  show(
    'Checkout',
    [
      back,
      el('h1', { class: 'checkout-title', text: 'Checkout' }),
      // The summary and countdown come first, so they are seen first on a phone.
      el('div', { class: 'checkout' }, [
        el('aside', { class: 'panel', 'aria-label': 'Order summary' }, [
          el('div', { class: 'hold' }, [el('span', { text: 'Seats held for' }), clock]),
          el('div', { class: 'perf' }),
          el('div', { class: 'summary' }, [
            el('h2', { text: event.title }),
            el('p', { text: `${formatLongDate(event.startsAt)}, ${formatTime(event.startsAt)} · ${placeOf(event)}` }),
            el('div', { class: 'line' }, [
              el('span', { text: `${booking.quantity} × ${tier.name}` }),
              el('span', { class: 'num', text: price }),
            ]),
          ]),
          el('div', { class: 'perf' }),
          el('div', { class: 'panel-bottom' }, [el('div', { class: 'total' }, [el('span', { text: 'Total' }), el('b', { class: 'num', text: price })])]),
          status,
        ]),
        el('div', { class: 'pay' }, [
          declined,
          el('form', { novalidate: true, onsubmit: submitPayment }, [
            name.wrap,
            number.wrap,
            el('div', { class: 'two' }, [expiry.wrap, code.wrap]),
            payButton,
          ]),
          el('p', {
            class: 'demo',
            text: 'Demo payments only. Card 4242 4242 4242 4242 pays. Card 4000 0000 0000 0002 is declined.',
          }),
        ]),
      ]),
    ],
    { moveFocus: true },
  );
  tick();
  state.timer = setInterval(tick, 1000);
}

// ---- View 3: confirmation

function showDone() {
  const { event, booking } = state;
  const tier = tierOf(booking.tierId);
  const line = (label, value, className) =>
    el('div', { class: 'line' }, [el('span', { text: label }), el('span', { class: className, text: value })]);

  show('Booking confirmed', [
    el('div', { class: 'done' }, [
      el('h1', { text: 'Booking confirmed' }),
      el('p', { text: 'Your tickets are booked. Keep this reference.' }),
      el('div', { class: 'panel static' }, [
        el('div', { class: 'hold' }, [el('span', { text: 'Reference' }), el('b', { class: 'reference num', text: booking.reference })]),
        el('div', { class: 'perf' }),
        el('div', { class: 'summary' }, [
          el('h2', { text: event.title }),
          el('p', { text: `${formatLongDate(event.startsAt)}, ${formatTime(event.startsAt)} · ${placeOf(event)}` }),
          line(`${booking.quantity} × ${tier.name}`, formatPrice(booking.amountCents), 'num'),
          line('Status', 'Paid'),
        ]),
      ]),
        el('div', { class: 'actions' }, [
        el('a', { class: 'btn', href: '/tickets.html', text: 'View my tickets' }),
        el('a', { class: 'btn ghost', href: '/', text: 'Browse more events' }),
      ]),
    ]),
  ]);
}

// ---- Start

// Opened with ?pay=REFERENCE: go straight to checkout for a booking that is already held.
// The hold runs from the moment the booking was made, not from this page load.
async function resumeCheckout() {
  if (getSession() === null) return redirectToLogin();
  try {
    const { bookings } = await listMyBookings();
    const booking = bookings.find(
      (item) => item.reference === payReference && item.status === 'pending' && item.event?.id === eventId,
    );
    if (booking) {
      state.booking = booking;
      const heldSince = booking.createdAt ? Date.parse(booking.createdAt) : Date.now();
      state.deadline = heldSince + HOLD_SECONDS * 1000;
      return showCheckout();
    }
    showChoose({
      message: {
        title: 'That booking is not waiting for payment.',
        text: 'It may be paid already, or cancelled, or its hold may have ended. Check My tickets.',
      },
    });
  } catch (error) {
    if (error instanceof ApiError && error.code === 'UNAUTHENTICATED') return redirectToLogin();
    showChoose({
      message: {
        title: 'We could not open your booking.',
        text: error instanceof ApiError ? error.message : 'Check your connection, then try again.',
      },
    });
  }
}

async function start() {
  if (!eventId) return showNotice('Event not found.', 'The link may be wrong or the event may have been removed.');
  try {
    state.event = await getEvent(eventId);
  } catch (error) {
    if (error instanceof ApiError && error.code === 'NOT_FOUND') {
      return showNotice('Event not found.', 'The link may be wrong or the event may have been removed.');
    }
    return showNotice('This event could not load.', 'Check your connection, then try again.');
  }
  if (payReference) return resumeCheckout();
  showChoose({ moveFocus: false });
}

start();