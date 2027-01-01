/**
 * The CBOR of 12.2: maps with text keys, arrays, text, whole numbers, `true`,
 * `false` and `null`, all of definite length and in shortest form, with no
 * tags, no repeated keys and nothing after the value. It is narrower than
 * `@originals/vh/originals`' decoder, which also takes floats.
 */
import type { JsonObject, JsonValue } from "../json/index.js";
import { reject } from "./rules.js";

const utf8 = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true });
const encoder = new TextEncoder();
/** Well above the 64 levels an entry may have (3.2) with the map and list around it. */
const MAX_DEPTH = 80;

const bad = (why: string): never => reject("12.2", "CBOR", `the metadata is not CBOR as 12.2 allows: ${why}`);

/** Read one value that fills `bytes` exactly. */
export function readCbor(bytes: Uint8Array): JsonValue {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let at = 0;
  const need = (n: number) => {
    if (n > bytes.length - at) bad("it is cut short");
    const from = at;
    at += n;
    return from;
  };
  const argument = (info: number): number => {
    if (info < 24) return info;
    let value: number;
    let least: number;
    if (info === 24) [value, least] = [view.getUint8(need(1)), 24];
    else if (info === 25) [value, least] = [view.getUint16(need(2)), 0x100];
    else if (info === 26) [value, least] = [view.getUint32(need(4)), 0x10000];
    else if (info === 27) {
      const from = need(8);
      const high = view.getUint32(from);
      if (high > 0x1fffff) bad("a number is out of range");
      [value, least] = [high * 0x1_0000_0000 + view.getUint32(from + 4), 0x1_0000_0000];
    } else return bad("a length is not definite");
    if (value < least) bad("a number is not in its shortest form");
    return value;
  };
  const text = (length: number): string => {
    const from = need(length);
    try {
      return utf8.decode(bytes.subarray(from, from + length));
    } catch {
      return bad("text is not UTF-8");
    }
  };
  const item = (depth: number): JsonValue => {
    if (depth > MAX_DEPTH) bad("it is nested too deep");
    const head = view.getUint8(need(1));
    const major = head >> 5;
    const info = head & 31;
    if (major === 7) {
      if (info === 20) return false;
      if (info === 21) return true;
      if (info === 22) return null;
      return bad("it holds a decimal or another simple value");
    }
    if (major === 2) return bad("it holds a byte string");
    if (major === 6) return bad("it holds a tag");
    const n = argument(info);
    if (major === 0) return n;
    if (major === 1) return n < Number.MAX_SAFE_INTEGER ? -1 - n : bad("a number is out of range");
    if (major === 3) return text(n);
    // Every item takes a byte or more, so a longer claim is false and nothing is set aside for it.
    if (n > bytes.length - at) bad("it is cut short");
    if (major === 4) {
      const list: JsonValue[] = [];
      for (let i = 0; i < n; i++) list.push(item(depth + 1));
      return list;
    }
    const map: JsonObject = {};
    const seen = new Set<string>();
    for (let i = 0; i < n; i++) {
      const key = item(depth + 1);
      if (typeof key !== "string") return bad("a key is not text");
      if (seen.has(key)) bad("a key is repeated");
      seen.add(key);
      Object.defineProperty(map, key, { value: item(depth + 1), enumerable: true, writable: true, configurable: true });
    }
    return map;
  };
  const value = item(0);
  if (at !== bytes.length) bad("something follows the map");
  return value;
}

/** Write one value in the same form. */
export function writeCbor(value: JsonValue): Uint8Array {
  const parts: Uint8Array[] = [];
  const head = (major: number, n: number) => {
    const m = major << 5;
    if (n < 24) parts.push(Uint8Array.of(m | n));
    else if (n < 0x100) parts.push(Uint8Array.of(m | 24, n));
    else if (n < 0x10000) parts.push(Uint8Array.of(m | 25, n >> 8, n & 255));
    else {
      const wide = n >= 0x1_0000_0000;
      const out = new Uint8Array(wide ? 9 : 5);
      const view = new DataView(out.buffer);
      out[0] = m | (wide ? 27 : 26);
      if (wide) view.setUint32(1, Math.floor(n / 0x1_0000_0000));
      view.setUint32(wide ? 5 : 1, n % 0x1_0000_0000);
      parts.push(out);
    }
  };
  const item = (v: JsonValue): void => {
    if (v === null) parts.push(Uint8Array.of(0xf6));
    else if (typeof v === "boolean") parts.push(Uint8Array.of(v ? 0xf5 : 0xf4));
    else if (typeof v === "number") {
      if (!Number.isSafeInteger(v) || Object.is(v, -0)) bad("a number is not whole or is out of range");
      if (v < 0) head(1, -1 - v);
      else head(0, v);
    } else if (typeof v === "string") {
      const bytes = encoder.encode(v);
      head(3, bytes.length);
      parts.push(bytes);
    } else if (Array.isArray(v)) {
      head(4, v.length);
      v.forEach(item);
    } else {
      const members = Object.entries(v);
      head(5, members.length);
      for (const [key, member] of members) {
        item(key);
        item(member);
      }
    }
  };
  item(value);
  return joined(parts);
}

/** The parts as one run of bytes. */
export function joined(parts: readonly Uint8Array[]): Uint8Array {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const part of parts) {
    out.set(part, at);
    at += part.length;
  }
  return out;
}
