import { DomainError } from '../domain/errors.js';

// Until Build 7 the caller just says who they are. This is NOT secure login.
export function requireUserId(userId) {
  if (typeof userId !== 'string' || userId.trim() === '') {
    throw new DomainError('UNAUTHENTICATED', 'The x-user-id header is required');
  }
  return userId.trim();
}