// Who is asking, and are they allowed. Used by the routes.
import { DomainError } from '../domain/errors.js';

const BEARER = /^Bearer ([^\s]+)$/i;

// verify(token) returns the token's payload or throws UNAUTHENTICATED.
export function createGuards({ repository, verify }) {
  return {
    // Returns { id, email, role } for the signed-in user, or throws UNAUTHENTICATED.
    // The user is loaded again from the database, so the role is never taken from
    // the page or from the token alone.
    async requireUser(headers) {
      const header = headers.authorization;
      const match = typeof header === 'string' ? BEARER.exec(header.trim()) : null;
      if (!match) throw new DomainError('UNAUTHENTICATED', 'Log in to continue');

      const payload = verify(match[1]);
      const user = typeof payload.sub === 'string' ? await repository.findUserById(payload.sub) : undefined;
      if (!user) throw new DomainError('UNAUTHENTICATED', 'Log in to continue');
      return { id: user.id, email: user.email, role: user.role };
    },
  };
}

export function requireRole(user, ...roles) {
  if (!roles.includes(user.role)) {
    throw new DomainError('FORBIDDEN', `Only ${roles.join(' or ')} accounts can do this`);
  }
  return user;
}