// Browse page: search, city filter, maximum price and sort.
import { listEvents } from '../api.js';
import { mountHeader } from '../layout.js';
import { poster } from '../poster.js';
import { el, formatPrice, formatShortDate, formatTime, stockInfo } from '../ui.js';

const SORTS = [
  ['date', 'Soonest first'],
  ['price', 'Price: low to high'],
  ['availability', 'Most seats left'],
];
const PRICE_LIMITS = [300000, 500000, 1000000, 2000000]; // whole cents

// The filters live in the address, so the back button from an event keeps them.
const params = new URLSearchParams(location.search);
const state = {
  q: params.get('q') ?? '',
  city: params.get('city') ?? '',
  maxPriceCents: PRICE_LIMITS.includes(Number(params.get('max'))) ? Number(params.get('max')) : null,
  sort: SORTS.some(([value]) => value === params.get('sort')) ? params.get('sort') : 'date',
};

mountHeader(document.getElementById('header'), { current: 'events' });
const content = document.getElementById('content');

const searchInput = el('input', {
  id: 'search',
  class: 'search',
  type: 'search',
  placeholder: 'Search events or venues',
  autocomplete: 'off',
  value: state.q,
});
const count = el('p', { class: 'count', role: 'status' });
const list = el('div', { class: 'list' });
const chips = el('div', { class: 'tools', role: 'group', 'aria-label': 'Filters' });
let cityButtons = [];
let priceSelect;
let sortSelect;

function pickControl(label, id, options, selected, onchange) {
  const select = el(
    'select',
    { id, onchange: (event) => onchange(event.target.value) },
    options.map(([value, text]) => el('option', { value, text, selected: String(value) === String(selected) })),
  );
  return [el('label', { class: 'chip pick', for: id }, [el('span', { text: label }), select]), select];
}

function buildControls(cities) {
  if (!cities.includes(state.city)) state.city = '';

  const cityChip = (name, city) => {
    const button = el('button', {
      type: 'button',
      class: 'chip',
      text: name,
      onclick: () => {
        state.city = city;
        syncControls();
        refresh();
      },
    });
    cityButtons.push([city, button]);
    return button;
  };

  const [priceLabel, price] = pickControl(
    'Max price',
    'max-price',
    [['', 'Any price'], ...PRICE_LIMITS.map((cents) => [cents, formatPrice(cents)])],
    state.maxPriceCents ?? '',
    (value) => {
      state.maxPriceCents = value === '' ? null : Number(value);
      refresh();
    },
  );
  const [sortLabel, sort] = pickControl('Sort', 'sort', SORTS, state.sort, (value) => {
    state.sort = value;
    refresh();
  });
  priceSelect = price;
  sortSelect = sort;
  priceLabel.classList.add('spread');

  const cityRow = el('div', { class: 'cities' }, [cityChip('All cities', ''), ...cities.map((city) => cityChip(city, city))]);
  chips.replaceChildren(cityRow, priceLabel, sortLabel);
  searchInput.addEventListener('input', () => {
    state.q = searchInput.value;
    refresh();
  });
  content.replaceChildren(
    chips,
    el('label', { class: 'sr', for: 'search', text: 'Search events or venues' }),
    searchInput,
    count,
    list,
  );
  syncControls();
}

// Makes the controls show what `state` says.
function syncControls() {
  for (const [city, button] of cityButtons) {
    button.setAttribute('aria-pressed', String(city === state.city));
  }
  searchInput.value = state.q;
  priceSelect.value = state.maxPriceCents === null ? '' : String(state.maxPriceCents);
  sortSelect.value = state.sort;
}

function eventRow(event) {
  const day = formatShortDate(event.startsAt);
  const stock = stockInfo(event.seatsLeft);
  const where = [event.venue, event.city].filter(Boolean).join(', ');
  return el(
    'a',
    { class: stock.level === 'out' ? 'row out' : 'row', href: `/event.html?id=${encodeURIComponent(event.id)}` },
    [
      poster(event),
      el('div', { class: 'date num' }, [el('b', { text: day.day }), el('span', { text: `${day.weekday} · ${day.month}` })]),
      el('div', {}, [
        el('h2', { text: event.title }),
        el('p', { text: `${where} · ${formatTime(event.startsAt)}` }),
      ]),
      el('div', { class: `stock ${stock.level}`, text: stock.text }),
      el('div', { class: 'price num' }, [
        event.minPriceCents === null ? null : el('small', { text: 'from' }),
        event.minPriceCents === null ? '' : formatPrice(event.minPriceCents),
      ]),
    ],
  );
}

function clearFilters() {
  state.q = '';
  state.city = '';
  state.maxPriceCents = null;
  state.sort = 'date';
  syncControls();
  refresh();
}

function showEvents(events) {
  count.textContent = `${events.length} ${events.length === 1 ? 'event' : 'events'}`;
  if (events.length > 0) {
    list.replaceChildren(...events.map(eventRow));
    return;
  }
  list.replaceChildren(
    el('div', { class: 'notice' }, [
      el('strong', { text: 'No events match.' }),
      'Try a different search, or remove a filter.',
      el('div', {}, [el('button', { type: 'button', class: 'btn', text: 'Clear filters', onclick: clearFilters })]),
    ]),
  );
}

function showError(retry) {
  count.textContent = '';
  list.replaceChildren(
    el('div', { class: 'notice' }, [
      el('strong', { text: 'Events could not load.' }),
      'Check your connection, then try again.',
      el('div', {}, [el('button', { type: 'button', class: 'btn', text: 'Try again', onclick: retry })]),
    ]),
  );
}

function updateAddress() {
  const next = new URLSearchParams();
  if (state.q) next.set('q', state.q);
  if (state.city) next.set('city', state.city);
  if (state.maxPriceCents !== null) next.set('max', String(state.maxPriceCents));
  if (state.sort !== 'date') next.set('sort', state.sort);
  const text = next.toString();
  history.replaceState(null, '', text ? `?${text}` : location.pathname);
}

let latestRequest = 0;
async function refresh() {
  const request = (latestRequest += 1);
  try {
    const { events } = await listEvents({
      q: state.q,
      city: state.city,
      maxPriceCents: state.maxPriceCents ?? undefined,
      sort: state.sort,
    });
    if (request !== latestRequest) return; // a newer search has started
    showEvents(events);
    updateAddress();
  } catch {
    if (request === latestRequest) showError(refresh);
  }
}

async function start() {
  content.replaceChildren(el('p', { class: 'count', role: 'status', text: 'Loading events…' }));
  try {
    const { events } = await listEvents(); // learn which cities exist
    const cities = [...new Set(events.map((event) => event.city))].sort((a, b) => a.localeCompare(b));
    buildControls(cities);
    await refresh();
  } catch {
    content.replaceChildren(list);
    showError(start);
  }
}

start();