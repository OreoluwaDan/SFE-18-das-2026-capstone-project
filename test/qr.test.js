// Tests for our own QR encoder (public/js/qr.js).
// The encoder was also checked outside this project: pictures made from its output were
// read back with OpenCV's QR decoder, for every error-correction level, for versions 1 to
// 10, for real ticket codes and for text with non-English characters. Every one decoded to
// the original text. The fingerprints below were taken from output that decoded that way,
// so a change that breaks the picture changes a fingerprint and fails here.
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { encodeQr, reedSolomonRemainder } from '../public/js/qr.js';
import { signTicket } from '../src/lib/ticketToken.js';

const fingerprint = ({ modules }) =>
  createHash('sha256').update(modules.map((row) => row.map((dark) => (dark ? '1' : '0')).join('')).join('\n')).digest('hex');

const ticket = signTicket(
  { reference: 'K7M2QXWA' },
  { secret: 'ticket-secret-ticket-secret-12345', now: Date.parse('2026-12-06T10:00:00Z') },
);

describe('Reed-Solomon error correction', () => {
  test('matches the worked example in the QR standard (HELLO WORLD, version 1-M)', () => {
    const data = [32, 91, 11, 120, 209, 114, 220, 77, 67, 64, 236, 17, 236, 17, 236, 17];
    assert.deepEqual(reedSolomonRemainder(data, 10), [196, 35, 39, 119, 235, 215, 231, 226, 93, 23]);
  });
});

describe('QR encoder: size and fixed patterns', () => {
  test('the smallest version that fits is used, and the size follows from it', () => {
    assert.equal(encodeQr('HELLO WORLD').version, 1);
    assert.equal(encodeQr('HELLO WORLD').size, 21);
    assert.equal(encodeQr('x'.repeat(20)).version, 2); // 20 bytes does not fit version 1 at level M
    assert.equal(encodeQr(ticket).version, 6);
    assert.equal(encodeQr(ticket).size, 41);
  });

  test('every row has the right length, and the three finder squares and the dark square are there', () => {
    const { size, modules } = encodeQr(ticket);
    assert.equal(modules.length, size);
    for (const row of modules) assert.equal(row.length, size);
    for (const [cx, cy] of [[3, 3], [size - 4, 3], [3, size - 4]]) {
      for (let dy = -3; dy <= 3; dy += 1) {
        for (let dx = -3; dx <= 3; dx += 1) {
          const distance = Math.max(Math.abs(dx), Math.abs(dy));
          assert.equal(modules[cy + dy][cx + dx], distance !== 2, `finder at ${cx},${cy} offset ${dx},${dy}`);
        }
      }
    }
    assert.equal(modules[size - 8][8], true);
  });

  test('the timing patterns alternate between the finder squares', () => {
    const { size, modules } = encodeQr(ticket);
    for (let i = 8; i < size - 8; i += 1) {
      assert.equal(modules[6][i], i % 2 === 0);
      assert.equal(modules[i][6], i % 2 === 0);
    }
  });

  test('the format information is a valid code word that names the level and the mask', () => {
    for (const level of ['L', 'M', 'Q', 'H']) {
      const { size, modules, mask } = encodeQr(ticket, { level });
      let bits = 0;
      // The 15 bits next to the top left finder, in the order the standard reads them.
      const cells = [[8, 0], [8, 1], [8, 2], [8, 3], [8, 4], [8, 5], [8, 7], [8, 8], [7, 8], [5, 8], [4, 8], [3, 8], [2, 8], [1, 8], [0, 8]];
      cells.forEach(([x, y], i) => { if (modules[y][x]) bits |= 1 << i; });
      const decoded = bits ^ 0x5412;
      let remainder = decoded >>> 10;
      for (let i = 0; i < 10; i += 1) remainder = (remainder << 1) ^ ((remainder >>> 9) * 0x537);
      assert.equal(remainder & 0x3ff, decoded & 0x3ff, `format check bits, level ${level}`);
      assert.equal((decoded >>> 13) & 3, { L: 1, M: 0, Q: 3, H: 2 }[level]);
      assert.equal((decoded >>> 10) & 7, mask);
      // The second copy of the format information, along the other two finders, agrees.
      let copy = 0;
      for (let i = 0; i < 8; i += 1) if (modules[8][size - 1 - i]) copy |= 1 << i;
      for (let i = 8; i < 15; i += 1) if (modules[size - 15 + i][8]) copy |= 1 << i;
      assert.equal(copy, bits);
    }
  });
});

describe('QR encoder: fingerprints of output that decoded correctly', () => {
  test('a ticket code at each level', () => {
    const expected = {};
    for (const level of ['L', 'M', 'Q', 'H']) expected[level] = fingerprint(encodeQr(ticket, { level }));
    assert.deepEqual(expected, FINGERPRINTS.ticket);
  });
  test('short text and text with non-English characters', () => {
    assert.equal(fingerprint(encodeQr('HELLO WORLD')), FINGERPRINTS.hello);
    assert.equal(fingerprint(encodeQr('Café ₦5,000 — ticket')), FINGERPRINTS.unicode);
  });
});

describe('QR encoder: other behaviour', () => {
  test('the same text always gives the same picture, and different text gives a different one', () => {
    assert.equal(fingerprint(encodeQr(ticket)), fingerprint(encodeQr(ticket)));
    assert.notEqual(fingerprint(encodeQr(ticket)), fingerprint(encodeQr(`${ticket}x`)));
  });
  test('a higher level needs a bigger picture for the same text', () => {
    assert.ok(encodeQr(ticket, { level: 'H' }).version > encodeQr(ticket, { level: 'L' }).version);
  });
  test('text that is too long, and bad arguments, are refused', () => {
    assert.throws(() => encodeQr('x'.repeat(300)), RangeError);
    assert.throws(() => encodeQr('x', { level: 'Z' }), RangeError);
    assert.throws(() => encodeQr(42), TypeError);
  });
  test('the empty text still makes a picture', () => {
    assert.equal(encodeQr('').version, 1);
  });
  test('every one of the 8 masks gives a picture of the same size', () => {
    for (let mask = 0; mask < 8; mask += 1) assert.equal(encodeQr(ticket, { mask }).size, 41);
  });
});

// Taken from the verified run. See the note at the top of the file.
const FINGERPRINTS = {
  ticket: {
    L: 'fff141e3cdeb3f4e8cea9507f115a3e0f9d36074efe1c1b9cff776a406ab402c',
    M: '0b0fbd4dabe543cdbdbd3dc90b586696878f6cdbc113137b169f927f19b1c46c',
    Q: 'a35ee6c4eab032b9de09ae7c6bee2f6e942f293c7f56905640e3894cc936ea6d',
    H: '56940d99c09695521b436299864a4a9408855fca388f1ff05599f318bbe815fa',
  },
  hello: '2d21897bf5a7ac606d02da07bdd5e7f02a8b90097f12404b1f7d764f18ef618c',
  unicode: '9e9216bdc52263163c92e965c6d5276b8766fa1f5d83962fb3311290fd401a0c',
};