// Who is logged in, kept in this browser. The token is saved in localStorage.
// That is simple, but any script on the page could read it, which is one reason
// no page here ever puts data on the page as HTML (see ui.js).
// Storage can be blocked, so every access is wrapped. Then the login only lasts
// until the page is closed.
const STORAGE_KEY = 'seatly-session';

let memory = null;

function validSession(value) {
  return value && typeof value.token === 'string' && value.user && typeof value.user.role === 'string'
    ? value
    : null;
}

// { token, user: { id, email, role } } or null
export function getSession() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    return raw ? validSession(JSON.parse(raw)) : null;
  } catch {
    return memory;
  }
}

export function saveSession(session) {
  memory = session;
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(session));
  } catch {
    // The login still works until the page is closed.
  }
}

export function clearSession() {
  memory = null;
  try {
    localStorage.removeItem(STORAGE_KEY);
  } catch {
    // Nothing to clear.
  }
}

// Only a path on this site is allowed as "where to go after login".
// "//evil.example" and "/\evil.example" would leave the site.
export function safeNext(value) {
  return typeof value === 'string' && /^\/(?![/\\])/.test(value) ? value : '/';
}

export function loginUrl(next) {
  return `/login.html?next=${encodeURIComponent(safeNext(next))}`;
}

// Sends the visitor to the login page and brings them back to this page afterwards.
export function redirectToLogin() {
  location.assign(loginUrl(location.pathname + location.search));
}