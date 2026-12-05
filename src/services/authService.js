// Signup and login. The password is only ever hashed, never stored or returned.
import { DomainError } from '../domain/errors.js';
import { newId } from '../domain/ids.js';
import { normalizeEmail, requireObject, validateSignup } from '../domain/validation.js';
import { hashPassword, verifyPassword } from '../lib/password.js';

const publicUser = ({ id, email, role }) => ({ id, email, role });

// issueToken(user) makes a signed token. It is passed in, so this file never sees the secret.
export function createAuthService({ repository, issueToken }) {
  const emailTaken = () => new DomainError('EMAIL_TAKEN', 'That email is already registered');

  // Used when the email is unknown, so that case takes as long as a wrong password.
  let decoyHash;
  const decoy = async () => (decoyHash ??= await hashPassword('not-a-real-password'));

  return {
    async signup(input) {
      const { email, password, role } = validateSignup(input);
      if (await repository.findUserByEmail(email)) throw emailTaken();

      const user = { id: newId(), email, role, passwordHash: await hashPassword(password) };
      try {
        await repository.insertUser(user);
      } catch (error) {
        // Two signups with the same email at the same moment: the database refuses the second.
        if (await repository.findUserByEmail(email)) throw emailTaken();
        throw error;
      }
      return { token: issueToken(user), user: publicUser(user) };
    },

    async login(input) {
      const { email, password } = requireObject(input);
      if (typeof password !== 'string') {
        throw new DomainError('VALIDATION', 'email and password are required');
      }
      const user = await repository.findUserByEmail(normalizeEmail(email));
      const matches = await verifyPassword(password, user?.passwordHash ?? (await decoy()));
      // The same error and message for a wrong password and an unknown email.
      if (!user || !matches) {
        throw new DomainError('INVALID_CREDENTIALS', 'The email or password is wrong');
      }
      return { token: issueToken(user), user: publicUser(user) };
    },
  };
}