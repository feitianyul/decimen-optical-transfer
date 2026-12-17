// A QR encoder that only does what this sender needs: byte mode, ECC level L,
// mask 4, version 1–40.
//
// Why hand-rolled: the `qrcode` package carries every version, every ECC level
// and the 8-way mask evaluation, because a general sender needs them. The
// decimen wire format pins all of it — the frame length decides the version,
// ECC is L by design (the fountain layer absorbs erasures) and the mask is
// pinned to 4 (any declared mask is valid to a decoder). That library measured
// 25,661 B of the 38,254 B minimal sender, so replacing it is the biggest
// remaining win.
//
// The per-version numbers come from build/gen-qr-versions.ts, generated out of
// that same library, and tests/qr40.test.ts asserts the output is
// module-for-module identical to it at every version the sender can emit.

import { BLOCKS, EC_CODEWORDS, TOTAL_CODEWORDS } from "./qr-versions";

/** Bits the payload header costs: 4-bit mode plus the length field, which is
 *  8 bits below version 10 and 16 bits from version 10 up. */
function headerBits(version: number): number {
  return version < 10 ? 12 : 20;
}

/** Byte-mode capacity of version `v` at ECC L: data codewords minus the
 *  mode + length header. */
export function capacityBytes(v: number): number {
  const data = TOTAL_CODEWORDS[v - 1]! - EC_CODEWORDS[v - 1]!;
  return Math.floor((data * 8 - headerBits(v)) / 8);
}

/** Smallest version that holds `length` bytes — what the general sender's
 *  version locking resolves to for a fixed frame size. */
export function pickVersion(length: number): number {
  for (let v = 1; v <= 40; v++) {
    if (capacityBytes(v) >= length) return v;
  }
  throw new Error(`${length} bytes exceeds QR version 40 at ECC L`);
}

// ---- GF(256), primitive polynomial 0x11D --------------------------------

const EXP = new Uint8Array(512);
const LOG = new Uint8Array(256);
{
  let x = 1;
  for (let i = 0; i < 255; i++) {
    EXP[i] = x;
    LOG[x] = i;
    x <<= 1;
    if (x & 0x100) x ^= 0x11d;
  }
  for (let i = 255; i < 512; i++) EXP[i] = EXP[i - 255]!;
}

function mul(a: number, b: number): number {
  if (a === 0 || b === 0) return 0;
  return EXP[LOG[a]! + LOG[b]!]!;
}

/** Generator polynomial of degree `degree`, monic, highest term first. */
function generator(degree: number): Uint8Array {
  let poly = new Uint8Array([1]);
  for (let i = 0; i < degree; i++) {
    const next = new Uint8Array(poly.length + 1);
    for (let j = 0; j < poly.length; j++) {
      next[j] ^= poly[j]!;
      next[j + 1] ^= mul(poly[j]!, EXP[i]!);
    }
    poly = next;
  }
  return poly;
}

/** Remainder of `data` × x^degree divided by the degree-`degree` generator. */
function ecc(data: Uint8Array, degree: number, gen: Uint8Array): Uint8Array {
  const rem = new Uint8Array(degree);
  for (const byte of data) {
    const factor = byte ^ rem[0]!;
    rem.copyWithin(0, 1);
    rem[degree - 1] = 0;
    if (factor !== 0) {
      const logFactor = LOG[factor]!;
      for (let i = 0; i < degree; i++) rem[i] ^= EXP[LOG[gen[i + 1]!]! + logFactor]!;
    }
  }
  return rem;
}

// ---- BCH for the format and version blocks ------------------------------

function bch(value: number, poly: number, dataBits: number, totalBits: number): number {
  const shift = totalBits - dataBits;
  const bitLength = (v: number): number => 32 - Math.clz32(v);
  const polyBits = bitLength(poly);
  let d = value << shift;
  while (bitLength(d) >= polyBits) d ^= poly << (bitLength(d) - polyBits);
  return (value << shift) | d;
}

/** 15-bit format block for (ECC L, mask 4), masked per spec. */
const FORMAT_BITS = bch(0b01_100, 0b10100110111, 5, 15) ^ 0b101010000010010;

/** Alignment-pattern centres, straight from the spec's spacing rule. */
function alignmentCoords(version: number): number[] {
  if (version === 1) return [];
  const count = Math.floor(version / 7) + 2;
  const size = version * 4 + 17;
  const step = size === 145 ? 26 : Math.ceil((size - 13) / (2 * count - 2)) * 2;
  const coords = [size - 7];
  for (let i = 1; i < count - 1; i++) coords[i] = coords[i - 1]! - step;
  coords.push(6);
  return coords.reverse();
}

export interface Qr {
  version: number;
  /** Modules per side. */
  size: number;
  /** Row-major, truthy = dark, no quiet zone. */
  modules: Uint8Array;
}

/**
 * Encode `bytes` (byte mode) at the smallest version that fits.
 */
export function encodeQr(bytes: Uint8Array): Qr {
  const version = pickVersion(bytes.length);
  const size = version * 4 + 17;
  const total = TOTAL_CODEWORDS[version - 1]!;
  const ecTotal = EC_CODEWORDS[version - 1]!;
  const dataTotal = total - ecTotal;
  const blocks = BLOCKS[version - 1]!;
  const ecPerBlock = ecTotal / blocks;
  const gen = generator(ecPerBlock);

  // Bit stream: 4-bit mode (byte), 16-bit length, data, terminator, pads.
  const bits = new Uint8Array(dataTotal);
  let bitPos = 0;
  const put = (value: number, width: number): void => {
    for (let i = width - 1; i >= 0; i--) {
      if ((value >> i) & 1) bits[bitPos >> 3]! |= 0x80 >> (bitPos & 7);
      bitPos++;
    }
  };
  put(0b0100, 4);
  put(bytes.length, version < 10 ? 8 : 16);
  for (const byte of bytes) put(byte, 8);
  bitPos = Math.min(dataTotal * 8, bitPos + 4);
  bitPos = Math.ceil(bitPos / 8) * 8;
  for (let pad = 0; bitPos < dataTotal * 8; pad++) {
    bits[bitPos >> 3] = pad % 2 === 0 ? 0xec : 0x11;
    bitPos += 8;
  }

  // Block data counts: the spec's short blocks first, then the long ones.
  const base = Math.floor(dataTotal / blocks);
  const long = dataTotal % blocks;
  const dataBlocks: Uint8Array[] = [];
  const ecBlocks: Uint8Array[] = [];
  let offset = 0;
  for (let b = 0; b < blocks; b++) {
    const count = base + (b >= blocks - long ? 1 : 0);
    const block = bits.subarray(offset, offset + count);
    offset += count;
    dataBlocks.push(block);
    ecBlocks.push(ecc(block, ecPerBlock, gen));
  }

  // Interleave: data codewords column-wise, then the EC codewords the same way.
  const codewords = new Uint8Array(total);
  let out = 0;
  for (let i = 0; i <= base; i++) {
    for (const block of dataBlocks) if (i < block.length) codewords[out++] = block[i]!;
  }
  for (let i = 0; i < ecPerBlock; i++) {
    for (const block of ecBlocks) codewords[out++] = block[i]!;
  }

  // Matrix. `isFunction` marks modules owned by a pattern; data skips them.
  const modules = new Uint8Array(size * size);
  const isFunction = new Uint8Array(size * size);
  const set = (row: number, col: number, dark: boolean): void => {
    modules[row * size + col] = dark ? 1 : 0;
    isFunction[row * size + col] = 1;
  };

  const finder = (row: number, col: number): void => {
    for (let r = -1; r <= 7; r++) {
      for (let c = -1; c <= 7; c++) {
        const y = row + r;
        const x = col + c;
        if (y < 0 || y >= size || x < 0 || x >= size) continue;
        const dark =
          (r >= 0 && r <= 6 && (c === 0 || c === 6)) ||
          (c >= 0 && c <= 6 && (r === 0 || r === 6)) ||
          (r >= 2 && r <= 4 && c >= 2 && c <= 4);
        set(y, x, dark);
      }
    }
  };
  finder(0, 0);
  finder(0, size - 7);
  finder(size - 7, 0);

  for (let i = 8; i < size - 8; i++) {
    set(6, i, i % 2 === 0);
    set(i, 6, i % 2 === 0);
  }

  const align = alignmentCoords(version);
  for (const row of align) {
    for (const col of align) {
      // Only the three finder corners are excluded. Patterns centred on row 6
      // or column 6 ARE drawn — they overwrite the timing line, and skipping
      // them (an easy mistake) leaves 8 patterns' worth of modules unmarked at
      // V40 and shifts every data bit after them.
      const inFinder =
        (row <= 7 && col <= 7) || (row <= 7 && col >= size - 8) || (row >= size - 8 && col <= 7);
      if (inFinder) continue;
      for (let r = -2; r <= 2; r++) {
        for (let c = -2; c <= 2; c++) {
          set(row + r, col + c, Math.abs(r) === 2 || Math.abs(c) === 2 || (r === 0 && c === 0));
        }
      }
    }
  }

  // Reserve the format areas (row 8 / column 8) and, from V7, the version blocks.
  for (let i = 0; i < 9; i++) {
    if (!isFunction[8 * size + i]) set(8, i, false);
    if (!isFunction[i * size + 8]) set(i, 8, false);
  }
  for (let i = 0; i < 8; i++) {
    if (!isFunction[8 * size + (size - 1 - i)]) set(8, size - 1 - i, false);
    if (!isFunction[(size - 1 - i) * size + 8]) set(size - 1 - i, 8, false);
  }
  const versionBits = version >= 7 ? bch(version, 0b1111100100101, 6, 18) : 0;
  if (version >= 7) {
    for (let i = 0; i < 18; i++) {
      const a = Math.floor(i / 3);
      const b = (i % 3) + size - 11;
      set(a, b, false);
      set(b, a, false);
    }
  }

  // Data placement: two-column stripes right to left, snaking up and down,
  // column 6 skipped, mask 4 applied as we go. Modules left over after the
  // codewords are the spec's zero remainder bits.
  let bitIndex = 0;
  let upward = true;
  for (let right = size - 1; right > 0; right -= 2) {
    if (right === 6) right = 5;
    for (let step = 0; step < size; step++) {
      const row = upward ? size - 1 - step : step;
      for (let c = 0; c < 2; c++) {
        const col = right - c;
        const at = row * size + col;
        if (isFunction[at]) continue;
        const raw =
          bitIndex < codewords.length * 8 ? (codewords[bitIndex >> 3]! >> (7 - (bitIndex & 7))) & 1 : 0;
        bitIndex++;
        const mask = (Math.floor(row / 2) + Math.floor(col / 3)) % 2 === 0 ? 1 : 0;
        modules[at] = raw ^ mask;
      }
    }
    upward = !upward;
  }

  // Format info, both copies, then the always-dark module.
  for (let i = 0; i < 15; i++) {
    const dark = ((FORMAT_BITS >> i) & 1) === 1;
    if (i < 6) set(i, 8, dark);
    else if (i < 8) set(i + 1, 8, dark);
    else set(size - 15 + i, 8, dark);
    if (i < 8) set(8, size - i - 1, dark);
    else if (i < 9) set(8, 15 - i, dark);
    else set(8, 15 - i - 1, dark);
  }
  set(size - 8, 8, true);

  // Version info, both copies.
  if (version >= 7) {
    for (let i = 0; i < 18; i++) {
      const dark = ((versionBits >> i) & 1) === 1;
      set(Math.floor(i / 3), (i % 3) + size - 11, dark);
      set((i % 3) + size - 11, Math.floor(i / 3), dark);
    }
  }

  return { version, size, modules };
}