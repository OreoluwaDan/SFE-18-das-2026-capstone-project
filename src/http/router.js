// Matches a method and a path such as /api/events/:id to a handler.
import { DomainError } from '../domain/errors.js';

export class Router {
  #routes = [];

  add(method, path, handler) {
    this.#routes.push({ method: method.toUpperCase(), parts: path.split('/'), handler });
    return this;
  }

  // Returns { handler, params }, or null if no route matches.
  match(method, path) {
    const requested = path.split('/');
    for (const route of this.#routes) {
      if (route.method !== method.toUpperCase()) continue;
      if (route.parts.length !== requested.length) continue;

      const matches = route.parts.every((part, i) =>
        part.startsWith(':') ? requested[i] !== '' : part === requested[i],
      );
      if (!matches) continue;

      const params = {};
      route.parts.forEach((part, i) => {
        if (part.startsWith(':')) params[part.slice(1)] = decode(requested[i]);
      });
      return { handler: route.handler, params };
    }
    return null;
  }
}

function decode(text) {
  try {
    return decodeURIComponent(text);
  } catch {
    throw new DomainError('VALIDATION', 'The path is not valid');
  }
}