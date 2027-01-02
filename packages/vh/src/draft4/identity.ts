/**
 * The author's identity and the two signatures: part 4. A history is read once
 * into numbered versions, and every check after that is against those.
 */
import { ml_dsa44 } from "@noble/post-quantum/ml-dsa.js";
import { base64urlnopad } from "@scure/base";
import { bytesToHex } from "@noble/hashes/utils.js";
import { multibaseDecode, multibaseEncode, sha256, verifyEd25519 } from "../crypto/index.js";
import { OriginalsError } from "../errors.js";
import { isJsonObject, parseJson, type JsonObject, type JsonValue } from "../json/index.js";
import { verifyLogText, type VerifiedEntry } from "../log/index.js";
import { didWebvh } from "../webvh/index.js";
import { joined } from "./cbor.js";
import { bodyOf, signedBytes, SUITES, isSuite, type OriginalEntry, type Suite } from "./entries.js";
import { caught, lacking, LIMITS, reject } from "./rules.js";

export interface IdentityVersion {
  versionId: string;
  document: JsonObject;
  /** The identity ended with this version (4.1). */
  ended: boolean;
  /** The keys that control a website identity's own log, as multibase text (4.4). */
  controlKeys: readonly string[];
}

/** The versions of one identity that one valid history holds, oldest first. */
export type IdentityHistory = readonly IdentityVersion[];

/** A website identity's log, and its witness file when it has one. */
export interface IdentityEvidence {
  log: Uint8Array;
  witness?: Uint8Array;
}

const utf8 = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true });

function decoded(bytes: Uint8Array): string | undefined {
  try {
    return utf8.decode(bytes);
  } catch {
    return undefined;
  }
}

/** How much of a website identity's log is read: far more than the 1,000 versions that an entry can name. */
const MOST_VERSIONS = 5_000;
const MOST_BYTES = 16 * 1024 * 1024;

/** Histories that went on past what is read. Whether their keys are still in use is then not known. */
const cutShort = new WeakSet<IdentityHistory>();
export const isCutShort = (history: IdentityHistory): boolean => cutShort.has(history);

/** The lines of a log that are read, and whether there are more. */
function start(text: string): { text: string; lines: number; more: boolean } {
  let end = 0;
  for (let lines = 0; lines < MOST_VERSIONS; lines++) {
    const next = text.indexOf("\n", end) + 1 || text.length;
    if (next > MOST_BYTES) return { text: text.slice(0, end), lines, more: true };
    if (next === text.length) return { text, lines: lines + 1, more: false };
    end = next;
  }
  return { text: text.slice(0, end), lines: MOST_VERSIONS, more: true };
}

/** Read a website identity's history by did:webvh's own rules. Only the entries before the first fault count. */
export async function readWebsiteHistory(evidence: IdentityEvidence): Promise<IdentityHistory> {
  const whole = decoded(evidence.log);
  if (whole === undefined) return [];
  const { text, lines, more } = start(whole);
  let witnessFile: unknown;
  if (evidence.witness && evidence.witness.length <= MOST_BYTES) {
    try {
      witnessFile = parseJson(decoded(evidence.witness) ?? "");
    } catch (error) {
      if (!(error instanceof OriginalsError)) throw error;
    }
  }
  const { entries } = await verifyLogText(text, { specialisation: didWebvh, witnessFile });
  const history = entries.map(({ entry, active }: VerifiedEntry) => ({
    versionId: entry.versionId,
    document: entry.state,
    ended: active.deactivated,
    controlKeys: active.updateKeys,
  }));
  if (more && history.length === lines) cutShort.add(history);
  return history;
}

/** What is asked of a history again and again, worked out once. */
interface Index {
  /** Every address it has had. */
  addresses: string[];
  /** The place of each version. */
  places: Map<string, number>;
  /** The keys that can sign, for the versions that were asked for. */
  keys: Map<number, Map<string, IdentityKey>>;
}
const indexes = new WeakMap<IdentityHistory, Index>();
function indexOf(history: IdentityHistory): Index {
  let index = indexes.get(history);
  if (!index) {
    const addresses = [...new Set(history.map((v) => v.document.id).filter((id): id is string => typeof id === "string"))];
    index = { addresses, places: new Map(), keys: new Map() };
    for (const [i, { versionId }] of history.entries()) if (!index.places.has(versionId)) index.places.set(versionId, i);
    indexes.set(history, index);
  }
  return index;
}
export const addressesIn = (history: IdentityHistory): readonly string[] => indexOf(history).addresses;

/** The keys that can sign for one version of a history (4.4). */
function keysAt(history: IdentityHistory, place: number): Map<string, IdentityKey> {
  const { addresses, keys } = indexOf(history);
  let found = keys.get(place);
  if (!found) keys.set(place, (found = signingKeys(history[place].document, addresses)));
  return found;
}
export const scidIn = (did: string): string => did.split(":")[2] ?? "";

/** The histories that hold this identity: for a website, those that carry its scid (4.2). */
export function historiesOf(did: string, histories: readonly IdentityHistory[]): IdentityHistory[] {
  return histories.filter((h) => addressesIn(h).some((id) => id.startsWith("did:webvh:") && scidIn(id) === scidIn(did)));
}

/** The histories that are not just the start of another. Two or more disagree (4.5). */
export function longestHistories(histories: readonly IdentityHistory[]): IdentityHistory[] {
  const kept: IdentityHistory[] = [];
  for (const history of [...histories].sort((a, b) => b.length - a.length)) {
    if (!kept.some((other) => history.every((v, i) => v.versionId === other[i].versionId))) kept.push(history);
  }
  return kept;
}

// ---------------------------------------------------------------------------
// Keys and signatures (4.4, 12.4)

/** The bytes of a multibase value, or undefined. `most` keeps a long base58 value from costing time. */
function unmultibase(value: unknown, base: "z" | "u", most: number): Uint8Array | undefined {
  if (typeof value !== "string" || value[0] !== base || value.length > most) return undefined;
  try {
    return base === "z" ? multibaseDecode(value) : base64urlnopad.decode(value.slice(1));
  } catch {
    return undefined;
  }
}

/** A public key as a Multikey (12.4). */
export function multikeyOf(suite: Suite, publicKey: Uint8Array): string {
  const bytes = joined([Uint8Array.from(SUITES[suite].prefix), publicKey]);
  return suite === "eddsa-jcs-2022" ? multibaseEncode(bytes) : `u${base64urlnopad.encode(bytes)}`;
}

/** A signature as a `proofValue` (12.4). */
export const proofValueOf = (suite: Suite, signature: Uint8Array): string => (suite === "eddsa-jcs-2022" ? multibaseEncode(signature) : `u${base64urlnopad.encode(signature)}`);

export interface IdentityKey {
  suite: Suite;
  publicKey: Uint8Array;
  multikey: string;
}

/**
 * The keys a document lets sign, by absolute id: written in the document,
 * controlled by its own identity, and listed under `assertionMethod` (4.4).
 * `addresses` are the identity's other addresses in the same valid history.
 */
export function signingKeys(document: JsonObject, addresses: readonly string[] = []): Map<string, IdentityKey> {
  const did = typeof document.id === "string" ? document.id : "";
  const absolute = (id: JsonValue | undefined): string | undefined => (typeof id !== "string" ? undefined : id.startsWith("#") ? did + id : id);
  const methods = Array.isArray(document.verificationMethod) ? [...document.verificationMethod] : [];
  const listed = new Set<string | undefined>();
  for (const item of Array.isArray(document.assertionMethod) ? document.assertionMethod : []) {
    if (isJsonObject(item)) methods.push(item);
    listed.add(absolute(isJsonObject(item) ? item.id : item));
  }
  const keys = new Map<string, IdentityKey>();
  for (const method of methods) {
    if (!isJsonObject(method) || method.type !== "Multikey") continue;
    const id = absolute(method.id);
    if (id === undefined || !listed.has(id)) continue;
    if (typeof method.controller !== "string" || (method.controller !== did && !addresses.includes(method.controller))) continue;
    for (const [suite, { base, prefix, keyBytes }] of Object.entries(SUITES) as [Suite, (typeof SUITES)[Suite]][]) {
      const bytes = unmultibase(method.publicKeyMultibase, base, 2 * (keyBytes + 2));
      if (bytes?.length !== keyBytes + 2 || bytes[0] !== prefix[0] || bytes[1] !== prefix[1]) continue;
      keys.set(id, { suite, publicKey: bytes.subarray(2), multikey: method.publicKeyMultibase as string });
    }
  }
  return keys;
}

/** Answers held from earlier checks: the same entry is often in several copies, and ML-DSA takes milliseconds. */
const answers = new Map<string, boolean>();
const MAX_ANSWERS = 4_096;

/** Is this the key's signature over `message`? Strict Ed25519 (12.4), or pure ML-DSA-44 with an empty context. */
export function verifySignature(suite: Suite, publicKey: Uint8Array, message: Uint8Array, signature: Uint8Array): boolean {
  if (publicKey.length !== SUITES[suite].keyBytes || signature.length !== SUITES[suite].signatureBytes) return false;
  const asked = bytesToHex(sha256(joined([Uint8Array.from(SUITES[suite].prefix), publicKey, message, signature])));
  let answer = answers.get(asked);
  if (answer === undefined) {
    if (suite === "eddsa-jcs-2022") answer = verifyEd25519(publicKey, message, signature);
    else {
      try {
        answer = ml_dsa44.verify(signature, message, publicKey);
      } catch {
        answer = false;
      }
    }
    if (answers.size >= MAX_ANSWERS) answers.delete(answers.keys().next().value!);
    answers.set(asked, answer);
  }
  return answer;
}

/** 4.4 for one entry. Returns the two keys that signed it. Throws a gap when the version it names is not held. */
function checkSigned(entry: OriginalEntry, did: string, histories: readonly IdentityHistory[]): IdentityKey[] {
  // The checks that need no identity version come first (8.6).
  const body = bodyOf(entry);
  const signed = entry.proof.map((proof) => {
    const suite = proof.cryptosuite;
    if (!isSuite(suite)) return reject("4.3", "PROOF_SUITES", "a proof is of another kind");
    const { base, signatureBytes } = SUITES[suite];
    const signature = unmultibase(proof.proofValue, base, 2 * signatureBytes);
    if (signature?.length !== signatureBytes) return reject("12.4", "SIGNATURE_FORM", "a signature is not written as 12.4 says, or has another size");
    const identity = proof.verificationMethod.split("#")[0];
    const same = identity === did || (did.startsWith("did:webvh:") && identity.startsWith("did:webvh:") && scidIn(identity) === scidIn(did));
    if (!same) reject("4.4", "OTHER_IDENTITY", "a proof names a key of another identity");
    return { suite, signature, method: proof.verificationMethod, message: signedBytes(body, proof) };
  });

  const { versionId } = entry.state.author;
  const holding = histories.filter((h) => indexOf(h).places.has(versionId));
  if (holding.length === 0) lacking("8.6", "NO_IDENTITY_VERSION", `the identity version ${versionId} was not found`);
  // 4.2: the address the log names and the version have to be in one valid history.
  const history = holding.find((h) => addressesIn(h).includes(did));
  if (!history) return lacking("4.2", "NO_IDENTITY_HISTORY", `no history that was found holds both ${did} and its version ${versionId}`);
  const index = indexOf(history).places.get(versionId)!;
  if (index >= LIMITS.identityVersions) lacking("part 10", "IDENTITY_TOO_LONG", "the identity version is over the limit of 1,000");
  if (history.slice(0, index + 1).some((v) => v.ended)) reject("4.4", "IDENTITY_ENDED", "the author's identity had ended at that version");

  const version = history[index];
  const keys = keysAt(history, index);
  return signed.map(({ suite, signature, method, message }) => {
    const key = keys.get(method);
    if (key?.suite !== suite) return reject("4.4", "KEY_NOT_LISTED", `${method} is not a key of the right kind that the author's identity lists for signing`);
    if (version.controlKeys.includes(key.multikey)) reject("4.4", "CONTROL_KEY", "a proof uses a key that controls the identity's own log");
    if (!verifySignature(suite, key.publicKey, message, signature)) reject("4.4", "SIGNATURE", "a signature is not valid");
    return key;
  });
}

/** The place of an identity version among its versions, or undefined when `versionId` does not say. */
function versionNumber(did: string, versionId: string): number | undefined {
  const match = did.startsWith("did:btco:") ? (versionId.startsWith(`${did}/`) ? /^(0|[1-9][0-9]{0,14})$/.exec(versionId.slice(did.length + 1)) : null) : /^([1-9][0-9]{0,14})-./.exec(versionId);
  return match ? Number(match[1]) : undefined;
}

export interface SignedBy {
  /** The keys of the last entry. */
  keys: IdentityKey[];
  /** Every history of the author that was used, without those that are the start of another. */
  histories: IdentityHistory[];
}

/**
 * Part 4 for `entries`, which carry on from `earlier`. Every entry is checked
 * before a gap is reported, because a fault in any of them settles the matter
 * (8.6). `complete` says that `histories` hold every version there is, so one
 * that is not there does not exist.
 */
export function checkAuthor(entries: readonly OriginalEntry[], earlier: readonly OriginalEntry[], histories: readonly IdentityHistory[] | undefined, complete: boolean): SignedBy {
  const all = [...earlier, ...entries];
  const { did } = all[0].state.author;
  let newest = -1;
  for (const { state: { author } } of all) {
    if (author.did !== did) reject("4.2", "AUTHOR_CHANGED", "an entry names another author");
    const number = versionNumber(did, author.versionId);
    if (number === undefined) continue;
    if (number < newest) reject("4.2", "OLDER_IDENTITY_VERSION", "an entry names an older identity version than one before it");
    newest = number;
  }
  let gap: Error | undefined;
  let keys: IdentityKey[] = [];
  for (const entry of entries) {
    try {
      keys = checkSigned(entry, did, histories ?? []);
    } catch (error) {
      const { gap: lacks, code } = caught(error);
      if (!lacks) throw error;
      if (complete && code === "NO_IDENTITY_VERSION") reject("8.6", "NO_SUCH_IDENTITY_VERSION", "the entry names an identity version that does not exist at that point");
      gap ??= error as Error;
    }
  }
  if (!histories) lacking("8.6", "IDENTITY_NOT_READ", `the sat of the author's identity, ${did}, could not be read`);
  if (gap !== undefined) throw gap;
  return { keys, histories: longestHistories(histories) };
}

/** 4.5: why the last entry's keys no longer stand in the newest version of every history, or undefined when they do. */
export function notInUse({ keys, histories }: SignedBy): string | undefined {
  for (const history of histories) {
    const version = history.at(-1);
    if (!version) continue;
    if (version.ended) return "the author's identity has ended";
    if (isCutShort(history)) return `the history of the author's identity goes on after the ${history.length} versions that were read`;
    const listed = new Set([...keysAt(history, history.length - 1).values()].map((key) => key.multikey));
    if (!keys.every((key) => listed.has(key.multikey))) return "a key of the last entry is no longer in use";
  }
  return undefined;
}
