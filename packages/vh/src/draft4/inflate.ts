/**
 * Raw DEFLATE (RFC 1951), for the bundles of 6.5. It is written here and not
 * left to the platform, because 6.6 needs three things at once that no
 * platform call gives in every browser, Node and Bun: a hard stop at a size,
 * an answer without waiting, and the exact place where the data ends.
 */
import { reject } from "./rules.js";

const bad = (why: string): never => reject("6.6", "BUNDLE_DATA", `a packed file in the bundle is damaged: ${why}`);

/** A canonical Huffman code: how many codes there are of each length, and the symbols in order. */
interface Code {
  counts: Uint16Array;
  symbols: Uint16Array;
}

/** `whole` is false for the two codes that 3.2.7 lets be incomplete: with one code of one bit, or with none that is used. */
function codeOf(lengths: readonly number[], whole = true): Code {
  const counts = new Uint16Array(16);
  for (const length of lengths) counts[length]++;
  counts[0] = 0;
  let left = 1;
  for (let n = 1; n < 16; n++) {
    left = left * 2 - counts[n];
    if (left < 0) bad("a code is not possible");
  }
  const offsets = new Uint16Array(16);
  for (let n = 1; n < 15; n++) offsets[n + 1] = offsets[n] + counts[n];
  const symbols = new Uint16Array(lengths.length);
  lengths.forEach((length, symbol) => {
    if (length) symbols[offsets[length]++] = symbol;
  });
  if (left > 0) {
    const all = counts.reduce((a, b) => a + b, 0);
    if (whole || all > 1 || all !== counts[1]) bad("a code is not complete");
  }
  return { counts, symbols };
}

const LENGTH_BASE = [3, 4, 5, 6, 7, 8, 9, 10, 11, 13, 15, 17, 19, 23, 27, 31, 35, 43, 51, 59, 67, 83, 99, 115, 131, 163, 195, 227, 258];
const LENGTH_BITS = [0, 0, 0, 0, 0, 0, 0, 0, 1, 1, 1, 1, 2, 2, 2, 2, 3, 3, 3, 3, 4, 4, 4, 4, 5, 5, 5, 5, 0];
const DISTANCE_BASE = [1, 2, 3, 4, 5, 7, 9, 13, 17, 25, 33, 49, 65, 97, 129, 193, 257, 385, 513, 769, 1025, 1537, 2049, 3073, 4097, 6145, 8193, 12289, 16385, 24577];
const ORDER = [16, 17, 18, 0, 8, 7, 9, 6, 10, 5, 11, 4, 12, 3, 13, 2, 14, 1, 15];
const FIXED_LITERALS = codeOf(Array.from({ length: 288 }, (_, i) => (i < 144 ? 8 : i < 256 ? 9 : i < 280 ? 7 : 8)));
const FIXED_DISTANCES = codeOf(new Array<number>(30).fill(5).concat(5, 5));

/** Unpack `data`, which has to fill it exactly and give exactly `size` bytes. */
export function inflate(data: Uint8Array, size: number): Uint8Array {
  const out = new Uint8Array(size);
  let to = 0;
  let at = 0;
  let held = 0;
  let count = 0;
  const bits = (n: number): number => {
    while (count < n) {
      if (at >= data.length) bad("it is cut short");
      held |= data[at++] << count;
      count += 8;
    }
    const value = held & ((1 << n) - 1);
    held >>>= n;
    count -= n;
    return value;
  };
  const symbol = ({ counts, symbols }: Code): number => {
    let code = 0;
    let first = 0;
    let index = 0;
    for (let n = 1; n < 16; n++) {
      if (count === 0) {
        if (at >= data.length) bad("it is cut short");
        held = data[at++];
        count = 8;
      }
      code |= held & 1;
      held >>>= 1;
      count--;
      if (code - first < counts[n]) return symbols[index + code - first];
      index += counts[n];
      first = (first + counts[n]) << 1;
      code <<= 1;
    }
    return bad("a code does not exist");
  };

  for (let last = false; !last; ) {
    last = bits(1) === 1;
    const type = bits(2);
    if (type === 0) {
      held = count = 0;
      if (at + 4 > data.length) bad("it is cut short");
      const length = data[at] | (data[at + 1] << 8);
      if ((data[at + 2] | (data[at + 3] << 8)) !== (length ^ 0xffff)) bad("a length is wrong");
      at += 4;
      if (at + length > data.length) bad("it is cut short");
      if (to + length > size) bad("it is larger than the list says");
      out.set(data.subarray(at, at + length), to);
      at += length;
      to += length;
      continue;
    }
    if (type === 3) bad("a block is of no known type");
    let literals = FIXED_LITERALS;
    let distances = FIXED_DISTANCES;
    if (type === 2) {
      const literalCount = bits(5) + 257;
      const distanceCount = bits(5) + 1;
      const orderCount = bits(4) + 4;
      if (literalCount > 286 || distanceCount > 30) bad("a code is not possible");
      const small = new Array<number>(19).fill(0);
      for (let i = 0; i < orderCount; i++) small[ORDER[i]] = bits(3);
      const code = codeOf(small);
      const lengths: number[] = [];
      while (lengths.length < literalCount + distanceCount) {
        const s = symbol(code);
        if (s < 16) {
          lengths.push(s);
          continue;
        }
        if (s === 16 && lengths.length === 0) bad("a code is not possible");
        const value = s === 16 ? lengths[lengths.length - 1] : 0;
        const times = s === 16 ? 3 + bits(2) : s === 17 ? 3 + bits(3) : 11 + bits(7);
        for (let i = 0; i < times; i++) lengths.push(value);
      }
      if (lengths.length > literalCount + distanceCount || lengths[256] === 0) bad("a code is not possible");
      literals = codeOf(lengths.slice(0, literalCount), false);
      distances = codeOf(lengths.slice(literalCount), false);
    }
    for (;;) {
      const s = symbol(literals);
      if (s === 256) break;
      if (s < 256) {
        if (to >= size) bad("it is larger than the list says");
        out[to++] = s;
        continue;
      }
      if (s > 285) bad("a code does not exist");
      const length = LENGTH_BASE[s - 257] + bits(LENGTH_BITS[s - 257]);
      const d = symbol(distances);
      if (d > 29) bad("a code does not exist");
      const distance = DISTANCE_BASE[d] + bits(d < 2 ? 0 : (d >> 1) - 1);
      if (distance > to) bad("it points before its start");
      if (to + length > size) bad("it is larger than the list says");
      for (let i = 0; i < length; i++, to++) out[to] = out[to - distance];
    }
  }
  if (to !== size) bad("it is smaller than the list says");
  if (at !== data.length) bad("something follows it");
  return out;
}
