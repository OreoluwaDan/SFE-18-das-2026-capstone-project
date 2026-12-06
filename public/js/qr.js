// A small QR code encoder. Text goes in, a grid of dark and light squares comes out.
// It is our own file: the course's vendored qr.js was not in the repository, so this was
// written from the QR standard (ISO/IEC 18004) and public descriptions of how it works.
// It only does what Seatly needs: byte mode (any text, as UTF-8), versions 1 to 10 and
// the four error-correction levels. It has no dependencies and does not touch the page.
//
//   const { size, modules } = encodeQr('some text');   // modules[y][x] is true when dark
//
// The picture is drawn elsewhere (see drawQr in ui.js).

const MAX_VERSION = 10;

// Error-correction codewords in each block, and the number of blocks, by level then version.
// Index 0 is unused so that the version number is the index. Values are from the standard.
const LEVELS = { L: 0, M: 1, Q: 2, H: 3 };
const FORMAT_BITS = { L: 1, M: 0, Q: 3, H: 2 };
const ECC_PER_BLOCK = {
  L: [0, 7, 10, 15, 20, 26, 18, 20, 24, 30, 18],
  M: [0, 10, 16, 26, 18, 24, 16, 18, 22, 22, 26],
  Q: [0, 13, 22, 18, 26, 18, 24, 18, 22, 20, 24],
  H: [0, 17, 28, 22, 16, 22, 28, 26, 26, 24, 28],
};
const BLOCKS = {
  L: [0, 1, 1, 1, 1, 1, 2, 2, 2, 2, 4],
  M: [0, 1, 1, 1, 2, 2, 4, 4, 4, 5, 5],
  Q: [0, 1, 1, 2, 2, 4, 4, 6, 6, 8, 8],
  H: [0, 1, 1, 2, 4, 4, 4, 5, 6, 8, 8],
};

// ---- Reed-Solomon error correction over GF(256), with the QR polynomial 0x11D

const EXP = new Array(512);
const LOG = new Array(256);
(() => {
  let value = 1;
  for (let i = 0; i < 255; i += 1) {
    EXP[i] = value;
    LOG[value] = i;
    value <<= 1;
    if (value & 0x100) value ^= 0x11d;
  }
  for (let i = 255; i < 512; i += 1) EXP[i] = EXP[i - 255];
})();

const multiply = (a, b) => (a === 0 || b === 0 ? 0 : EXP[LOG[a] + LOG[b]]);

function generator(degree) {
  let result = [1];
  for (let i = 0; i < degree; i += 1) {
    const next = new Array(result.length + 1).fill(0);
    for (let j = 0; j < result.length; j += 1) {
      next[j] ^= result[j];
      next[j + 1] ^= multiply(result[j], EXP[i]);
    }
    result = next;
  }
  return result; // highest power first
}

// The error-correction bytes for `data` (an array of bytes).
export function reedSolomonRemainder(data, degree) {
  const gen = generator(degree);
  const remainder = new Array(degree).fill(0);
  for (const byte of data) {
    const factor = byte ^ remainder.shift();
    remainder.push(0);
    for (let i = 0; i < degree; i += 1) remainder[i] ^= multiply(gen[i + 1], factor);
  }
  return remainder;
}

// ---- Sizes

const sizeOf = (version) => version * 4 + 17;

function rawDataModules(version) {
  let result = (16 * version + 128) * version + 64;
  if (version >= 2) {
    const aligns = Math.floor(version / 7) + 2;
    result -= (25 * aligns - 10) * aligns - 55;
    if (version >= 7) result -= 36;
  }
  return result;
}

const dataCodewords = (version, level) =>
  Math.floor(rawDataModules(version) / 8) - ECC_PER_BLOCK[level][version] * BLOCKS[level][version];

function alignmentPositions(version) {
  if (version === 1) return [];
  const aligns = Math.floor(version / 7) + 2;
  const step = Math.floor((version * 8 + aligns * 3 + 5) / (aligns * 4 - 4)) * 2;
  const positions = [6];
  for (let position = sizeOf(version) - 7; positions.length < aligns; position -= step) positions.splice(1, 0, position);
  return positions;
}

// ---- The data bits

function toBytes(text) {
  return [...new TextEncoder().encode(text)];
}

function dataBits(bytes, version, level) {
  const bits = [];
  const push = (value, count) => {
    for (let i = count - 1; i >= 0; i -= 1) bits.push((value >>> i) & 1);
  };
  push(0b0100, 4); // byte mode
  push(bytes.length, version < 10 ? 8 : 16);
  for (const byte of bytes) push(byte, 8);
  const capacityBits = dataCodewords(version, level) * 8;
  push(0, Math.min(4, capacityBits - bits.length)); // terminator
  while (bits.length % 8 !== 0) bits.push(0);
  for (let pad = 0xec; bits.length < capacityBits; pad ^= 0xec ^ 0x11) push(pad, 8);
  const codewords = [];
  for (let i = 0; i < bits.length; i += 8) codewords.push(parseInt(bits.slice(i, i + 8).join(''), 2));
  return codewords;
}

// Split into blocks, add each block's error correction, and interleave them.
function withErrorCorrection(codewords, version, level) {
  const blockCount = BLOCKS[level][version];
  const eccLength = ECC_PER_BLOCK[level][version];
  const rawCodewords = Math.floor(rawDataModules(version) / 8);
  const shortBlocks = blockCount - (rawCodewords % blockCount);
  const shortLength = Math.floor(rawCodewords / blockCount) - eccLength;

  const blocks = [];
  let offset = 0;
  for (let i = 0; i < blockCount; i += 1) {
    const length = shortLength + (i < shortBlocks ? 0 : 1);
    const data = codewords.slice(offset, offset + length);
    offset += length;
    blocks.push({ data, ecc: reedSolomonRemainder(data, eccLength) });
  }
  const result = [];
  for (let i = 0; i <= shortLength; i += 1) for (const block of blocks) if (i < block.data.length) result.push(block.data[i]);
  for (let i = 0; i < eccLength; i += 1) for (const block of blocks) result.push(block.ecc[i]);
  return result;
}

// ---- The grid

function makeGrid(version) {
  const size = sizeOf(version);
  const modules = Array.from({ length: size }, () => new Array(size).fill(false));
  const isFunction = Array.from({ length: size }, () => new Array(size).fill(false));
  const set = (x, y, dark) => {
    modules[y][x] = dark;
    isFunction[y][x] = true;
  };

  for (let i = 0; i < size; i += 1) {
    set(6, i, i % 2 === 0);
    set(i, 6, i % 2 === 0);
  }
  const finder = (cx, cy) => {
    for (let dy = -4; dy <= 4; dy += 1) {
      for (let dx = -4; dx <= 4; dx += 1) {
        const x = cx + dx;
        const y = cy + dy;
        if (x < 0 || y < 0 || x >= size || y >= size) continue;
        const distance = Math.max(Math.abs(dx), Math.abs(dy));
        set(x, y, distance !== 2 && distance !== 4);
      }
    }
  };
  finder(3, 3);
  finder(size - 4, 3);
  finder(3, size - 4);

  const positions = alignmentPositions(version);
  for (let i = 0; i < positions.length; i += 1) {
    for (let j = 0; j < positions.length; j += 1) {
      const onFinder = (i === 0 && j === 0) || (i === 0 && j === positions.length - 1) || (i === positions.length - 1 && j === 0);
      if (onFinder) continue;
      for (let dy = -2; dy <= 2; dy += 1) {
        for (let dx = -2; dx <= 2; dx += 1) {
          set(positions[i] + dx, positions[j] + dy, Math.max(Math.abs(dx), Math.abs(dy)) !== 1);
        }
      }
    }
  }

  // Reserve the format and version areas. Real values are written after the mask is chosen.
  drawFormat(set, size, 'L', 0);
  if (version >= 7) drawVersion(set, size, version);
  return { size, modules, isFunction };
}

function drawFormat(set, size, level, mask) {
  const data = (FORMAT_BITS[level] << 3) | mask;
  let remainder = data;
  for (let i = 0; i < 10; i += 1) remainder = (remainder << 1) ^ ((remainder >>> 9) * 0x537);
  const bits = ((data << 10) | remainder) ^ 0x5412;
  const bit = (i) => ((bits >>> i) & 1) === 1;
  for (let i = 0; i <= 5; i += 1) set(8, i, bit(i));
  set(8, 7, bit(6));
  set(8, 8, bit(7));
  set(7, 8, bit(8));
  for (let i = 9; i < 15; i += 1) set(14 - i, 8, bit(i));
  for (let i = 0; i < 8; i += 1) set(size - 1 - i, 8, bit(i));
  for (let i = 8; i < 15; i += 1) set(8, size - 15 + i, bit(i));
  set(8, size - 8, true); // the one square that is always dark
}

function drawVersion(set, size, version) {
  let remainder = version;
  for (let i = 0; i < 12; i += 1) remainder = (remainder << 1) ^ ((remainder >>> 11) * 0x1f25);
  const bits = (version << 12) | remainder;
  for (let i = 0; i < 18; i += 1) {
    const dark = ((bits >>> i) & 1) === 1;
    const a = size - 11 + (i % 3);
    const b = Math.floor(i / 3);
    set(a, b, dark);
    set(b, a, dark);
  }
}

// Zigzag from the bottom right, two columns at a time, skipping the timing column.
function placeData(grid, bytes) {
  const { size, modules, isFunction } = grid;
  let index = 0;
  for (let right = size - 1; right >= 1; right -= 2) {
    if (right === 6) right = 5;
    for (let step = 0; step < size; step += 1) {
      for (let column = 0; column < 2; column += 1) {
        const x = right - column;
        const upward = ((right + 1) & 2) === 0;
        const y = upward ? size - 1 - step : step;
        if (!isFunction[y][x] && index < bytes.length * 8) {
          modules[y][x] = ((bytes[index >>> 3] >>> (7 - (index & 7))) & 1) === 1;
          index += 1;
        }
      }
    }
  }
}

const MASKS = [
  (x, y) => (x + y) % 2 === 0,
  (x, y) => y % 2 === 0,
  (x) => x % 3 === 0,
  (x, y) => (x + y) % 3 === 0,
  (x, y) => (Math.floor(x / 3) + Math.floor(y / 2)) % 2 === 0,
  (x, y) => ((x * y) % 2) + ((x * y) % 3) === 0,
  (x, y) => (((x * y) % 2) + ((x * y) % 3)) % 2 === 0,
  (x, y) => (((x + y) % 2) + ((x * y) % 3)) % 2 === 0,
];

function applyMask(grid, mask) {
  const { size, modules, isFunction } = grid;
  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      if (!isFunction[y][x] && MASKS[mask](x, y)) modules[y][x] = !modules[y][x];
    }
  }
}

// How hard the picture would be to read: long runs, blocks, finder-like patterns and
// an uneven mix of dark and light all cost points. The mask with the fewest points wins.
function penalty(modules, size) {
  let score = 0;
  const lines = [];
  for (let i = 0; i < size; i += 1) {
    lines.push(modules[i]);
    lines.push(modules.map((row) => row[i]));
  }
  for (const line of lines) {
    let run = 1;
    for (let i = 1; i <= size; i += 1) {
      if (i < size && line[i] === line[i - 1]) run += 1;
      else {
        if (run >= 5) score += 3 + (run - 5);
        run = 1;
      }
    }
    const text = line.map((dark) => (dark ? '1' : '0')).join('');
    for (const pattern of ['10111010000', '00001011101']) {
      let from = text.indexOf(pattern);
      while (from !== -1) {
        score += 40;
        from = text.indexOf(pattern, from + 1);
      }
    }
  }
  for (let y = 0; y < size - 1; y += 1) {
    for (let x = 0; x < size - 1; x += 1) {
      const color = modules[y][x];
      if (color === modules[y][x + 1] && color === modules[y + 1][x] && color === modules[y + 1][x + 1]) score += 3;
    }
  }
  const dark = modules.reduce((total, row) => total + row.filter(Boolean).length, 0);
  score += Math.floor(Math.abs((dark * 100) / (size * size) - 50) / 5) * 10;
  return score;
}

// level: 'L' (7% of the code can be damaged), 'M' (15%), 'Q' (25%) or 'H' (30%).
// mask is only for tests: it forces one of the 8 mask patterns instead of choosing the best.
// The smallest version that fits is used. Throws RangeError if the text is too long.
export function encodeQr(text, { level = 'M', mask: forcedMask } = {}) {
  if (typeof text !== 'string') throw new TypeError('The QR code text must be a string');
  if (!(level in LEVELS)) throw new RangeError('level must be L, M, Q or H');
  const bytes = toBytes(text);

  let version = 1;
  const lengthBits = (v) => 4 + (v < 10 ? 8 : 16) + bytes.length * 8;
  while (version <= MAX_VERSION && lengthBits(version) > dataCodewords(version, level) * 8) version += 1;
  if (version > MAX_VERSION) throw new RangeError('That text is too long for a QR code here');

  const stream = withErrorCorrection(dataBits(bytes, version, level), version, level);
  let best;
  for (let mask = 0; mask < 8; mask += 1) {
    if (forcedMask !== undefined && mask !== forcedMask) continue;
    const grid = makeGrid(version);
    placeData(grid, stream);
    applyMask(grid, mask);
    drawFormat((x, y, dark) => { grid.modules[y][x] = dark; }, grid.size, level, mask);
    const score = penalty(grid.modules, grid.size);
    if (!best || score < best.score) best = { score, mask, modules: grid.modules };
  }
  return { version, level, mask: best.mask, size: sizeOf(version), modules: best.modules };
}