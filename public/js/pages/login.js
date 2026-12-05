// Log in, or create an account. After that the visitor goes back to where they were.
import { ApiError, login, logout, signup } from '../api.js';
import { mountHeader } from '../layout.js';
import { getSession, safeNext } from '../session.js';
import { clearFieldProblems, el, formField, showFieldProblems } from '../ui.js';

mountHeader(document.getElementById('header'), { current: 'login' });
const main = document.getElementById('main');

const nextParam = new URLSearchParams(location.search).get('next');
const next = safeNext(nextParam);

// An organizer who just came to log in goes to their dashboard.
function goNext(user) {
  location.assign(nextParam === null && user.role === 'organizer' ? '/organizer.html' : next);
}

function show(title, nodes) {
  document.title = `${title} · Seatly`;
  main.replaceChildren(...nodes);
  const heading = main.querySelector('h1');
  heading?.setAttribute('tabindex', '-1');
  heading?.focus();
}

function alreadyLoggedIn(session) {
  show('You are logged in', [
    el('div', { class: 'auth' }, [
      el('h1', { class: 'checkout-title', text: 'You are logged in' }),
      el('p', { class: 'lead', text: `Signed in as ${session.user.email}.` }),
      el('div', { class: 'actions' }, [
        el('a', { class: 'btn', href: next, text: 'Continue' }),
        el('button', {
          type: 'button',
          class: 'btn ghost',
          text: 'Log out',
          onclick: () => {
            logout();
            location.reload();
          },
        }),
      ]),
    ]),
  ]);
}

function render(mode) {
  const signingUp = mode === 'signup';
  const title = signingUp ? 'Create an account' : 'Log in';

  const problem = el('div', { class: 'alert', role: 'alert', tabindex: '-1', hidden: true });
  const email = formField({ id: 'email', label: 'Email', type: 'email', autocomplete: 'email' });
  const password = formField({
    id: 'password',
    label: signingUp ? 'Password (at least 8 characters)' : 'Password',
    type: 'password',
    autocomplete: signingUp ? 'new-password' : 'current-password',
  });
  const fields = { email, password };
  const submit = el('button', { type: 'submit', class: 'btn', text: title });

  const choice = (value, name, hint, checked) =>
    el('label', { class: 'tier' }, [
      el('input', { type: 'radio', name: 'role', value, checked }),
      el('span', { class: 'dot', 'aria-hidden': 'true' }),
      el('span', {}, [el('b', { text: name }), el('small', { text: hint })]),
    ]);
  const roles = el('fieldset', { class: 'roles' }, [
    el('legend', { text: 'I want to' }),
    choice('attendee', 'Buy tickets', 'Book and pay for events', true),
    choice('organizer', 'Sell tickets', 'Create events and ticket tiers', false),
  ]);

  async function onSubmit(submitEvent) {
    submitEvent.preventDefault();
    problem.hidden = true;
    clearFieldProblems(fields);

    const problems = {};
    if (!email.input.value.includes('@')) problems.email = 'Enter your email address.';
    if (password.input.value === '') problems.password = 'Enter your password.';
    else if (signingUp && password.input.value.length < 8) problems.password = 'Use at least 8 characters.';
    if (showFieldProblems(fields, problems)) return;

    submit.disabled = true;
    submit.textContent = signingUp ? 'Creating your account…' : 'Logging in…';
    try {
      const credentials = { email: email.input.value.trim(), password: password.input.value };
      const user = signingUp
        ? await signup({ ...credentials, role: main.querySelector('input[name="role"]:checked').value })
        : await login(credentials);
      goNext(user);
    } catch (error) {
      submit.disabled = false;
      submit.textContent = title;
      const known = error instanceof ApiError;
      problem.replaceChildren(
        el('strong', { text: signingUp ? 'We could not create your account.' : 'We could not log you in.' }),
        known ? error.message : 'Something went wrong. Try again.',
      );
      problem.hidden = false;
      problem.focus();
    }
  }

  const switcher = el('button', {
    type: 'button',
    class: 'link-button',
    text: signingUp ? 'I already have an account. Log in' : 'I am new here. Create an account',
    onclick: () => render(signingUp ? 'login' : 'signup'),
  });

  show(title, [
    el('div', { class: 'auth' }, [
      el('h1', { class: 'checkout-title', text: title }),
      problem,
      el('form', { novalidate: true, onsubmit: onSubmit }, [
        email.wrap,
        password.wrap,
        signingUp ? roles : null,
        submit,
      ]),
      switcher,
    ]),
  ]);
}

const session = getSession();
if (session) alreadyLoggedIn(session);
else render('login');