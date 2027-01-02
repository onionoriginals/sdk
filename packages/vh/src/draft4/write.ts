/**
 * Signing one entry: parts 3, 4.6, 5 and 8.1. It takes two steps, because
 * 4.6 has the author see what they sign before they do: `prepareEntry` gives
 * a draft to show, and `signEntry` signs it.
 */
import { ed25519 } from "@noble/curves/ed25519.js";
import { ml_dsa44 } from "@noble/post-quantum/ml-dsa.js";
import { canonicalize, type JsonObject, type JsonValue } from "../json/index.js";
import { SCID_PLACEHOLDER, utf8Length, vhHash } from "../log/index.js";
import { World, type BitcoinEvidence } from "./bitcoin.js";
import { splitFile, type Tell } from "./carried.js";
import { writeCbor } from "./cbor.js";
import { checkBody, checkEntries, checkSize, checkState, checkValue, digestOf, fillScid, isEnd, namedSats, numberOf, openLog, parseSat, readLog, signedBytes, SUITES, textOf, timeOf, writeLog, type EntryProof, type OriginalEntry, type OriginalState, type Suite } from "./entries.js";
import { addressesIn, isCutShort, multikeyOf, proofValueOf, readWebsiteHistory, signingKeys, type IdentityEvidence, type IdentityVersion } from "./identity.js";
import { caught, LIMITS, METHOD, reject } from "./rules.js";

/** The sats in each output of a wallet. */
export interface Wallet {
  outputs: readonly (readonly string[])[];
}

/** What to change. A member that is null is removed, and one that is left out stays as it was (5.1). */
export interface Change {
  name?: string;
  /** With `mediaType`, unless that stays the same. */
  file?: Uint8Array;
  mediaType?: string;
  metadata?: JsonObject | null;
  web?: string | null;
  btc?: string;
  /** 5.2: end the Original. Nothing else can change with it. */
  end?: boolean;
}

export interface WriteRequest {
  /** The log so far, or null for a new Original. */
  log: Uint8Array | null;
  author: {
    did: string;
    /** The log of a website identity. A Bitcoin identity is read from `bitcoin`. */
    identity?: IdentityEvidence | null;
  };
  change: Change;
  /** Other logs that the author knows of: of this Original, or of any other. */
  copies?: readonly Uint8Array[];
  bitcoin: BitcoinEvidence | null;
  wallet: Wallet | null;
}

export type ChangedMember = "name" | "resource" | "metadata" | "web" | "btc" | "end";

/** An entry that is ready to sign. Show `shown` first (4.6). */
export interface Draft {
  shown: {
    /** The identifier of the Original. */
    original: string;
    changes: ChangedMember[];
    /** The version of the author's identity that the entry before this one names, and the one that this names. */
    identityVersion: { before: string | null; after: string };
    before: OriginalState | null;
    after: OriginalState;
  };
  /** What else the person has to be told. */
  tells: Tell[];
  /** The entry without `proof`. */
  body: JsonObject;
  /** The entries before it. */
  earlier: readonly OriginalEntry[];
  /** The identity version that the entry names, whose keys can sign it. */
  identity: IdentityVersion;
  world: World;
}

/** A log larger than this, as it would be inscribed, needs its sat soon: half an inscription is left at most. */
const NAME_A_SAT_BYTES = 175_000;
/** An entry has the present time (3.3), so a draft that waited longer than this is not signed. */
const DRAFT_MS = 10 * 60 * 1000;

const byNames = ["name", "resource", "metadata", "web", "btc"] as const;
const form = (value: JsonValue | undefined) => (value === undefined ? undefined : canonicalize(value));

/** The longest `proofValue` of each kind, to know an entry's size before it is signed. */
const longestValue = (suite: Suite) => "z".repeat(suite === "eddsa-jcs-2022" ? 89 : 1 + Math.ceil((SUITES[suite].signatureBytes * 4) / 3));
const proofWith = (id: string, suite: Suite): Omit<EntryProof, "proofValue"> => ({ type: "DataIntegrityProof", cryptosuite: suite, verificationMethod: id, proofPurpose: "assertionMethod" });

/** An entry as large as it can become when keys of this identity sign it. */
function largest(unsigned: JsonObject, identity: IdentityVersion, addresses: readonly string[]): JsonObject {
  const keys = [...signingKeys(identity.document, addresses)];
  const proof = (Object.keys(SUITES) as Suite[]).map((suite) => {
    const ids = keys.filter(([, key]) => key.suite === suite).map(([id]) => id);
    return { ...proofWith(ids.sort((a, b) => utf8Length(b) - utf8Length(a))[0] ?? "", suite), proofValue: longestValue(suite) };
  });
  return { ...unsigned, proof };
}

/** The size of a whole log as the metadata of one inscription. */
const asInscribed = (entries: readonly JsonObject[]): number => writeCbor({ entries: [...entries] }).length;

/** Work out the next entry. The time is always the present: no entry can be dated by hand. */
export async function prepareEntry(request: WriteRequest): Promise<Draft> {
  const { change, bitcoin } = request;
  const { did } = request.author;
  const histories = request.author.identity ? [await readWebsiteHistory(request.author.identity)] : [];
  const world = new World(bitcoin, histories);

  const earlier = request.log ? openLog(request.log) : [];
  const last = earlier.at(-1);
  if (last) {
    if (isEnd(last)) reject("5.2", "ENDED", "the Original has ended");
    if (last.state.author.did !== did) reject("4.2", "OTHER_AUTHOR", "the Original has another author");
    world.author(earlier);
    world.assertCarriesOn(earlier);
  }
  const history = (world.histories(did) ?? []).find((h) => addressesIn(h).includes(did));
  const identity = history?.at(-1);
  if (!history || !identity) return reject("4.1", "NO_IDENTITY", "the author's identity has no valid version that could be read");
  if (isCutShort(history)) reject("part 10", "IDENTITY_TOO_LONG", "the history of the author's identity is too long to read to its end");
  if (identity.ended) reject("4.1", "IDENTITY_ENDED", "the author's identity has ended");

  const state = nextState(last?.state, change, { did, versionId: identity.versionId });
  if (!last && change.end) reject("5.2", "NOTHING_TO_END", "there is no Original to end yet");
  checkValue(state, 2);
  if (canonicalize({ ...state, id: "" }).includes(SCID_PLACEHOLDER)) reject("3.5", "PLACEHOLDER", `the text ${SCID_PLACEHOLDER} cannot be used`);
  if (change.btc !== undefined && change.btc !== last?.state.btc) checkNewSat(change.btc, last?.state, request, world, did);

  const versionTime = new Date().toISOString();
  if (last && Date.parse(versionTime) <= timeOf(last)) reject("3.3", "TIME", "the entry before this one is not in the past, so the clock here or there was wrong");
  let body: JsonObject;
  if (last) {
    body = { versionId: last.versionId, versionTime, parameters: change.end ? { deactivated: true } : {}, state };
  } else {
    const draft: JsonObject = { versionId: SCID_PLACEHOLDER, versionTime, parameters: { method: METHOD, scid: SCID_PLACEHOLDER }, state };
    // The state is checked with a stand-in first, so that no scid is worked out for one that is refused.
    const standIn = `Qm${"1".repeat(44)}`;
    checkState({ ...state, id: `did:og:${standIn}` }, standIn);
    body = fillScid(draft, vhHash(draft));
  }
  body.versionId = `${last ? numberOf(last.versionId) + 1 : 1}-${vhHash(body)}`;
  checkBody(body, last);

  const after = body.state as unknown as OriginalState;
  const tells: Tell[] = [];
  if (after.btc === undefined || last?.state.btc === undefined) {
    // Whoever inscribes the log for the first time has to put all of it in one inscription.
    const log = [...(earlier as unknown as JsonObject[]), largest(body, identity, addressesIn(history))];
    const size = asInscribed(log);
    if (after.btc !== undefined) {
      if (size > LIMITS.inscriptionBytes) reject("part 10", "NAMED_TOO_LATE", "the log no longer fits in one inscription, so a sat named now could never be used");
    } else if (size > NAME_A_SAT_BYTES) {
      const { name, resource } = after;
      const smallest = { ...log[log.length - 1], state: { id: after.id, name, resource: resource as unknown as JsonObject, author: { ...after.author }, btc: "did:btco:0" } };
      tells.push(size + writeCbor(smallest).length > LIMITS.inscriptionBytes ? "too-late-for-bitcoin" : "name-a-sat-soon");
    }
  }
  return {
    shown: {
      original: after.id,
      changes: change.end ? ["end"] : byNames.filter((name) => form((last?.state as JsonObject | undefined)?.[name]) !== form((after as unknown as JsonObject)[name])),
      identityVersion: { before: last?.state.author.versionId ?? null, after: identity.versionId },
      before: last?.state ?? null,
      after,
    },
    tells,
    body,
    earlier,
    identity,
    world,
  };
}

function nextState(before: OriginalState | undefined, change: Change, author: OriginalState["author"]): JsonObject {
  const state: JsonObject = { id: `did:og:${SCID_PLACEHOLDER}`, ...(before as JsonObject | undefined), author };
  if (change.end) {
    if (Object.entries(change).some(([name, value]) => name !== "end" && value !== undefined)) reject("5.2", "END_CHANGES", "ending an Original cannot change it too");
    return state;
  }
  if (change.name !== undefined) state.name = change.name;
  if (change.file || change.mediaType !== undefined) {
    const resource: JsonObject = { ...(before?.resource as JsonObject | undefined) };
    if (change.mediaType !== undefined) resource.mediaType = change.mediaType;
    if (change.file) {
      if (splitFile(change.file).log !== undefined) reject("6.1", "LOG_BLOCK", "the file still has a log block on it");
      resource.size = change.file.length;
      resource.digest = digestOf(change.file);
    }
    state.resource = resource;
  }
  for (const name of ["metadata", "web"] as const) {
    const value = change[name];
    if (value === null) delete state[name];
    else if (value !== undefined) state[name] = value;
  }
  if (change.btc !== undefined) state.btc = change.btc;
  return state;
}

/** 8.1: what has to be true of a sat before an entry names it. That it is not the author's own is checked with the entry. */
function checkNewSat(sat: string, before: OriginalState | undefined, { bitcoin, wallet, copies }: WriteRequest, world: World, did: string): void {
  if (before?.btc !== undefined) reject("5.1", "SAT_NAMED", "the Original has a sat already, and it never changes");
  if (!parseSat(sat)) reject("12.3", "SAT", "that is not a did:btco sat");
  if (sat === did) reject("8.1", "OWN_SAT", "that is the sat of the author's identity");
  if (!wallet?.outputs.some((output) => output.includes(sat))) reject("8.1", "NOT_IN_WALLET", "the author's wallet does not hold that sat");
  if (!bitcoin || world.isUnread(sat)) reject("8.1", "SAT_UNREAD", "that sat could not be read, so it may already be in use");
  if (world.originalsOn(sat).length > 0) reject("8.1", "SAT_IN_USE", "an Originals inscription is already on that sat");
  if (before && world.allClaims().some((claim) => claim.log[0]?.state.id === before.id)) reject("8.1", "OTHER_SAT_NAMED", "this Original is already on another sat");
  if (before && world.allClaims().some((claim) => claim.sat !== sat && world.uncheckedClaim(claim.sat, before.id))) reject("8.1", "OTHER_SAT_NAMED", "this Original is on another sat too, where it cannot be checked yet");
  for (const copy of copies ?? []) {
    let raw;
    try {
      raw = readLog(textOf(copy));
    } catch (error) {
      caught(error);
      continue;
    }
    const named = namedSats(raw.entries);
    if (raw.id === before?.id ? named.some((other) => other !== sat) : named.includes(sat)) {
      reject("8.1", raw.id === before?.id ? "OTHER_SAT_NAMED" : "SAT_TAKEN", raw.id === before?.id ? "another branch of this Original names another sat" : "another Original names that sat");
    }
  }
}

// ---------------------------------------------------------------------------
// Keys and signing

/** One of the author's two keys. `sign` can ask a wallet or a key service. */
export interface AuthorKey {
  /** The key's id, as the identity's own document names it. */
  id: string;
  suite: Suite;
  /** Sign exactly these 64 bytes, as Ed25519 or as pure ML-DSA-44 with an empty context. */
  sign(message: Uint8Array): Uint8Array | Promise<Uint8Array>;
  /** When given, checked against the identity before anything is signed. */
  publicKey?: Uint8Array;
}

/** A key held in this process, from its 32-byte seed. */
export function keyFromSeed(id: string, suite: Suite, seed: Uint8Array): AuthorKey {
  if (suite === "eddsa-jcs-2022") return { id, suite, publicKey: ed25519.getPublicKey(seed), sign: (message) => ed25519.sign(message, seed) };
  const { publicKey, secretKey } = ml_dsa44.keygen(seed);
  return { id, suite, publicKey, sign: (message) => ml_dsa44.sign(message, secretKey) };
}

export interface SignedEntry {
  /** The whole new log, to store in place of the old one. */
  log: Uint8Array;
  entry: OriginalEntry;
}

/** Sign a draft with the author's two keys, one of each kind (4.3). What was signed is checked before it is given back. */
export async function signEntry(draft: Draft, keys: readonly AuthorKey[]): Promise<SignedEntry> {
  const { body, earlier, identity, world } = draft;
  if (keys.length !== 2 || keys[0].suite === keys[1].suite) reject("4.3", "KEYS", "an entry takes two keys, one of each kind");
  if (Math.abs(Date.now() - Date.parse(body.versionTime as string)) > DRAFT_MS) reject("3.3", "OLD_DRAFT", "the draft was made too long ago, so its time is no longer the present; prepare it again");
  const listed = signingKeys(identity.document, (world.histories((body.state as unknown as OriginalState).author.did) ?? []).flatMap(addressesIn));
  for (const { id, suite, publicKey } of keys) {
    const key = listed.get(id);
    if (key?.suite !== suite || (publicKey && multikeyOf(suite, publicKey) !== multikeyOf(suite, key.publicKey))) return reject("4.4", "KEY_NOT_LISTED", `the author's identity does not list ${id} as a key that can sign this`);
    if (identity.controlKeys.includes(key.multikey)) reject("4.4", "CONTROL_KEY", `${id} controls the author's identity itself, so it cannot sign an Original`);
  }
  const proofs = keys.map(({ id, suite }) => proofWith(id, suite));
  const longest = { ...body, proof: proofs.map((proof, i) => ({ ...proof, proofValue: longestValue(keys[i].suite) })) };
  if (utf8Length(canonicalize(longest)) > LIMITS.entryBytes) reject("part 10", "ENTRY_TOO_LARGE", "the entry would be over 65,536 bytes");
  checkSize([...(earlier as unknown as JsonObject[]), longest]);

  const proof: EntryProof[] = [];
  for (const [i, key] of keys.entries()) {
    const signature = await key.sign(signedBytes(body, proofs[i]));
    proof.push({ ...proofs[i], proofValue: proofValueOf(key.suite, signature) });
  }
  const entry = { ...body, proof } as unknown as OriginalEntry;
  const [checked] = checkEntries([entry as unknown as JsonObject], earlier.at(-1));
  world.author([checked], earlier);
  return { log: writeLog([...earlier, checked]), entry: checked };
}

/** Both steps at once, for a program with nobody to show the draft to. */
export async function writeEntry(request: WriteRequest, keys: readonly AuthorKey[]): Promise<SignedEntry & { draft: Draft }> {
  const draft = await prepareEntry(request);
  return { ...(await signEntry(draft, keys)), draft };
}
