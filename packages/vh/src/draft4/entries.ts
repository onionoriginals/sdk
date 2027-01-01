/**
 * The log and its entries: parts 3 and 5, and what 8.1 asks of a log. Nothing
 * here needs an identity, a file or Bitcoin.
 */
import { sha256 } from "@noble/hashes/sha2.js";
import { multibaseDecode, multibaseEncode, sha256Multihash } from "../crypto/index.js";
import { OriginalsError } from "../errors.js";
import { canonicalBytes, canonicalize, isJsonObject, parseJson, type JsonObject, type JsonValue } from "../json/index.js";
import { parseVersionTime, SCID_PLACEHOLDER, utf8Length, vhHash } from "../log/index.js";
import { parseDidWebvh } from "../webvh/index.js";
import { LIMITS, METHOD, reject } from "./rules.js";

export interface Resource {
  mediaType: string;
  size: number;
  digest: string;
}

export interface OriginalState {
  id: string;
  author: { did: string; versionId: string };
  name: string;
  resource: Resource;
  metadata?: JsonObject;
  web?: string;
  btc?: string;
}

export interface EntryProof {
  type: "DataIntegrityProof";
  cryptosuite: string;
  verificationMethod: string;
  proofPurpose: "assertionMethod";
  proofValue: string;
}

export interface OriginalEntry {
  versionId: string;
  versionTime: string;
  parameters: { method?: string; scid?: string; deactivated?: true };
  state: OriginalState;
  proof: EntryProof[];
}

export type Network = "main" | "signet" | "testnet" | "regtest";

const NETWORKS: Record<string, Network> = { sig: "signet", test: "testnet", reg: "regtest" };
const MAX_SAT = 2_099_999_997_689_999;
const encoder = new TextEncoder();
const utf8 = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true });

// ---------------------------------------------------------------------------
// Fingerprints (3.4)

/** A file's `digest`: `z`, then its fingerprint. */
export function digestOf(bytes: Uint8Array): string {
  return multibaseEncode(sha256Multihash(bytes));
}

/** True for a SHA-256 multihash in base58btc. */
function isFingerprint(value: unknown): value is string {
  if (typeof value !== "string" || !/^Qm[1-9A-HJ-NP-Za-km-z]{44}$/.test(value)) return false;
  const bytes = multibaseDecode(`z${value}`);
  return bytes.length === 34 && bytes[0] === 0x12 && bytes[1] === 0x20;
}

// ---------------------------------------------------------------------------
// Reading a log file (3.1, 3.2 and step 1 of part 9)

/** Decode UTF-8, or refuse. A byte order mark stays, and then fails as JSON. */
export function textOf(bytes: Uint8Array): string {
  try {
    return utf8.decode(bytes);
  } catch {
    return reject("3.1", "NOT_UTF8", "the log is not UTF-8");
  }
}

/** One line of a log: strict JSON whose numbers are all written as whole numbers (3.2). */
export function parseEntry(line: string): JsonValue {
  // A first look, before anything is built from a line that could be very long. Outside a string, a digit
  // before `.`, `e` or `E` can only be a number written another way. `least` is no more than the size in JCS form.
  let least = 0;
  let inString = false;
  let otherForm = false;
  for (let i = 0; i < line.length; i++) {
    const c = line.charCodeAt(i);
    if (c === 0x22) inString = !inString;
    else if (inString) {
      if (c === 0x5c) i += line.charCodeAt(i + 1) === 0x75 ? 5 : 1;
    } else if (c === 0x20 || c === 0x09 || c === 0x0d) continue;
    else if ((c === 0x2e || c === 0x45 || c === 0x65) && i > 0 && line.charCodeAt(i - 1) >= 0x30 && line.charCodeAt(i - 1) <= 0x39) otherForm = true;
    if (++least > LIMITS.entryBytes) reject("part 10", "ENTRY_TOO_LARGE", `an entry is over ${LIMITS.entryBytes} bytes`);
  }
  const value = parseJson(line, { maxDepth: LIMITS.depth });
  if (otherForm) reject("3.2", "NUMBER_FORM", "a number has a decimal point or an exponent");
  return value;
}

const stateOf = (entry: JsonValue | undefined): JsonObject => (isJsonObject(entry) && isJsonObject(entry.state) ? entry.state : {});

/** The `method` the first line gives, read loosely so that a later method is recognised whatever its own rules are. */
function methodIn(text: string): unknown {
  try {
    const first = JSON.parse(text.slice(0, (text.indexOf("\n") + 1 || text.length + 1) - 1)) as { parameters?: { method?: unknown } } | null;
    return first?.parameters?.method;
  } catch {
    return undefined;
  }
}

/** What a copy of a log says, before it is checked. */
export interface RawLog {
  /** False when the `method` is one this module does not know. Nothing else is then read. */
  supported: boolean;
  entries: JsonValue[];
  id: string;
}

/** Step 1 of part 9: read a copy without checking it. Throws when it is not written as 3.1 and 3.2 say, or is over a limit. */
export function readLog(text: string): RawLog {
  const method = methodIn(text);
  if (typeof method === "string" && method !== METHOD) return { supported: false, entries: [], id: "" };
  if (!text.endsWith("\n")) reject("3.1", "LOG_LINE", "the log is empty, or its last line has no line feed");
  const entries: JsonValue[] = [];
  let total = 0;
  for (let at = 0; at < text.length; ) {
    const end = text.indexOf("\n", at);
    const entry = parseEntry(text.slice(at, end));
    total = checkSize([entry], total);
    entries.push(entry);
    at = end + 1;
  }
  if (typeof method !== "string") reject("3.3", "NO_METHOD", "the first entry has no method");
  const { id } = stateOf(entries[0]);
  if (typeof id !== "string") return reject("3.3", "NO_ID", "the first entry has no id");
  return { supported: true, entries, id };
}

/** The entries of a log of this method, checked one by one. The signatures are not checked here. */
export function openLog(log: Uint8Array): OriginalEntry[] {
  const { supported, entries } = readLog(textOf(log));
  if (!supported) reject("3.3", "METHOD", "the log uses a method that this version does not know");
  return checkEntries(entries);
}

/**
 * Part 10: each entry and the whole log, in JCS form with a line feed after
 * each entry. `total` is the size of the entries before these, and the answer
 * is the size with them.
 */
export function checkSize(entries: readonly JsonValue[], total = 0): number {
  for (const entry of entries) {
    const size = utf8Length(canonicalize(entry));
    if (size > LIMITS.entryBytes) reject("part 10", "ENTRY_TOO_LARGE", `an entry is ${size} bytes; the limit is ${LIMITS.entryBytes}`);
    total += size + 1;
  }
  if (total > LIMITS.logBytes) reject("part 10", "LOG_TOO_LARGE", `the log is ${total} bytes; the limit is ${LIMITS.logBytes}`);
  return total;
}

/** The log as it is stored: one JCS line per entry. */
export function writeLog(entries: readonly OriginalEntry[]): Uint8Array {
  return encoder.encode(entries.map((entry) => `${canonicalize(entry as unknown as JsonObject)}\n`).join(""));
}

// ---------------------------------------------------------------------------
// Sats (12.3)

/** The network and number of a `did:btco` sat, or undefined when it is not one. */
export function parseSat(did: unknown): { network: Network; sat: string } | undefined {
  const match = typeof did === "string" ? /^did:btco:(?:(sig|test|reg):)?(0|[1-9][0-9]{0,15})$/.exec(did) : null;
  if (!match || Number(match[2]) > MAX_SAT) return undefined;
  return { network: match[1] ? NETWORKS[match[1]] : "main", sat: match[2] };
}

/** Every sat that any entry names, in order, also when the copy is damaged. */
export function namedSats(entries: readonly JsonValue[]): string[] {
  const sats = entries.map((entry) => stateOf(entry).btc).filter((btc): btc is string => parseSat(btc) !== undefined);
  return [...new Set(sats)];
}

// ---------------------------------------------------------------------------
// The shape of an entry (3.3)

function members(value: JsonValue | undefined, required: readonly string[], optional: readonly string[], what: string): JsonObject {
  if (!isJsonObject(value)) return reject("3.3", "WRONG_TYPE", `${what} is not an object`);
  const keys = Object.keys(value);
  const unknown = keys.find((key) => !required.includes(key) && !optional.includes(key));
  if (unknown !== undefined) reject("3.3", "UNKNOWN_MEMBER", `${what} has the member ${JSON.stringify(unknown)}`);
  const absent = required.find((key) => !keys.includes(key));
  if (absent !== undefined) reject("3.3", "MISSING_MEMBER", `${what} has no ${absent}`);
  return value;
}

const MEDIA_TYPE = /^[a-z0-9][a-z0-9!#$&^_.+-]{0,126}\/[a-z0-9][a-z0-9!#$&^_.+-]{0,126}$/;
/** True for a media type in lowercase and without parameters. */
export const isMediaType = (value: unknown): value is string => typeof value === "string" && MEDIA_TYPE.test(value);

const isWebsite = (did: unknown): did is string => {
  try {
    return isFingerprint(parseDidWebvh(did as string).scid);
  } catch (error) {
    if (error instanceof OriginalsError) return false;
    throw error;
  }
};

/** Values an unfinished entry may still hold as a placeholder are checked only when `scid` is given. */
export function checkState(value: JsonValue | undefined, scid: string): OriginalState {
  const state = members(value, ["id", "author", "name", "resource"], ["metadata", "web", "btc"], "state");
  if (state.id !== `did:og:${scid}`) reject("3.3", "ID", "id is not did:og: and the scid");
  const author = members(state.author, ["did", "versionId"], [], "author");
  if (typeof author.versionId !== "string" || author.versionId === "") reject("3.3", "AUTHOR", "author.versionId is not text");
  const own = parseSat(author.did);
  if (!own && !isWebsite(author.did)) reject("4.1", "AUTHOR", "the author is neither a did:btco nor a did:webvh");
  if (typeof state.name !== "string" || state.name.length < 1 || state.name.length > 1024) reject("3.3", "NAME", "the name is not text of 1 to 1,024 characters");
  const resource = members(state.resource, ["mediaType", "size", "digest"], [], "resource");
  if (!isMediaType(resource.mediaType)) reject("3.3", "MEDIA_TYPE", "the media type is not in lowercase and without parameters");
  if (!Number.isSafeInteger(resource.size) || (resource.size as number) < 0) reject("3.3", "SIZE", "the size is not a whole number of bytes");
  if (typeof resource.digest !== "string" || resource.digest[0] !== "z" || !isFingerprint(resource.digest.slice(1))) reject("3.4", "DIGEST", "the digest is not z and a fingerprint");
  if ("metadata" in state && !isJsonObject(state.metadata)) reject("3.3", "METADATA", "metadata is not an object");
  if ("web" in state && !isWebsite(state.web)) reject("3.3", "WEB", "web is not a did:webvh address");
  if ("btc" in state) {
    const sat = parseSat(state.btc);
    if (!sat) reject("12.3", "SAT", "btc is not a did:btco sat");
    if (state.btc === author.did) reject("8.1", "OWN_SAT", "the Original names the sat of its author's identity");
    if (own && own.network !== sat.network) reject("8.1", "OTHER_NETWORK", "the sat and the author's identity are on different networks");
  }
  return state as unknown as OriginalState;
}

/** What 4.3 fixes about the two proofs. */
export const SUITES = Object.freeze({
  "eddsa-jcs-2022": { base: "z", prefix: [0xed, 0x01], keyBytes: 32, signatureBytes: 64 },
  "mldsa44-jcs-2024": { base: "u", prefix: [0x90, 0x24], keyBytes: 1312, signatureBytes: 2420 },
} as const);
export type Suite = keyof typeof SUITES;
export const isSuite = (value: unknown): value is Suite => typeof value === "string" && Object.hasOwn(SUITES, value);

function checkProofs(value: JsonValue): void {
  if (!Array.isArray(value) || value.length !== 2) return reject("4.3", "PROOFS", "proof does not hold exactly two proofs");
  const suites = value.map((item) => {
    const proof = members(item, ["type", "cryptosuite", "verificationMethod", "proofPurpose", "proofValue"], [], "a proof");
    if (!Object.values(proof).every((v) => typeof v === "string")) reject("3.3", "WRONG_TYPE", "a member of a proof is not text");
    if (proof.type !== "DataIntegrityProof" || proof.proofPurpose !== "assertionMethod") reject("4.3", "PROOF_TYPE", "a proof has another type or purpose");
    return proof.cryptosuite;
  });
  if (!suites.every(isSuite) || suites[0] === suites[1]) reject("4.3", "PROOF_SUITES", "the two proofs are not one of each kind");
}

/** An entry's time in milliseconds (3.3). */
export function timeOf(entry: { versionTime: unknown }): number {
  if (typeof entry.versionTime !== "string" || !entry.versionTime.endsWith("Z")) reject("3.3", "TIME", "versionTime is not a time in UTC");
  return parseVersionTime(entry.versionTime, 3);
}

/** 3.2 for a value that did not come from `parseEntry`, such as one from CBOR: depth and numbers. Text is checked by JCS. */
export function checkValue(value: JsonValue, level = 1): void {
  if (typeof value === "number" && (!Number.isSafeInteger(value) || Object.is(value, -0))) reject("3.2", "NUMBER", "a number is not whole or is out of range");
  if (typeof value !== "object" || value === null) return;
  if (level > LIMITS.depth) reject("3.2", "DEPTH", `an entry is nested deeper than ${LIMITS.depth} levels`);
  for (const item of Array.isArray(value) ? value : Object.values(value)) checkValue(item, level + 1);
}

/** Put the placeholder back everywhere the scid appears (3.5), in names as in values. */
function replaced(value: JsonValue, from: string, to: string): JsonValue {
  if (typeof value === "string") return value.replaceAll(from, to);
  if (Array.isArray(value)) return value.map((item) => replaced(item, from, to));
  if (!isJsonObject(value)) return value;
  const out: JsonObject = {};
  for (const [key, item] of Object.entries(value)) {
    Object.defineProperty(out, key.replaceAll(from, to), { value: replaced(item, from, to), enumerable: true, writable: true, configurable: true });
  }
  return out;
}

/** The scid of a first entry without `proof`: its fingerprint with the placeholder in every place (3.5). */
export const scidOf = (first: JsonObject, scid: string): string => vhHash(replaced({ ...first, versionId: SCID_PLACEHOLDER }, scid, SCID_PLACEHOLDER));
/** Fill a first entry that holds placeholders with its scid. */
export const fillScid = (first: JsonObject, scid: string): JsonObject => replaced(first, SCID_PLACEHOLDER, scid) as JsonObject;

/** The entry without `proof`, which is what an entry's fingerprint and signatures cover. */
export function bodyOf(entry: JsonObject | OriginalEntry): JsonObject {
  const body = { ...(entry as unknown as JsonObject) };
  delete body.proof;
  return body;
}

export const numberOf = (versionId: string): number => Number(versionId.slice(0, versionId.indexOf("-")));
export const isEnd = (entry: OriginalEntry): boolean => entry.parameters.deactivated === true;

/**
 * Parts 3 and 5 for entries that carry on from `previous`, or from a first
 * entry when there is none. Signatures and identities are not looked at.
 */
export function checkEntries(values: readonly JsonValue[], previous?: OriginalEntry): OriginalEntry[] {
  if (values.length === 0) reject("3.1", "NO_ENTRIES", "there are no entries");
  const entries: OriginalEntry[] = [];
  for (const value of values) {
    checkValue(value);
    const entry = members(value, ["versionId", "versionTime", "parameters", "state", "proof"], [], "an entry");
    const text = canonicalize(entry);
    if (utf8Length(text) > LIMITS.entryBytes) reject("part 10", "ENTRY_TOO_LARGE", "an entry is over 65,536 bytes");
    if (text.includes(SCID_PLACEHOLDER)) reject("3.5", "PLACEHOLDER", "a finished entry still holds the placeholder");
    checkBody(bodyOf(entry), previous);
    checkProofs(entry.proof);
    previous = entry as unknown as OriginalEntry;
    entries.push(previous);
  }
  return entries;
}

/** An entry without `proof`, as it follows from the one before it: 3.3 to 3.6, part 5 and 8.1. */
export function checkBody(entry: JsonObject, previous: OriginalEntry | undefined): void {
  let scid: string;
  let before: string;
  let number = 1;
  if (!previous) {
    const parameters = members(entry.parameters, ["method", "scid"], [], "parameters");
    if (parameters.method !== METHOD) reject("3.3", "METHOD", "the method is not this one");
    if (!isFingerprint(parameters.scid)) return reject("3.5", "SCID", "the scid is not a fingerprint");
    scid = before = parameters.scid;
  } else {
    const parameters = members(entry.parameters, [], ["deactivated"], "parameters");
    if ("deactivated" in parameters && parameters.deactivated !== true) reject("3.3", "PARAMETERS", "deactivated is not true");
    if (isEnd(previous)) reject("5.2", "AFTER_END", "an entry follows the one that ended the Original");
    scid = previous.state.id.slice("did:og:".length);
    before = previous.versionId;
    number = numberOf(before) + 1;
  }
  const state = checkState(entry.state, scid);
  const time = timeOf(entry as { versionTime: unknown });
  if (entry.versionId !== `${number}-${vhHash({ ...entry, versionId: before })}`) reject("3.6", "CHAIN", `entry ${number} does not follow from the one before it`);
  if (!previous) {
    if (scidOf(entry, scid) !== scid) reject("3.5", "SCID", "the scid does not match the first entry");
  } else {
    if (time <= timeOf(previous)) reject("3.3", "TIME", "versionTime is not later than the one before");
    if (previous.state.btc !== undefined && state.btc !== previous.state.btc) reject("5.1", "SAT_CHANGED", "the sat was changed or left out after it was named");
    if (isEnd(entry as unknown as OriginalEntry) && !sameButAuthorVersion(state, previous.state)) reject("5.2", "END_CHANGES", "the entry that ends the Original also changes it");
  }
}

function sameButAuthorVersion(a: OriginalState, b: OriginalState): boolean {
  const form = (s: OriginalState) => canonicalize({ ...s, author: s.author.did } as unknown as JsonObject);
  return form(a) === form(b);
}

/** The 64 bytes a proof signs (12.4). */
export function signedBytes(body: JsonObject, proof: Omit<EntryProof, "proofValue">): Uint8Array {
  const out = new Uint8Array(64);
  const { type, cryptosuite, verificationMethod, proofPurpose } = proof;
  out.set(sha256(canonicalBytes({ type, cryptosuite, verificationMethod, proofPurpose })), 0);
  out.set(sha256(canonicalBytes(body)), 32);
  return out;
}

/** The DID document of a version, which is worked out and never stored (3.7). */
export function didDocument(state: OriginalState): JsonObject {
  return {
    id: state.id,
    controller: state.author.did,
    alsoKnownAs: [state.web, state.btc].filter((alias): alias is string => alias !== undefined),
    service: [{ id: "#files", type: "OriginalsFiles", serviceEndpoint: { ...state.resource } }],
  };
}
