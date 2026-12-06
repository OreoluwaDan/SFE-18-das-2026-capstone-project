// Check-in: staff choose the event they are standing at, then paste or type the code from
// a ticket (a USB scanner types it for them). The server decides. This page only shows
// the answer. Staff accounts only.
import { ApiError, checkIn, listEvents } from '../api.js';
import { mountHeader } from '../layout.js';
import { getSession, redirectToLogin } from '../session.js';
import { checkinOption, checkinProblem, el, formatTime } from '../ui.js';

mountHeader(document.getElementById('header'), { current: 'checkin' });
const main = document.getElementById('main');
const session = getSession();

const heading = () => el('h1', { class: 'page-title', tabindex: '-1', text: 'Check-in' });

function notice(title, text, button) {
  return el('div', { class: 'notice' }, [el('strong', { text: title }), text, el('div', {}, [button])]);
}

function showForm(events) {
  const select = el('select', { id: 'event', name: 'event' }, events.map((event) =>
    el('option', { value: event.id, text: checkinOption(event) })));
  const code = el('input', {
    id: 'code',
    name: 'code',
    type: 'text',
    autocomplete: 'off',
    autocapitalize: 'off',
    spellcheck: 'false',
    inputmode: 'text',
    'aria-describedby': 'code-hint',
  });
  const button = el('button', { type: 'submit', class: 'btn', text: 'Check in' });
  const result = el('div', { class: 'result', role: 'status', tabindex: '-1', hidden: true });

  function show(kind, title, lines) {
    result.className = `result ${kind}`;
    result.replaceChildren(el('strong', { class: 'result-title', text: title }), ...lines.map((line) => el('p', { text: line })));
    result.hidden = false;
    // A refusal is announced right away. A success is announced politely.
    result.setAttribute('role', kind === 'bad' ? 'alert' : 'status');
  }

  const form = el('form', { class: 'checkin-form', novalidate: true }, [
    el('div', { class: 'field' }, [el('label', { for: 'event', text: 'Event' }), select]),
    el('div', { class: 'field' }, [
      el('label', { for: 'code', text: 'Ticket code' }),
      code,
      el('p', { id: 'code-hint', class: 'hint', text: 'Paste the code from the ticket, or scan it with a USB scanner.' }),
    ]),
    button,
    result,
  ]);

  form.addEventListener('submit', async (submitEvent) => {
    submitEvent.preventDefault();
    const text = code.value.trim();
    if (text === '') {
      show('bad', 'Enter a code', ['Paste the code from the ticket first.']);
      code.focus();
      return;
    }
    button.disabled = true;
    button.textContent = 'Checking…';
    try {
      const admitted = await checkIn({ code: text, eventId: select.value });
      show('good', 'Admit', [
        `${admitted.quantity} × ${admitted.tierName}`,
        `${admitted.eventTitle}. Checked in at ${formatTime(admitted.checkedInAt)}.`,
        `Booking ${admitted.reference}`,
      ]);
    } catch (error) {
      if (error instanceof ApiError && error.code === 'UNAUTHENTICATED') return redirectToLogin();
      const problem = error instanceof ApiError
        ? checkinProblem(error)
        : { title: 'Could not check in', text: 'Try again.' };
      show('bad', problem.title, [problem.text]);
    } finally {
      button.disabled = false;
      button.textContent = 'Check in';
      // Ready for the next person.
      code.value = '';
      code.focus();
    }
  });
  return form;
}

async function load() {
  main.replaceChildren(heading(), el('p', { class: 'count', role: 'status', text: 'Loading events…' }));
  try {
    const { events } = await listEvents({ sort: 'date' });
    if (events.length === 0) {
      main.replaceChildren(heading(), notice('No events are published.', 'There is nothing to check in yet.', el('a', { class: 'btn', href: '/', text: 'Back to events' })));
      return;
    }
    main.replaceChildren(heading(), showForm(events));
    document.getElementById('code').focus();
  } catch (error) {
    main.replaceChildren(
      heading(),
      notice(
        'Events could not load.',
        error instanceof ApiError ? error.message : 'Check your connection, then try again.',
        el('button', { type: 'button', class: 'btn', text: 'Try again', onclick: load }),
      ),
    );
  }
}

if (session === null) {
  redirectToLogin();
} else if (session.user.role !== 'staff') {
  main.replaceChildren(notice('Staff accounts only', `You are logged in as ${session.user.role === 'organizer' ? 'an organizer' : 'an attendee'}. Only staff can check people in.`, el('a', { class: 'btn', href: '/', text: 'See all events' })));
} else {
  load();
}