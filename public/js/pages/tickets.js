// My tickets: the logged-in user's own bookings.
import { ApiError, cancelBooking, listMyBookings } from '../api.js';
import { mountHeader } from '../layout.js';
import { getSession, redirectToLogin } from '../session.js';
import { el, formatLongDate, formatPrice, formatTime } from '../ui.js';

mountHeader(document.getElementById('header'), { current: 'tickets' });
const main = document.getElementById('main');

const STATUS = {
  paid: 'Paid',
  pending: 'Not paid yet',
  cancelled: 'Cancelled',
  refunded: 'Refunded',
  checked_in: 'Checked in',
};

function notice(title, text, button) {
  return el('div', { class: 'notice' }, [
    el('strong', { text: title }),
    text,
    el('div', {}, [button]),
  ]);
}

function bookingCard(booking, reload) {
  const { event } = booking;
  const where = event ? [event.venue, event.city].filter(Boolean).join(', ') : '';
  const problem = el('div', { class: 'alert', role: 'alert', tabindex: '-1', hidden: true });

  const actions = [];
  if (booking.status === 'pending') {
    const cancel = el('button', {
      type: 'button',
      class: 'btn ghost small',
      text: 'Cancel booking',
      onclick: async () => {
        cancel.disabled = true;
        cancel.textContent = 'Cancelling…';
        try {
          await cancelBooking(booking.reference);
          await reload();
        } catch (error) {
          if (error instanceof ApiError && error.code === 'UNAUTHENTICATED') return redirectToLogin();
          cancel.disabled = false;
          cancel.textContent = 'Cancel booking';
          problem.replaceChildren(
            el('strong', { text: 'The booking was not cancelled.' }),
            error instanceof ApiError ? error.message : 'Try again.',
          );
          problem.hidden = false;
          problem.focus();
        }
      },
    });
    actions.push(
      el('p', { class: 'note', text: 'This booking is not paid. Its seats stay held until you cancel it.' }),
      cancel,
    );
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
    problem,
    ...actions,
  ]);
}

async function load() {
  main.replaceChildren(
    el('h1', { class: 'page-title', tabindex: '-1', text: 'My tickets' }),
    el('p', { class: 'count', role: 'status', text: 'Loading your tickets…' }),
  );
  try {
    const { bookings } = await listMyBookings();
    const body =
      bookings.length === 0
        ? notice('No tickets yet.', 'When you book an event, it shows up here.', el('a', { class: 'btn', href: '/', text: 'Browse events' }))
        : el('div', { class: 'cards' }, bookings.map((booking) => bookingCard(booking, load)));
    main.replaceChildren(el('h1', { class: 'page-title', tabindex: '-1', text: 'My tickets' }), body);
  } catch (error) {
    if (error instanceof ApiError && error.code === 'UNAUTHENTICATED') return redirectToLogin();
    main.replaceChildren(
      el('h1', { class: 'page-title', tabindex: '-1', text: 'My tickets' }),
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