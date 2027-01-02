/**
 * Files that carry their log after the last byte: 6.1, 6.2 and 12.6.
 */
import type { JsonObject } from "../json/index.js";
import { canonicalize } from "../json/index.js";
import { textBlockRefusal } from "../originals/carried-syntax.js";
import { joined } from "./cbor.js";
import { digestOf, openLog, type OriginalEntry } from "./entries.js";
import { reject } from "./rules.js";

const BEGIN = "=====BEGIN ORIGINAL=====";
const END = "=====END ORIGINAL=====";
const ascii = (text: string) => new TextEncoder().encode(text);

/** How a log block is written: in plain sight, or inside a comment. */
export type BlockForm = "plain" | "comment";

/** The types that can carry a log, and the form each one takes (6.1). */
export const CARRIERS: Readonly<Record<string, BlockForm>> = Object.freeze({
  "image/png": "plain",
  "image/jpeg": "plain",
  "image/gif": "plain",
  "text/plain": "plain",
  "text/html": "comment",
  "text/markdown": "comment",
  "image/svg+xml": "comment",
});
export const carrierForm = (mediaType: unknown): BlockForm | undefined => (typeof mediaType === "string" && Object.hasOwn(CARRIERS, mediaType) ? CARRIERS[mediaType] : undefined);

function endsWith(bytes: Uint8Array, tail: Uint8Array, end = bytes.length): boolean {
  const from = end - tail.length;
  return from >= 0 && tail.every((b, i) => bytes[from + i] === b);
}

const MARK = ascii(`\n${BEGIN}\n`);
const TAIL: Record<BlockForm, Uint8Array> = { plain: ascii(`\n${END}\n`), comment: ascii(`\n${END}\n-->\n`) };
const OPEN = ascii("\n<!--");

export interface SplitFile {
  /** The file of the Original: the bytes before the log block, or every byte when there is none. */
  file: Uint8Array;
  /** The log in the block, as `did.jsonl` has it. */
  log?: string;
  form?: BlockForm;
}

/** Take the log block off a file (12.6). If anything about it is not as written there, every byte is the file. */
export function splitFile(bytes: Uint8Array): SplitFile {
  const form: BlockForm = endsWith(bytes, TAIL.comment) ? "comment" : "plain";
  if (form === "plain" && !endsWith(bytes, TAIL.plain)) return { file: bytes };
  /** Just after the line feed that ends the last entry. */
  const stop = bytes.length - TAIL[form].length + 1;
  let at = stop - MARK.length;
  while (at >= 0 && !(bytes[at] === 10 && endsWith(bytes, MARK, at + MARK.length))) at--;
  const start = at + MARK.length;
  if (at < 0 || start >= stop) return { file: bytes };
  let end = at;
  if (form === "comment") {
    if (!endsWith(bytes, OPEN, at)) return { file: bytes };
    end = at - OPEN.length;
  }
  for (let i = start; i < stop; i++) {
    const b = bytes[i];
    if ((b !== 10 && (b < 0x20 || b > 0x7e)) || b === 0x3c || b === 0x3e || (b === 0x2d && bytes[i + 1] === 0x2d)) return { file: bytes };
  }
  return { file: bytes.subarray(0, end), log: new TextDecoder().decode(bytes.subarray(start, stop)), form };
}

/** An entry as a line of a log block: JCS, with everything 12.6 keeps out as a JSON escape. */
function blockLine(entry: OriginalEntry): string {
  const escape = (c: string) => `\\u${c.charCodeAt(0).toString(16).padStart(4, "0")}`;
  return canonicalize(entry as unknown as JsonObject)
    .replace(/[^\x20-\x7e]|[<>]/g, escape)
    .replaceAll("--", "-\\u002d");
}

/** Does the picture reach its own end mark (6.1)? What follows the end mark is not looked at. */
function isCompletePicture(b: Uint8Array, mediaType: string): boolean {
  const view = new DataView(b.buffer, b.byteOffset, b.byteLength);
  const starts = (...head: number[]) => head.every((v, i) => b[i] === v);
  if (mediaType === "image/png") {
    if (!starts(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a)) return false;
    for (let at = 8; at + 12 <= b.length; ) {
      const kind = view.getUint32(at + 4);
      at += 12 + view.getUint32(at);
      if (kind === 0x49454e44) return at <= b.length;
    }
    return false;
  }
  if (mediaType === "image/gif") {
    if (!starts(0x47, 0x49, 0x46, 0x38) || (b[4] !== 0x37 && b[4] !== 0x39) || b[5] !== 0x61) return false;
    const table = (flags: number) => (flags & 0x80 ? 3 * 2 ** ((flags & 7) + 1) : 0);
    let at = 13 + table(b[10]);
    while (at < b.length && b[at] !== 0x3b) {
      if (b[at] === 0x21) at += 2;
      else if (b[at] === 0x2c) at += 11 + table(b[at + 9]);
      else return false;
      while (b[at]) at += 1 + b[at];
      at++;
    }
    return at < b.length;
  }
  if (!starts(0xff, 0xd8)) return false;
  for (let at = 2; at + 1 < b.length; ) {
    const marker = b[at + 1];
    // Scan data, a stuffed zero, a fill byte or a restart mark.
    if (b[at] !== 0xff || marker === 0 || marker === 0xff || (marker >= 0xd0 && marker <= 0xd7)) at++;
    else if (marker === 0xd9) return true;
    else if (at + 4 > b.length) return false;
    else at += 2 + view.getUint16(at + 2);
  }
  return false;
}

export interface CarriedFile {
  file: Uint8Array;
  /** What the person has to be told (6.1). */
  tells: Tell[];
}

/** Something a writer must tell the person, by name. */
export type Tell = "name-a-sat-soon" | "too-late-for-bitcoin" | "whole-history" | "cost" | "public-for-good" | "same-output";

/**
 * Put a log after a file (6.1), in place of one that is already there. Refuses
 * a type that cannot carry one, a file the last entry does not name, a picture
 * without its end mark and a page that would show the comment. The log's
 * signatures are not checked here: check it first.
 */
export function carryLog(bytes: Uint8Array, mediaType: string, log: Uint8Array): CarriedFile {
  const form = carrierForm(mediaType);
  if (!form) return reject("6.1", "NOT_A_CARRIER", `a file of the type ${mediaType} cannot carry a log; use a bundle`);
  const { file } = splitFile(bytes);
  if (splitFile(file).log !== undefined) reject("6.1", "SECOND_LOG_BLOCK", "the file under the log block ends in another log block");
  const entries = openLog(log);
  const { resource } = entries[entries.length - 1].state;
  if (resource.mediaType !== mediaType || resource.size !== file.length || resource.digest !== digestOf(file)) reject("6.1", "OTHER_FILE", "the last entry does not name this file");
  if (/^image\/(?:png|jpeg|gif)$/.test(mediaType)) {
    if (!isCompletePicture(file, mediaType)) reject("6.1", "NO_END_MARK", "the picture does not reach its end mark");
  } else {
    let text: string;
    try {
      text = new TextDecoder("utf-8", { fatal: true }).decode(file);
    } catch {
      return reject("6.1", "NOT_UTF8", "the text is not UTF-8");
    }
    const why = textBlockRefusal(text, mediaType);
    if (why) reject("6.1", "COMMENT_WOULD_SHOW", `the added comment would not be read as one: ${why}`);
  }
  const [open, close] = form === "comment" ? ["<!--\n", "-->\n"] : ["", ""];
  return { file: joined([file, ascii(`\n${open}${BEGIN}\n${entries.map((e) => `${blockLine(e)}\n`).join("")}${END}\n${close}`)]), tells: ["whole-history"] };
}
