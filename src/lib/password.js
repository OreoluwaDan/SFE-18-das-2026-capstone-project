// Password hashing with scrypt from node:crypto. A password is never stored.
// Each password gets its own random salt, so two people with the same password
// get different hashes. The stored text is:
//   scrypt$N$r$p$salt$hash   (salt and hash in base64)
import { randomBytes, scrypt, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';

const scryptAsync = promisify(scrypt);

const COST = { N: 16384, r: 8, p: 1 };
const KEY_LENGTH = 64;
const SALT_LENGTH = 16;

export async function hashPassword(password) {
  const salt = randomBytes(SALT_LENGTH);
  const key = await scryptAsync(password, salt, KEY_LENGTH, COST);
  const { N, r, p } = COST;
  return `scrypt$${N}$${r}$${p}$${salt.toString('base64')}$${key.toString('base64')}`;
}

// true only if the password matches. Anything wrong with the stored text is false.
export async function verifyPassword(password, stored) {
  try {
    const parts = typeof stored === 'string' ? stored.split('$') : [];
    if (parts.length !== 6 || parts[0] !== 'scrypt') return false;
    const [N, r, p] = parts.slice(1, 4).map(Number);
    const salt = Buffer.from(parts[4], 'base64');
    const expected = Buffer.from(parts[5], 'base64');
    if (salt.length === 0 || expected.length === 0) return false;
    const actual = await scryptAsync(password, salt, expected.length, { N, r, p });
    // Constant-time comparison: it takes the same time wherever the texts differ.
    return timingSafeEqual(actual, expected);
  } catch {
    return false;
  }
}