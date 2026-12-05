// Organizer dashboard: create events, add ticket tiers, publish and unpublish.
// The page only shows these controls to organizers. The server checks the role
// and the owner of every change again.
import { ApiError, addTier, createEvent, listMyEvents, publishEvent, unpublishEvent } from '../api.js';
import { mountHeader } from '../layout.js';
import { getSession, redirectToLogin } from '../session.js';
import {
  clearFieldProblems,
  el,
  formField,
  formatLongDate,
  formatPrice,
  formatTime,
  lagosInputToIso,
  nairaToCents,
  showFieldProblems,
} from '../ui.js';

mountHeader(document.getElementById('header'), { current: 'organizer' });
const main = document.getElementById('main');

const session = getSession();
const errorText = (error) => (error instanceof ApiError ? error.message : 'Something went wrong. Try again.');

// A failed request ends here: a lost login goes back to login, anything else is shown in `box`.
function fail(error, box, title) {
  if (error instanceof ApiError && error.code === 'UNAUTHENTICATED') return redirectToLogin();
  box.replaceChildren(el('strong', { text: title }), errorText(error));
  box.hidden = false;
  box.focus();
  return undefined;
}

const alertBox = () => el('div', { class: 'alert', role: 'alert', tabindex: '-1', hidden: true });

// ---- Create an event

const eventsBox = el('div', { class: 'cards' });
const created = el('p', { class: 'success', role: 'status' });
const loading = el('p', { class: 'count', role: 'status', text: 'Loading your events…' });

function createForm() {
  const problem = alertBox();
  const fields = {
    title: formField({ id: 'event-title', label: 'Title', autocomplete: 'off' }),
    city: formField({ id: 'event-city', label: 'City', autocomplete: 'off' }),
    venue: formField({ id: 'event-venue', label: 'Venue (optional)', autocomplete: 'off' }),
    startsAt: formField({ id: 'event-starts', label: 'Starts (Lagos time)', type: 'datetime-local' }),
  };
  const submit = el('button', { type: 'submit', class: 'btn', text: 'Create event' });

  const form = el(
    'form',
    {
      novalidate: true,
      onsubmit: async (submitEvent) => {
        submitEvent.preventDefault();
        problem.hidden = true;
        created.textContent = '';
        clearFieldProblems(fields);

        const startsAt = lagosInputToIso(fields.startsAt.input.value);
        const problems = {};
        if (fields.title.input.value.trim() === '') problems.title = 'Enter a title.';
        if (fields.city.input.value.trim() === '') problems.city = 'Enter a city.';
        if (startsAt === null) problems.startsAt = 'Choose a date and time.';
        if (showFieldProblems(fields, problems)) return;

        submit.disabled = true;
        submit.textContent = 'Creating…';
        try {
          await createEvent({
            title: fields.title.input.value.trim(),
            city: fields.city.input.value.trim(),
            venue: fields.venue.input.value.trim(),
            startsAt,
          });
          form.reset();
          created.textContent = 'Event created as a draft. Add a ticket tier below, then publish it.';
          await loadEvents();
        } catch (error) {
          fail(error, problem, 'The event was not created.');
        } finally {
          submit.disabled = false;
          submit.textContent = 'Create event';
        }
      },
    },
    [
      problem,
      fields.title.wrap,
      el('div', { class: 'two' }, [fields.city.wrap, fields.venue.wrap]),
      fields.startsAt.wrap,
      submit,
    ],
  );
  return el('section', { class: 'card', 'aria-labelledby': 'new-event' }, [
    el('h2', { id: 'new-event', text: 'New event' }),
    form,
  ]);
}

// ---- One event with its tiers

function tierForm(event) {
  const problem = alertBox();
  const fields = {
    name: formField({ id: `tier-name-${event.id}`, label: 'Tier name', autocomplete: 'off' }),
    price: formField({ id: `tier-price-${event.id}`, label: 'Price (₦)', inputmode: 'decimal', autocomplete: 'off' }),
    capacity: formField({ id: `tier-capacity-${event.id}`, label: 'Seats', inputmode: 'numeric', autocomplete: 'off' }),
  };
  const submit = el('button', { type: 'submit', class: 'btn ghost small', text: 'Add tier' });
  const form = el(
    'form',
    {
      novalidate: true,
      class: 'tier-form',
      onsubmit: async (submitEvent) => {
        submitEvent.preventDefault();
        problem.hidden = true;
        clearFieldProblems(fields);

        const priceCents = nairaToCents(fields.price.input.value);
        const capacityText = fields.capacity.input.value.trim();
        const capacity = /^\d{1,6}$/.test(capacityText) ? Number(capacityText) : 0;
        const problems = {};
        if (fields.name.input.value.trim() === '') problems.name = 'Enter a name such as General.';
        if (priceCents === null) problems.price = 'Enter a price such as 5000 or 2500.50. Use 0 for free.';
        if (capacity < 1) problems.capacity = 'Enter a whole number of seats, 1 or more.';
        if (showFieldProblems(fields, problems)) return;

        submit.disabled = true;
        submit.textContent = 'Adding…';
        try {
          await addTier(event.id, { name: fields.name.input.value.trim(), priceCents, capacity });
          await loadEvents();
        } catch (error) {
          submit.disabled = false;
          submit.textContent = 'Add tier';
          fail(error, problem, 'The tier was not added.');
        }
      },
    },
    [problem, el('div', { class: 'three' }, [fields.name.wrap, fields.price.wrap, fields.capacity.wrap]), submit],
  );
  return form;
}

function eventCard(event) {
  const published = event.status === 'published';
  const problem = alertBox();
  const hintId = `hint-${event.id}`;
  const needsTier = !published && event.tiers.length === 0;

  const toggle = el('button', {
    type: 'button',
    class: 'btn small',
    text: published ? 'Unpublish' : 'Publish',
    disabled: needsTier,
    'aria-describedby': needsTier ? hintId : false,
    onclick: async () => {
      toggle.disabled = true;
      toggle.textContent = published ? 'Unpublishing…' : 'Publishing…';
      try {
        await (published ? unpublishEvent : publishEvent)(event.id);
        await loadEvents();
      } catch (error) {
        toggle.disabled = false;
        toggle.textContent = published ? 'Unpublish' : 'Publish';
        fail(error, problem, published ? 'The event was not unpublished.' : 'The event was not published.');
      }
    },
  });

  const tiers =
    event.tiers.length === 0
      ? el('p', { class: 'note', text: 'No ticket tiers yet.' })
      : el(
          'ul',
          { class: 'tiers' },
          event.tiers.map((tier) =>
            el('li', { class: 'line' }, [
              el('span', { text: tier.name }),
              el('span', { class: 'num', text: `${formatPrice(tier.priceCents)} · ${tier.sold} of ${tier.capacity} sold` }),
            ]),
          ),
        );

  return el('article', { class: 'card' }, [
    el('div', { class: 'card-head' }, [
      el('h3', {}, [
        published
          ? el('a', { href: `/event.html?id=${encodeURIComponent(event.id)}`, text: event.title })
          : event.title,
      ]),
      el('span', { class: `status ${event.status}`, text: published ? 'Published' : 'Draft' }),
    ]),
    el('p', {
      class: 'meta',
      text: `${formatLongDate(event.startsAt)}, ${formatTime(event.startsAt)} · ${[event.venue, event.city].filter(Boolean).join(', ')}`,
    }),
    tiers,
    tierForm(event),
    problem,
    el('div', { class: 'actions' }, [toggle]),
    needsTier ? el('p', { class: 'note', id: hintId, text: 'Add a ticket tier before you publish.' }) : null,
  ]);
}

// ---- The list

async function loadEvents() {
  loading.textContent = 'Loading your events…';
  try {
    const { events } = await listMyEvents();
    eventsBox.replaceChildren(
      ...(events.length === 0
        ? [el('div', { class: 'notice' }, [el('strong', { text: 'No events yet.' }), 'Create your first event above.'])]
        : events.map(eventCard)),
    );
    loading.textContent = '';
  } catch (error) {
    if (error instanceof ApiError && error.code === 'UNAUTHENTICATED') return redirectToLogin();
    loading.textContent = '';
    eventsBox.replaceChildren(
      el('div', { class: 'notice' }, [
        el('strong', { text: 'Your events could not load.' }),
        errorText(error),
        el('div', {}, [el('button', { type: 'button', class: 'btn', text: 'Try again', onclick: loadEvents })]),
      ]),
    );
  }
  return undefined;
}

if (session === null) {
  redirectToLogin();
} else if (session.user.role !== 'organizer') {
  main.replaceChildren(
    el('div', { class: 'notice' }, [
      el('h1', { text: 'Organizer accounts only' }),
      'You are logged in as an attendee. Create an organizer account to sell tickets.',
      el('div', {}, [el('a', { class: 'btn', href: '/', text: 'See all events' })]),
    ]),
  );
} else {
  main.replaceChildren(
    el('h1', { class: 'page-title', tabindex: '-1', text: 'Your events' }),
    createForm(),
    created,
    loading,
    eventsBox,
  );
  loadEvents();
}