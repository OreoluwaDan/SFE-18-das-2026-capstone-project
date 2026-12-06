// The header, the same on every page, and the light/dark theme switch.
import { logout } from './api.js';
import { getSession } from './session.js';
import { el, svg } from './ui.js';

const STORAGE_KEY = 'seatly-theme';

function systemTheme() {
  return window.matchMedia?.('(prefers-color-scheme: light)').matches ? 'light' : 'dark';
}

// Storage can be blocked or empty, so every access is wrapped.
function savedTheme() {
  try {
    const value = localStorage.getItem(STORAGE_KEY);
    return value === 'light' || value === 'dark' ? value : null;
  } catch {
    return null;
  }
}

export function initTheme() {
  document.documentElement.dataset.theme = savedTheme() ?? systemTheme();
}

function chooseTheme(theme) {
  document.documentElement.dataset.theme = theme;
  try {
    localStorage.setItem(STORAGE_KEY, theme);
  } catch {
    // The choice still works for this visit.
  }
}

const icon = (className, children) =>
  svg(
    'svg',
    {
      class: className,
      width: 20,
      height: 20,
      viewBox: '0 0 24 24',
      fill: 'none',
      stroke: 'currentColor',
      'stroke-width': 2,
      'stroke-linecap': 'round',
      'stroke-linejoin': 'round',
      'aria-hidden': 'true',
      focusable: 'false',
    },
    children,
  );

function themeButton() {
  const button = el('button', { type: 'button', class: 'theme-toggle' }, [
    icon('sun', [
      svg('circle', { cx: 12, cy: 12, r: 4 }),
      svg('path', {
        d: 'M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4',
      }),
    ]),
    icon('moon', [svg('path', { d: 'M21 12.8A9 9 0 1 1 11.2 3 7 7 0 0 0 21 12.8z' })]),
  ]);
  const label = () =>
    button.setAttribute(
      'aria-label',
      document.documentElement.dataset.theme === 'dark' ? 'Switch to light theme' : 'Switch to dark theme',
    );
  button.addEventListener('click', () => {
    chooseTheme(document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark');
    label();
  });
  label();
  return button;
}

function navLink(href, text, key, current, extraClass = '') {
  return el(
    'a',
    { class: `nav-link ${extraClass}`.trim(), href, 'aria-current': current === key ? 'page' : false },
    text,
  );
}

// What the header shows depends on the login kept in this browser. It only decides
// which links to show. The server checks every request again.
function accountLinks(current) {
  const session = getSession();
  if (!session) return [navLink('/login.html', 'Log in', 'login', current)];
  const links = [navLink('/tickets.html', 'My tickets', 'tickets', current)];
  if (session.user.role === 'organizer') links.push(navLink('/organizer.html', 'Organizer', 'organizer', current));
  if (session.user.role === 'staff') links.push(navLink('/checkin.html', 'Check-in', 'checkin', current));
  links.push(
    el('button', {
      type: 'button',
      class: 'nav-link nav-button',
      text: 'Log out',
      onclick: () => {
        logout();
        location.assign('/');
      },
    }),
  );
  return links;
}

// Call once per page. `current` is 'events', 'tickets', 'organizer' or 'login'.
export function mountHeader(container, { current } = {}) {
  initTheme();
  container.replaceChildren(
    el('header', { class: 'site-header' }, [
      el('div', { class: 'wrap bar' }, [
        el('a', { class: 'logo', href: '/' }, [el('i', { 'aria-hidden': 'true' }), 'Seatly']),
        el('nav', { class: 'bar-right', 'aria-label': 'Main' }, [
          // On a phone the logo already goes to the events, so this link is hidden there.
          navLink('/', 'Events', 'events', current, 'nav-events'),
          ...accountLinks(current),
          themeButton(),
        ]),
      ]),
    ]),
  );
}