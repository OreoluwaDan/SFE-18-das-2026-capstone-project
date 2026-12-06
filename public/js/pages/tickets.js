// My tickets: the logged-in user's own bookings, seat offers from the waitlist, and the waitlist.
import { ApiError, acceptOffer, cancelBooking, getRefundPreview, getTicket, listMyBookings, listMyWaitlist } from '../api.js';
import { mountHeader } from '../layout.js';
import { encodeQr } from '../qr.js';
import { getSession, redirectToLogin } from '../session.js';
import {
  HOLD_SECONDS,
  describeRefund,
  drawQr,
  el,
  formatClock,
  formatLongDate,
  formatPrice,
  formatTime,
  secondsLeft,
} from '../ui.js';

mountHeader(document.getElementById('header'), { current: 'tickets' });
const main = document.getElementById('main');

const STATUS = {
  paid: 'Paid',
  pending: 'Not paid yet',
  cancelled: 'Cancelled',
  refunded: 'Refunded',
  checked_in: 'Checked in',
};

// Offer countdowns tick once a second. They are stopped whenever the page is redrawn.
let timers = [];
function stopTimers() {
  for (const timer of timers) clearInterval(timer);
  timers = [];
}

const heading = () => el('h1', { class: 'page-title', tabindex: '-1', text: 'My tickets' });
const payUrl = (eventId, reference) =>
  `/event.html?id=${encodeURIComponent(eventId)}&pay=${encodeURIComponent(reference)}`;

function notice(title, text, button) {
  return el('div', { class: 'notice' }, [
    el('strong', { text: title }),
    text,
    el('div', {}, [button]),
  ]);
}

function showProblem(box, title, error) {
  box.replaceChildren(el('strong', { text: title }), error instanceof ApiError ? error.message : 'Try again.');
  box.hidden = false;
  box.focus();
}

// ---- Bookings

// The ticket: the QR code, and the same code as text for a staff member who cannot scan.
function ticketContents(booking, code) {
  let picture = null;
  try {
    picture = drawQr(encodeQr(code).modules, `QR code for booking ${booking.reference}`);
  } catch {
    // Without the picture the text code below still works.
  }
  const field = el('input', {
    class: 'ticket-code',
    type: 'text',
    readonly: true,
    value: code,
    'aria-label': 'Ticket code',
  });
  const copy = el('button', { type: 'button', class: 'btn ghost small', text: 'Copy code' });
  copy.addEventListener('click', async () => {
    try {
      await navigator.clipboard.writeText(code);
      copy.textContent = 'Copied';
    } catch {
      field.select();
      copy.textContent = 'Press copy now';
    }
  });
  return [
    picture,
    el('p', {
      class: 'note',
      text: booking.status === 'checked_in'
        ? 'This ticket was already used at the door.'
        : 'Show this at the door. It works once.',
    }),
    field,
    copy,
  ];
}

function bookingCard(booking, reload) {
  const { event } = booking;
  const where = event ? [event.venue, event.city].filter(Boolean).join(', ') : '';
  const problem = el('div', { class: 'alert', role: 'alert', tabindex: '-1', hidden: true });
  const actions = el('div', { class: 'actions' });

  // Cancelling goes through the server. The page is redrawn when it worked.
  async function sendCancel(button, label) {
    button.disabled = true;
    button.textContent = 'Cancelling…';
    try {
      await cancelBooking(booking.reference);
      await reload();
    } catch (error) {
      if (error instanceof ApiError && error.code === 'UNAUTHENTICATED') return redirectToLogin();
      button.disabled = false;
      button.textContent = label;
      showProblem(problem, 'The booking was not cancelled.', error);
    }
  }

  const notes = [];
  if (booking.status === 'pending') {
    if (booking.createdAt) {
      const payBy = new Date(Date.parse(booking.createdAt) + HOLD_SECONDS * 1000).toISOString();
      notes.push(`Pay by ${formatTime(payBy)} or the seats are released.`);
    }
    const cancel = el('button', {
      type: 'button',
      class: 'btn ghost small',
      text: 'Cancel booking',
      onclick: () => sendCancel(cancel, 'Cancel booking'),
    });
    if (event) actions.append(el('a', { class: 'btn small', href: payUrl(event.id, booking.reference), text: 'Pay now' }));
    actions.append(cancel);
  }

  if (booking.status === 'paid') {
    const cancel = el('button', {
      type: 'button',
      class: 'btn ghost small',
      text: 'Cancel booking',
      onclick: async () => {
        // Ask the server what the refund would be, and show it before anything changes.
        cancel.disabled = true;
        problem.hidden = true;
        try {
          const preview = await getRefundPreview(booking.reference);
          const confirmBox = el('div', { class: 'confirm', role: 'group', 'aria-label': 'Confirm cancellation' }, [
            el('p', { class: 'confirm-text', tabindex: '-1', text: describeRefund(preview) }),
          ]);
          const yes = el('button', { type: 'button', class: 'btn small', text: 'Yes, cancel booking' });
          yes.addEventListener('click', () => sendCancel(yes, 'Yes, cancel booking'));
          const keep = el('button', {
            type: 'button',
            class: 'btn ghost small',
            text: 'Keep booking',
            onclick: () => {
              confirmBox.remove();
              actions.hidden = false;
              cancel.disabled = false;
              cancel.focus();
            },
          });
          confirmBox.append(el('div', { class: 'actions' }, [yes, keep]));
          // The question replaces the Cancel button until they answer.
          actions.hidden = true;
          actions.before(confirmBox);
          confirmBox.querySelector('.confirm-text').focus();
        } catch (error) {
          if (error instanceof ApiError && error.code === 'UNAUTHENTICATED') return redirectToLogin();
          cancel.disabled = false;
          showProblem(problem, 'We could not check your refund.', error);
        }
      },
    });
    actions.append(cancel);
  }

  if (booking.status === 'checked_in' && booking.checkedInAt) {
    notes.push(`Checked in at ${formatTime(booking.checkedInAt)} on ${formatLongDate(booking.checkedInAt)}.`);
  }
  // Paid and used tickets can be shown. The code is fetched when it is asked for.
  let ticketPanel = null;
  if (booking.status === 'paid' || booking.status === 'checked_in') {
    ticketPanel = el('div', { class: 'ticket', hidden: true });
    const toggle = el('button', { type: 'button', class: 'btn small', text: 'Show ticket', 'aria-expanded': 'false' });
    toggle.addEventListener('click', async () => {
      if (!ticketPanel.hidden) {
        ticketPanel.hidden = true;
        toggle.textContent = 'Show ticket';
        toggle.setAttribute('aria-expanded', 'false');
        return;
      }
      toggle.disabled = true;
      problem.hidden = true;
      try {
        const { code } = await getTicket(booking.reference);
        ticketPanel.replaceChildren(...ticketContents(booking, code));
        ticketPanel.hidden = false;
        toggle.textContent = 'Hide ticket';
        toggle.setAttribute('aria-expanded', 'true');
      } catch (error) {
        if (error instanceof ApiError && error.code === 'UNAUTHENTICATED') return redirectToLogin();
        showProblem(problem, 'The ticket did not load.', error);
      } finally {
        toggle.disabled = false;
      }
    });
    actions.prepend(toggle);
  }

  if (booking.status === 'refunded' && booking.refundCents !== undefined) {
    notes.push(`${formatPrice(booking.refundCents)} was refunded to your card.`);
  }
  if (booking.status === 'cancelled' && booking.expiredAt) {
    notes.push('This booking was not paid in time, so the seats were released.');
  }

  return el('article', { class: 'card' }, [
    el('div', { class: 'card-head' }, [
      el('h2', {}, event ? [el('a', { href: `/event.html?id=${encodeURIComponent(event.id)}`, text: event.title })] : 'Event removed'),
      el('span', { class: `status ${booking.status}`, text: STATUS[booking.status] ?? booking.status }),
    ]),
    event
      ? el('p', { class: 'meta', text: `${formatLongDate(event.startsAt)}, ${formatTime(event.startsAt)} · ${where}` })
      : null,
    el('div', { class: 'line' }, [
      el('span', { text: `${booking.quantity} × ${booking.tierName ?? 'Ticket'}` }),
      el('span', { class: 'num', text: formatPrice(booking.amountCents) }),
    ]),
    el('div', { class: 'line' }, [el('span', { text: 'Reference' }), el('b', { class: 'num reference-small', text: booking.reference })]),
    ...notes.map((text) => el('p', { class: 'note', text })),
    ticketPanel,
    problem,
    actions.childElementCount > 0 ? actions : null,
  ]);
}

// ---- Waitlist

const entryTitle = (entry) => (entry.event ? entry.event.title : 'Event removed');
const entryMeta = (entry) =>
  entry.event
    ? `${entry.tierName ?? 'Ticket'} · ${formatLongDate(entry.event.startsAt)}, ${formatTime(entry.event.startsAt)}`
    : '';

// A seat was freed and is held for this person until offerExpiresAt.
function offerCard(entry, reload) {
  const problem = el('div', { class: 'alert', role: 'alert', tabindex: '-1', hidden: true });
  const deadline = Date.parse(entry.offerExpiresAt);
  const clock = el('b', { class: 'num', role: 'timer' });
  const accept = el('button', { type: 'button', class: 'btn small', text: 'Accept the seat' });

  function tick() {
    const left = secondsLeft(deadline, Date.now());
    clock.textContent = formatClock(left);
    if (left === 0) {
      stopTimers();
      accept.disabled = true;
      accept.textContent = 'Offer ended';
      // The server passes the seat on by itself. Reloading shows the new state.
      setTimeout(reload, 1500);
    }
  }

  accept.addEventListener('click', async () => {
    accept.disabled = true;
    accept.textContent = 'Accepting…';
    problem.hidden = true;
    try {
      const booking = await acceptOffer(entry.id);
      // The seat is now an unpaid booking with the normal 10 minute hold. Go straight to paying.
      location.assign(payUrl(entry.event.id, booking.reference));
    } catch (error) {
      if (error instanceof ApiError && error.code === 'UNAUTHENTICATED') return redirectToLogin();
      accept.disabled = false;
      accept.textContent = 'Accept the seat';
      if (error instanceof ApiError && error.code === 'OFFER_EXPIRED') {
        showProblem(problem, 'This offer ran out.', 'The seat went to the next person in line.');
        setTimeout(reload, 2500);
      } else showProblem(problem, 'We could not accept the seat.', error);
    }
  });

  tick();
  timers.push(setInterval(tick, 1000));

  return el('article', { class: 'card offer' }, [
    el('div', { class: 'card-head' }, [
      el('h3', {}, entry.event ? [el('a', { href: `/event.html?id=${encodeURIComponent(entry.event.id)}`, text: entryTitle(entry) })] : entryTitle(entry)),
      el('span', { class: 'status offered', text: 'Seat offered' }),
    ]),
    el('p', { class: 'meta', text: entryMeta(entry) }),
    el('div', { class: 'line' }, [el('span', { text: 'Accept within' }), clock]),
    el('p', { class: 'note', text: 'One seat is held for you. After you accept, you have 10 minutes to pay.' }),
    problem,
    el('div', { class: 'actions' }, [accept]),
  ]);
}

function waitingCard(entry) {
  const expired = entry.status === 'expired';
  return el('article', { class: 'card' }, [
    el('div', { class: 'card-head' }, [
      el('h3', {}, entry.event ? [el('a', { href: `/event.html?id=${encodeURIComponent(entry.event.id)}`, text: entryTitle(entry) })] : entryTitle(entry)),
      el('span', { class: `status ${expired ? 'cancelled' : 'waiting'}`, text: expired ? 'Offer ended' : 'On the waitlist' }),
    ]),
    el('p', { class: 'meta', text: entryMeta(entry) }),
    el('p', {
      class: 'note',
      text: expired
        ? 'You did not accept in time, so the seat went to the next person.'
        : `You are number ${entry.position} in line. If a seat frees up, it is offered to you here for 15 minutes.`,
    }),
  ]);
}

function section(title, cards) {
  return el('section', { class: 'tickets-section' }, [el('h2', { class: 'section-title', text: title }), el('div', { class: 'cards' }, cards)]);
}

// ---- Page

async function load() {
  stopTimers();
  main.replaceChildren(heading(), el('p', { class: 'count', role: 'status', text: 'Loading your tickets…' }));
  try {
    const [{ bookings }, { entries }] = await Promise.all([listMyBookings(), listMyWaitlist()]);
    const offers = entries.filter((entry) => entry.status === 'offered');
    const others = entries.filter((entry) => entry.status === 'waiting' || entry.status === 'expired');

    const parts = [];
    if (offers.length > 0) parts.push(section('Seats offered to you', offers.map((entry) => offerCard(entry, load))));
    if (bookings.length > 0) parts.push(el('div', { class: 'cards' }, bookings.map((booking) => bookingCard(booking, load))));
    if (others.length > 0) parts.push(section('Waitlist', others.map(waitingCard)));
    if (parts.length === 0) {
      parts.push(notice('No tickets yet.', 'When you book an event, it shows up here.', el('a', { class: 'btn', href: '/', text: 'Browse events' })));
    }
    main.replaceChildren(heading(), ...parts);
  } catch (error) {
    if (error instanceof ApiError && error.code === 'UNAUTHENTICATED') return redirectToLogin();
    main.replaceChildren(
      heading(),
      notice(
        'Your tickets could not load.',
        error instanceof ApiError ? error.message : 'Check your connection, then try again.',
        el('button', { type: 'button', class: 'btn', text: 'Try again', onclick: load }),
      ),
    );
  }
}

if (getSession() === null) redirectToLogin();
else load();