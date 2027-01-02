/**
 * Shared-host saves (P6.7): one Original's asset log, in the hosted layout
 * (hosted-layout.ts), accepting entries from any authorized signer.
 *
 *   POST /api/originals/submit/<encoded site key>
 *     site key  <host>/<user-slug>/o-<name>, the alias's #files base without its scheme
 *     body      { original, entry, resources: { <digest>: <base64> }, identities: [{ did, log, witness? }], parents?: [{ did, log }] }
 *     200       { status: "accepted" | "already-accepted", checkpoint, head }
 *     409       { status: "stale-parent", error: "stale_parent", head }
 *     400 malformed · 401 not signed in · 403 caller not authorized · 404 not hosted · 413 too large
 *     422 the entry does not verify against the head, its bytes are missing or wrong, or the Original is anchored
 *
 * In the order P6.7 sets:
 *
 * 1. An entry byte-identical to a line of the accepted log is already
 *    accepted: its checkpoint and the current head are returned, with no
 *    append and no conflict, however far the head has moved (P6.4).
 * 2. An anchored Original takes no saves (P9.12): once the accepted log or the
 *    entry lists a did:btco alias, only inscriptions on that sat count as its
 *    history, so the host refuses the entry (422 original_anchored, naming the
 *    sat) rather than accept an append as if it were accepted history. The
 *    anchoring entry itself counts only once inscribed (P9.10), so it is
 *    refused too.
 * 3. Otherwise the entry's parent must be the accepted head: its versionId
 *    must hash over the entry with the head's versionId (VH-Log chaining). An
 *    entry that chains to any other entry, to none, or that was changed after
 *    signing, does not extend the head and is a stale-parent conflict naming
 *    the head.
 * 4. Cheap checks come first, before any signer DID log is verified (C7,
 *    r4 #4): the entry carries one proof, by the signer it names, who is the
 *    author or holds a grant in the head's state (422 signer_not_authorized);
 *    the stored or submitted signer DID log, read without verifying it, shows
 *    the named version and key (422 identity_missing or
 *    signer_version_unavailable otherwise, r2 #8); and the proof verifies
 *    with that key (422 proof_invalid).
 *    Identity evidence for each signer is then the DID log the host would
 *    use: the verified prefix of the one it holds, or a submitted log that
 *    verifies, every line, as that DID's own log and extends that verified
 *    prefix (it also replaces a stored log that does not verify, the repair
 *    path). A submitted log that does not verify is refused (422
 *    identity_log_invalid), one that diverges too (422
 *    identity_evidence_conflict). A submitted witness file is used, and
 *    stored with the log, only when the log does not verify with the stored
 *    file and verifies completely with the submitted one, so a did:webvh 1.0
 *    file pruned to the latest proof per witness is accepted; a file that
 *    would not be written is not judged. It counts in the identity byte cap
 *    (08d review r2 #6, #7, r4 #3). The verified log must again show the
 *    named version and key, with the proof verifying. Then
 *    the head log plus the entry must verify under the profile
 *    (`verifyOriginal`: VH history, author binding and, through it, any
 *    editor rule the profile has; complete identity evidence), and every
 *    resource the entry introduces must arrive with bytes matching its
 *    digest.
 *    For a child Original (P5.24, P5.25), the verification also needs each
 *    parent Original's log through the pins, with its signers' DID logs, as
 *    an evidence package carries them (P7.1, P14.10): the parent log the host
 *    holds under `parents/<hex sha256 of its did:vh>/did.jsonl`, or a
 *    submitted one that extends it line by line (a submitted log that the
 *    held one extends leaves the held one in use; one that diverges from it
 *    is refused, 422 parent_evidence_conflict). The parent's signers' logs
 *    are judged exactly as the child's signers' are. Without the parent's log
 *    through the pin, the entry is incomplete and refused (422 entry_invalid,
 *    `PARENT_EVIDENCE_MISSING` or `PARENT_VERSION_MISSING`), never accepted;
 *    a pin that goes backwards or names another branch is rejected, and so is
 *    an inherited grant that does not cover the change, as `verifyOriginal`
 *    decides (P5.24, P5.25, P5.28).
 * 5. The entry must not be historically authorized only (P7.9): one signed
 *    by a key the latest verified state of its signer's DID no longer lists,
 *    by an editor whose DID is deactivated, or once the author DID is
 *    deactivated (P6.5, P5.18), or one an inherited grant alone authorizes
 *    while the parent's latest state the host holds no longer grants it, is
 *    forked or is deactivated (P5.26), is refused (422
 *    entry_historically_authorized_only, with the reason). No unanchored
 *    Original is ever current (P7.10), so being current is not asked of it;
 *    an earlier entry that has since become historically authorized only
 *    does not refuse a new one.
 * 6. Durable before visible (P6.2): new resource bytes and signer DID logs are
 *    written first (each an fsynced atomic replace), then the asset log, the
 *    commit point that publishes the new head, then the manifest naming it.
 *    Once the log is written the save is accepted, whatever happens to the
 *    manifest: a manifest a step behind is repaired by the next request for
 *    the Original. Resource bytes are served only once the accepted log lists
 *    them (originals-store.ts), so a save that fails before the log write
 *    publishes nothing.
 *
 * Bounds (PROVISIONAL): the body is read with a byte counter (body.ts); at
 * most SUBMISSION_LIMITS.identities signer DID logs of identityBytes each,
 * one resource version per submission (P4.1, originals-spec #53), and at most
 * SUBMISSION_LIMITS.parents parent logs (the nesting limit, P14.13) of
 * parentBytes each; at most SUBMISSION_LIMITS.queued submissions waiting per
 * Original (503 busy past that).
 *
 * The host stores the exact submitted line. It never re-signs, rebases,
 * reorders or changes a submission, and a refused one writes nothing.
 *
 * Atomicity: one in-process queue per Original serializes submissions, and
 * the head comparison and the log replace run in one synchronous step that
 * first re-reads the log, and the signer DID logs and resources verification
 * used, so an owner's upload in between makes the submission start over
 * rather than race (P1). This assumes ONE server process per
 * data directory, which serve.ts enforces with its instance lock
 * (instance-lock.ts). Several instances would need a shared compare-and-swap
 * on the head: a database row or object-store conditional write keyed by the
 * Original, or a lock service, held across the compare and the log replace.
 *
 * Who may call (owner decision of 22 October 2026): the signed entry, not
 * the account, authorizes the change (P5.4, P6.7). The account only decides
 * who may spend the namespace owner's quota and make the host read a body.
 * The caller must be the namespace owner, or an account whose landing DID the
 * head state names as the author or a granted editor (P5.15): a did:webvh on
 * the Original's host whose one path segment is the account's slug, a
 * namespace only that account can write (originals-routes.ts `hostPut`).
 * For a child Original, a grant in a parent log the host holds also names an
 * editor (P5.24): before the body is read any version of a held parent log
 * counts, and in the queue the parent's state at the pin the entry names
 * (PROVISIONAL: a grant only in a parent version the host does not yet hold
 * names nobody until a save brings that version, or the owner relays it).
 * A byte-identical retry wins over a revoked grant (owner decision of
 * 23 October 2026; P6.7, C12-128): it is acknowledged when the caller was
 * allowed at the matching entry's parent, named by that parent's state (which
 * names any valid signer of the entry, P5.16, P5.17), so an editor whose
 * acknowledgement was lost still learns its entry was accepted after the author revoked its grant. Only new
 * appends are gated by the head. Before the body is read, a caller that no
 * line of the hosted log names is refused (403 caller_not_authorized); the
 * precise check runs in the queued attempt, after the byte-identical match is
 * found and against the head a new append would extend (P1), so a grant
 * removed meanwhile counts. Every refusal of a caller is the same 403. That is
 * hygiene, not confidentiality: the hosted log itself is public. Accepted
 * files stay the namespace owner's and count against the owner's quota.
 */
import { verifyProof, type DataIntegrityProof } from '@originals/vh/crypto';
import { parseJson, isJsonObject, type JsonObject } from '@originals/vh/json';
import { vhHash } from '@originals/vh/log';
import { parseDidWebvh } from '@originals/vh/webvh';
import { ORIGINALS_LIMITS, btcoAliasOf, resourceDigestAsync, verifyOriginal, type AuthorDidEvidence, type OriginalsReport } from '@originals/vh/originals';
import { parentDidOf, parentPath, signerPath } from '@originals/sdk/originals';
import { json } from './router.js';
import { deeperThan, logPrefix, MAX_WITNESS_DEPTH, parseWitnessFile, signedMediaType, verifiedSignerLog } from './hosted-layout.js';
import { storeFullBody, type OriginalsStore } from './originals-store.js';

const DIGEST = /^z[1-9A-HJ-NP-Za-km-z]{40,60}$/;
const BASE64 = /^[A-Za-z0-9+/]*={0,2}$/;
const VERSION_ID = /^(\d+)-(.+)$/;
const DID_VH = /^did:vh:[1-9A-HJ-NP-Za-km-z]{16,64}$/;
const decoder = new TextDecoder('utf-8', { fatal: true });
const encoder = new TextEncoder();

/** PROVISIONAL bounds on one submission and on the queue for one Original. */
export const SUBMISSION_LIMITS = Object.freeze({
  /**
   * Every member of a signer set and every editor a state can grant (P5.15,
   * P5.19, P7.7), for the Original and, for a child, for its parents (P5.25).
   * The body cap bounds what they add up to.
   */
  identities: 2 * (ORIGINALS_LIMITS.authors + ORIGINALS_LIMITS.editors),
  identityBytes: 2 * 1024 * 1024,
  /** An entry names at most one new resource version (P4.1, P14.4; originals-spec #53). */
  resources: 1,
  /** Parent Originals, from the child to its furthest ancestor (P5.25, P7.7, P14.13). */
  parents: ORIGINALS_LIMITS.parents,
  /** Bytes of one parent's log; the body cap bounds them all together. */
  parentBytes: 8 * 1024 * 1024,
  queued: 8,
});

export interface ParsedSubmission {
  original: string;
  /** The exact line submitted. */
  entry: string;
  parsed: JsonObject & { versionId: string };
  resources: Map<string, Uint8Array>;
  identities: AuthorDidEvidence[];
  /** A child Original's parent logs through the pins, as submitted (P5.25). */
  parents: Array<{ did: string; log: string }>;
}

type Refusal = { http: number; body: Record<string, unknown> };
type Outcome = Refusal | 'again';

function refuse(http: number, error: string, extra: Record<string, unknown> = {}): Refusal {
  return { http, body: { error, ...extra } };
}

/** Parse and shape-check a submission body, or say why it is malformed (400). */
export function parseSubmission(text: string): ParsedSubmission | Refusal {
  let body: unknown;
  try {
    body = JSON.parse(text);
  } catch {
    return refuse(400, 'bad_request');
  }
  const b = body as Record<string, unknown>;
  if (!isJsonObject(body as never) || typeof b.original !== 'string' || typeof b.entry !== 'string' || b.entry.includes('\n')) return refuse(400, 'bad_request');
  let parsed: unknown;
  try {
    parsed = parseJson(b.entry);
  } catch {
    return refuse(400, 'entry_invalid');
  }
  // The host stores and compares the exact line, so it must be the compact form every writer produces.
  if (!isJsonObject(parsed as never) || JSON.stringify(parsed) !== b.entry) return refuse(400, 'entry_not_canonical');
  const p = parsed as JsonObject;
  if (typeof p.versionId !== 'string' || !VERSION_ID.test(p.versionId)) return refuse(400, 'entry_invalid');
  const resources = new Map<string, Uint8Array>();
  const raw = b.resources ?? {};
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return refuse(400, 'bad_request');
  if (Object.keys(raw as Record<string, unknown>).length > SUBMISSION_LIMITS.resources) return refuse(400, 'too_many_resources');
  for (const [digest, value] of Object.entries(raw as Record<string, unknown>)) {
    if (!DIGEST.test(digest) || typeof value !== 'string' || !BASE64.test(value)) return refuse(400, 'bad_request');
    const bytes = new Uint8Array(Buffer.from(value, 'base64'));
    if (Buffer.from(bytes).toString('base64') !== value) return refuse(400, 'bad_request');
    resources.set(digest, bytes);
  }
  const identities: AuthorDidEvidence[] = [];
  const ids = b.identities ?? [];
  if (!Array.isArray(ids)) return refuse(400, 'bad_request');
  if (ids.length > SUBMISSION_LIMITS.identities) return refuse(400, 'too_many_identities');
  for (const i of ids as Array<Record<string, unknown>>) {
    if (typeof i !== 'object' || i === null || typeof i.did !== 'string' || typeof i.log !== 'string') return refuse(400, 'bad_request');
    // A witness file nests no deeper than a hosted one may (#965 r5, finding 3), so measuring it never throws.
    if (i.witness !== undefined && deeperThan(i.witness, MAX_WITNESS_DEPTH)) return refuse(400, 'identity_witness_invalid', { did: i.did });
    // The log and its witness file count together (#08d review r2 #7).
    const witnessBytes = i.witness === undefined ? 0 : encoder.encode(JSON.stringify(i.witness)).length;
    if (encoder.encode(i.log).length + witnessBytes > SUBMISSION_LIMITS.identityBytes) return refuse(413, 'identity_too_large', { did: i.did });
    identities.push({ did: i.did, log: i.log, ...(i.witness !== undefined ? { witness: i.witness } : {}) });
  }
  const parents: Array<{ did: string; log: string }> = [];
  const ps = b.parents ?? [];
  if (!Array.isArray(ps)) return refuse(400, 'bad_request');
  if (ps.length > SUBMISSION_LIMITS.parents) return refuse(400, 'too_many_parents');
  for (const parent of ps as Array<Record<string, unknown>>) {
    if (typeof parent !== 'object' || parent === null || Array.isArray(parent) || Object.keys(parent).length !== 2) return refuse(400, 'bad_request');
    if (typeof parent.did !== 'string' || !DID_VH.test(parent.did) || typeof parent.log !== 'string') return refuse(400, 'bad_request');
    if (parents.some((q) => q.did === parent.did)) return refuse(400, 'bad_request');
    if (encoder.encode(parent.log).length > SUBMISSION_LIMITS.parentBytes) return refuse(413, 'parent_too_large', { did: parent.did });
    parents.push({ did: parent.did, log: parent.log });
  }
  return { original: b.original, entry: b.entry, parsed: p as ParsedSubmission['parsed'], resources, identities, parents };
}

/** The signed-in account submitting: its JWT `sub` and its namespace slug. */
export interface Caller {
  sub: string;
  slug: string;
}

/**
 * True when `did` is the landing DID of the account whose namespace is
 * `<host>/<slug>/`: a did:webvh on `host` whose one path segment is `slug`.
 */
export function namesAccount(did: string, host: string, slug: string): boolean {
  // A cheap necessary condition before parsing: with nothing percent-encoded, the one path segment
  // is the DID's last `:`-separated component, so it must end with `:<slug>`.
  if (!did.includes('%') && !did.endsWith(`:${slug}`)) return false;
  try {
    const parts = parseDidWebvh(did);
    return `${parts.host}${parts.port ? `:${parts.port}` : ''}`.toLowerCase() === host.toLowerCase() && parts.path.length === 1 && parts.path[0] === slug;
  } catch {
    return false;
  }
}

type Ref = { did?: unknown; verificationMethod?: unknown; versionId?: unknown };
type StateRefs = { author?: Ref | Ref[]; editor?: Ref; asset?: { editors?: Array<{ did?: unknown }>; authors?: { dids?: unknown } } };

/** The author references a state names: its one author, or each signer of a set Original (P5.19). */
function authorRefs(state: StateRefs | Record<string, unknown> | undefined): Ref[] {
  const author = (state as StateRefs | undefined)?.author;
  return Array.isArray(author) ? author : author === undefined ? [] : [author];
}

/** The members of a state's signer set (P5.19), or its one author. */
function membersOf(state: StateRefs | undefined): unknown[] {
  const dids = state?.asset?.authors?.dids;
  return Array.isArray(dids) ? dids : authorRefs(state).map((r) => r?.did);
}

/**
 * The DIDs the state at `line` names as author, signer set member or granted editor (P5.15; plan
 * 050 §1); none for no line. Any valid signer of the next entry is among them, or is a member that
 * entry adds and that signs it: the author is fixed, a set's signers are its members, and an
 * editor needs a grant in its parent's state (P5.16, P5.17).
 */
function allowedAt(line: string | undefined): unknown[] {
  const state = line === undefined ? undefined : (lineState(line) as StateRefs | undefined);
  const editors = Array.isArray(state?.asset?.editors) ? state.asset.editors : [];
  return [...membersOf(state), ...editors.map((g) => g?.did)];
}

/** The pin a line's state names, `asset.parent.versionId`, if any (P5.24). */
function pinOf(line: string | undefined): string | undefined {
  const parent = (lineState(line ?? '')?.asset as { parent?: { versionId?: unknown } } | undefined)?.parent;
  return typeof parent?.versionId === 'string' ? parent.versionId : undefined;
}

/**
 * The editor DIDs a parent Original's log grants (P5.24): at the version
 * `pin`, or at any version when `pin` is undefined. Read without verifying:
 * this only decides who may make the host read or verify a body, and the
 * verification that follows decides the entry.
 */
function parentGrantees(logs: Array<string | null | undefined>, pin?: string): unknown[] {
  const out: unknown[] = [];
  for (const log of logs) {
    if (!log) continue;
    for (const line of log.trimEnd().split('\n')) {
      let versionId: unknown;
      try {
        versionId = (JSON.parse(line) as { versionId?: unknown }).versionId;
      } catch {
        continue;
      }
      if (pin !== undefined && versionId !== pin) continue;
      const editors = (lineState(line) as StateRefs | undefined)?.asset?.editors;
      if (Array.isArray(editors)) for (const g of editors) out.push(g?.did);
    }
  }
  return out;
}

/** Null when `caller` owns the namespace or one of `dids` is its landing DID; otherwise a 403, the same whatever the reason. */
function callerRefusal(siteKey: string, owner: string, dids: Iterable<unknown>, caller: Caller): Refusal | null {
  if (owner === caller.sub) return null;
  const host = siteKey.split('/')[0];
  // Each distinct DID is matched once.
  const named = [...new Set(dids)].some((did) => typeof did === 'string' && namesAccount(did, host, caller.slug));
  return named ? null : refuse(403, 'caller_not_authorized');
}

/** True when `entry` is the next entry after the entry whose versionId is `head` (VH-Log chaining). */
function extendsHead(entry: ParsedSubmission['parsed'], head: string): boolean {
  const id = VERSION_ID.exec(entry.versionId);
  const h = VERSION_ID.exec(head);
  if (!id || !h || Number(id[1]) !== Number(h[1]) + 1) return false;
  const { proof: _proof, ...unsigned } = entry;
  try {
    return vhHash({ ...unsigned, versionId: head }) === id[2];
  } catch {
    return false;
  }
}

function lineState(line: string): Record<string, unknown> | undefined {
  try {
    const entry = JSON.parse(line) as { state?: unknown };
    return typeof entry.state === 'object' && entry.state !== null ? (entry.state as Record<string, unknown>) : undefined;
  } catch {
    return undefined;
  }
}

/** The sat a state's did:btco alias names, if it lists one: the Original is anchored from that entry on (P9.10). */
function satOf(state: Record<string, unknown> | undefined): string | undefined {
  const asset = state?.asset as { aliases?: unknown } | undefined;
  return Array.isArray(asset?.aliases) ? btcoAliasOf(asset.aliases.filter((a): a is string => typeof a === 'string')) : undefined;
}

/** Every DID that signs the log's entries: the author, each signer of a set Original (P5.19), and an editor where an entry names one (P5.16). */
function signerDids(lines: string[]): string[] {
  const dids = new Set<string>();
  for (const line of lines) {
    const state = lineState(line) as StateRefs | undefined;
    for (const ref of [...authorRefs(state), state?.editor]) {
      const did = ref?.did;
      if (typeof did === 'string') dids.add(did);
    }
  }
  return [...dids];
}

/** Every DID the log's entries name as an author: the author, or each signer of a set Original (P5.19). */
function authorDids(lines: string[]): Set<string> {
  const dids = new Set<string>();
  for (const line of lines) for (const ref of authorRefs(lineState(line))) if (typeof ref?.did === 'string') dids.add(ref.did);
  return dids;
}

/**
 * P14.10 (P7.1, P7.4): what a hosted snapshot of `lines` lacks: each resource
 * version the report finds missing, then each signer DID history the host
 * does not hold (`hosted`), the author's first, with its role. Completeness
 * is judged from both, never from resources alone.
 */
export function hostedMissing(lines: string[], report: OriginalsReport, hosted: (did: string) => boolean): Array<Record<string, unknown>> {
  const out: Array<Record<string, unknown>> = report.resources.missing.map((v) => ({ kind: 'resource', version: v.version, digest: v.digest, versionId: v.versionId }));
  const authors = authorDids(lines);
  for (const did of signerDids(lines)) {
    if (!hosted(did)) out.push({ kind: 'identity', did, role: authors.has(did) ? 'author' : 'editor' });
  }
  return out;
}

/**
 * The proof check that needs no history verification (C7): the signer's key
 * at the version the entry names, read from `log`, verifies the entry's
 * proof by that signer: its one proof, or for a set Original the proof at the
 * signer's position (P5.22). Undefined when `log` does not show that
 * version or key, which full verification then decides; false when the key
 * is there and the proof does not verify with it, which full verification
 * would refuse too.
 */
function proofVerifies(entry: JsonObject, signer: { verificationMethod: string; versionId: string }, log: string, index = 0, count = 1): boolean | undefined {
  const proofs = entry.proof;
  if (!Array.isArray(proofs) || proofs.length !== count || !isJsonObject(proofs[index])) return false;
  const proof = proofs[index] as unknown as DataIntegrityProof;
  if (proof.verificationMethod !== signer.verificationMethod) return false;
  let document: Record<string, unknown> | undefined;
  for (const line of log.split('\n')) {
    if (!line.trim()) continue;
    try {
      const version = JSON.parse(line) as { versionId?: unknown; state?: unknown };
      if (version.versionId === signer.versionId && isJsonObject(version.state as never)) document = version.state as Record<string, unknown>;
    } catch {
      return undefined;
    }
  }
  if (!document || typeof document.id !== 'string') return undefined;
  const docId = document.id;
  const methods = [document.verificationMethod, document.assertionMethod].flatMap((list) => (Array.isArray(list) ? list : []));
  const vm = methods.find((m) => isJsonObject(m as never) && typeof (m as { id?: unknown }).id === 'string' &&
    ((m as { id: string }).id === signer.verificationMethod || `${docId}${(m as { id: string }).id}` === signer.verificationMethod)) as { publicKeyMultibase?: unknown } | undefined;
  if (!vm || typeof vm.publicKeyMultibase !== 'string') return undefined;
  try {
    return verifyProof(entry, proof, vm.publicKeyMultibase);
  } catch {
    return undefined;
  }
}

const withNewline = (log: string) => (log.endsWith('\n') ? log : `${log}\n`);

/** True when every line of `prefix` is the same line of `log`, in order (JSONL; P6.4). */
function linesPrefix(prefix: string, log: string): boolean {
  const a = prefix.trimEnd().split('\n');
  const b = log.trimEnd().split('\n');
  return a.length <= b.length && a.every((line, i) => line === b[i]);
}

function text(bytes: Uint8Array): string | null {
  try {
    return decoder.decode(bytes);
  } catch {
    return null;
  }
}

function sameBytes(a: Uint8Array | null, b: Uint8Array | null): boolean {
  return a !== null && b !== null && a.length === b.length && a.every((x, i) => x === b[i]);
}

export function createSharedSaves(deps: { store: OriginalsStore; now: () => number }) {
  const { store } = deps;
  const queues = new Map<string, Promise<unknown>>();
  const waiting = new Map<string, number>();

  /** Run `fn` after every earlier submission for the same Original has finished; undefined when too many wait. */
  function serialized<T>(key: string, fn: () => Promise<T>): Promise<T> | undefined {
    const count = waiting.get(key) ?? 0;
    if (count >= SUBMISSION_LIMITS.queued) return undefined;
    waiting.set(key, count + 1);
    const run = (queues.get(key) ?? Promise.resolve()).then(fn, fn).finally(() => {
      const left = (waiting.get(key) ?? 1) - 1;
      if (left > 0) waiting.set(key, left);
      else waiting.delete(key);
    });
    const tail = run.catch(() => undefined);
    queues.set(key, tail);
    void tail.then(() => {
      if (queues.get(key) === tail) queues.delete(key);
    });
    return run;
  }

  function heldText(key: string): string | null {
    const bytes = store.readHosted(key);
    return bytes ? text(bytes) : null;
  }

  /** A manifest write that fails is repaired later: the log is the commit point (C6). */
  function tryWriteManifest(owner: string, siteKey: string, original: string, head: string, report?: OriginalsReport, lines?: string[]): void {
    try {
      writeManifest(owner, siteKey, original, head, report, lines);
    } catch {
      // The next request for this Original writes it again.
    }
  }

  /** Keep the hosted manifest naming the accepted head (P9.1). */
  function writeManifest(owner: string, siteKey: string, original: string, head: string, report?: OriginalsReport, lines: string[] = []): void {
    const key = `${siteKey}/originals/originals-evidence.json`;
    let manifest: Record<string, unknown> | null = null;
    const existing = store.readHosted(key);
    try {
      const value = existing ? (JSON.parse(text(existing) ?? '') as unknown) : null;
      if (isJsonObject(value as never)) manifest = value as Record<string, unknown>;
    } catch {
      manifest = null;
    }
    if (!report && manifest?.checkpoint === head && manifest?.head === head) return;
    // P14.10: resources and signer histories alike (#16): a host holding every resource but not a signer's log is partial.
    const missing: unknown[] = report
      ? hostedMissing(lines, report, (did) => store.readHosted(`${siteKey}/originals/${signerPath(did)}/did.jsonl`) !== null)
      : Array.isArray(manifest?.missing) ? manifest.missing : [];
    const next = {
      format: 'originals-evidence/0.1',
      profile: 'originals:1.0',
      original,
      checkpoint: head,
      head,
      completeness: report ? (missing.length === 0 ? 'complete' : 'partial') : (manifest?.completeness ?? 'partial'),
      missing,
    };
    store.saveBytes(owner, key, encoder.encode(`${JSON.stringify(next, null, 2)}\n`), 'application/json');
  }

  /**
   * Whether `caller` may send a body to the Original hosted at `siteKey`, judged before it is read:
   * null for the namespace owner or an account any line of the hosted log names as author or granted
   * editor. The queued attempt then judges the caller precisely (owner decision of 23 October 2026).
   */
  function mayCall(siteKey: string, caller: Caller): Refusal | null {
    const assetKey = `${siteKey}/originals/asset/did.jsonl`;
    const owner = store.ownerOf(assetKey);
    const logBytes = store.readHosted(assetKey);
    const logText = logBytes ? text(logBytes) : null;
    if (!owner || logText === null || logText.trim() === '') return refuse(404, 'not_hosted');
    if (owner === caller.sub) return null;
    const lines = logText.trimEnd().split('\n');
    const dids = new Set<unknown>();
    for (const line of lines) for (const did of allowedAt(line)) dids.add(did);
    // A child's editors may hold their grant in the parent (P5.24): any version of the held parent log.
    const parent = parentDidOf(logText);
    if (parent !== undefined) for (const did of parentGrantees([heldText(`${siteKey}/originals/${parentPath(parent)}/did.jsonl`)])) dids.add(did);
    return callerRefusal(siteKey, owner, dids, caller);
  }

  async function attempt(siteKey: string, s: ParsedSubmission, caller: Caller): Promise<Outcome> {
    const assetKey = `${siteKey}/originals/asset/did.jsonl`;
    const owner = store.ownerOf(assetKey);
    const logBytes = store.readHosted(assetKey);
    const logText = logBytes ? text(logBytes) : null;
    if (!owner || logText === null || logText.trim() === '') return refuse(404, 'not_hosted');
    const lines = logText.trimEnd().split('\n');
    let head: string;
    let original: unknown;
    try {
      head = (JSON.parse(lines[lines.length - 1]) as { versionId: string }).versionId;
      original = (JSON.parse(lines[0]) as { state?: { id?: unknown } }).state?.id;
    } catch {
      return refuse(409, 'hosted_log_invalid');
    }
    // The caller, judged here in the queue so nothing changes between the check and the answer (P1).
    // A byte-identical retry (P6.7, C12-128) needs a caller allowed at the matching entry's parent:
    // named by its parent's state, which names any valid signer of it (P5.16, P5.17), so a grant
    // revoked after the entry was accepted still gets its acknowledgement. Anything else is a new
    // append, judged against the head it would extend, so a grant removed since the route's check
    // counts (owner decision of 23 October 2026). Both refusals are the same 403 (hygiene only: the
    // hosted log is public).
    const match = lines.indexOf(s.entry);
    const allowed = match >= 0 ? allowedAt(lines[match - 1]) : allowedAt(lines[lines.length - 1]);
    // For a child, a grant in the parent's state at the pin the entry names (P5.24), in the parent log
    // the host holds or the one submitted; the verification below decides whether it covers the entry.
    const parentDid = parentDidOf(logText);
    if (parentDid !== undefined) {
      const pin = pinOf(s.entry);
      if (pin !== undefined) allowed.push(...parentGrantees([heldText(`${siteKey}/originals/${parentPath(parentDid)}/did.jsonl`), s.parents.find((p) => p.did === parentDid)?.log], pin));
    }
    const callerRefused = callerRefusal(siteKey, owner, allowed, caller);
    if (callerRefused) return callerRefused;
    if (typeof head !== 'string' || s.original !== original) return refuse(400, 'original_mismatch');
    // A manifest left a step behind by an earlier save is repaired first (C6).
    tryWriteManifest(owner, siteKey, s.original, head);

    // 1. Byte-identical to an accepted entry: its checkpoint and the current head (P6.4).
    if (match >= 0) {
      return { http: 200, body: { status: 'already-accepted', checkpoint: s.parsed.versionId, head } };
    }
    // 2. After anchoring only inscriptions on the sat count (P9.12); the anchoring entry counts once inscribed (P9.10).
    const sat = lines.map(lineState).map(satOf).find((a) => a !== undefined) ?? satOf(lineState(s.entry));
    if (sat !== undefined) return refuse(422, 'original_anchored', { sat });
    // 3. Only an entry whose parent is the head; never rebased (P6.7).
    if (!extendsHead(s.parsed, head)) return refuse(409, 'stale_parent', { status: 'stale-parent', head });

    // The parent logs verification uses (P5.25), nearest first: the one the host holds, or a submitted
    // one extending it line by line. Never a silent choice between diverging logs (P6.6).
    const candidate = [...lines, s.entry];
    const parents: Array<{ did: string; log: string; key: string; held: Uint8Array | null; write: boolean }> = [];
    for (let did = parentDidOf(logText); did !== undefined && parents.length < SUBMISSION_LIMITS.parents && !parents.some((p) => p.did === did);) {
      const key = `${siteKey}/originals/${parentPath(did)}/did.jsonl`;
      const held = store.readHosted(key);
      const heldLog = held ? text(held) : null;
      const submitted = s.parents.find((p) => p.did === did)?.log;
      let log: string | undefined;
      let write = false;
      if (submitted !== undefined && heldLog !== null && heldLog !== '' && !linesPrefix(heldLog, submitted)) {
        if (!linesPrefix(submitted, heldLog)) return refuse(422, 'parent_evidence_conflict', { did });
        log = heldLog;
      } else if (submitted !== undefined) {
        log = submitted;
        write = heldLog === null || withNewline(heldLog) !== withNewline(submitted);
      } else if (heldLog !== null && heldLog !== '') {
        log = heldLog;
      }
      // A parent the host neither holds nor was sent: verification reports it missing (P5.25).
      if (log === undefined) break;
      parents.push({ did, log: withNewline(log), key, held, write });
      const next = parentDidOf(log);
      if (next === undefined) break;
      did = next;
    }
    for (const p of s.parents) {
      if (!parents.some((q) => q.did === p.did)) return refuse(422, 'parent_not_named', { did: p.did });
    }

    // 4a. Cheap checks before any signer DID log is verified (C7; #08d review r4 #4): the signer is the
    // author or granted in the head's state, and its key at the named version, in the stored or the
    // submitted signer log read without verifying it, verifies the one proof. Full verification would
    // refuse an entry failing either, so nobody can make the host verify a log for one.
    // A set Original's author entry has a signer, and a proof, per signer reference (P5.19).
    const headState = lineState(lines[lines.length - 1]) as StateRefs | undefined;
    const state = lineState(s.entry) as StateRefs | undefined;
    const refs = state?.editor ? [state.editor] : authorRefs(state);
    if (refs.length === 0) return refuse(422, 'entry_invalid');
    const signers: Array<{ did: string; verificationMethod: string; versionId: string }> = [];
    for (const ref of refs) {
      if (!ref || typeof ref.did !== 'string' || typeof ref.verificationMethod !== 'string' || typeof ref.versionId !== 'string') return refuse(422, 'entry_invalid');
      signers.push({ did: ref.did, verificationMethod: ref.verificationMethod, versionId: ref.versionId });
    }
    // An author entry's signers are the head's members, or members the entry adds (P5.20).
    const members = new Set<unknown>([...membersOf(headState), ...membersOf(state?.asset?.authors ? state : undefined)]);
    // An editor holds a grant in the head's state, or for a child in its parent's state at the pin (P5.24).
    const inherited = parents.length > 0 ? parentGrantees([parents[0].log], pinOf(s.entry)) : [];
    for (const signer of signers) {
      const authorized = state?.editor ? (headState?.asset?.editors ?? []).some((g) => g.did === signer.did) || inherited.includes(signer.did) : members.has(signer.did);
      if (!authorized) return refuse(422, 'signer_not_authorized', { did: signer.did });
    }
    for (const [index, signer] of signers.entries()) {
      const storedSigner = store.readHosted(`${siteKey}/originals/${signerPath(signer.did)}/did.jsonl`);
      const unverified = [s.identities.find((i) => i.did === signer.did)?.log, storedSigner ? text(storedSigner) : null].filter((l): l is string => typeof l === 'string');
      if (unverified.length === 0) return refuse(422, 'identity_missing', { did: signer.did });
      const checked = unverified.map((log) => proofVerifies(s.parsed, signer, log, index, signers.length));
      if (!checked.includes(true)) {
        if (checked.every((c) => c === undefined)) return refuse(422, 'signer_version_unavailable', { did: signer.did, versionId: signer.versionId });
        return refuse(422, 'proof_invalid');
      }
    }

    // 4. Verify under the profile against the head.
    const identities: AuthorDidEvidence[] = [];
    /** Submitted signer DID logs verification used, to store; a witness file only where verification needed it. */
    const keepIdentities: Array<{ did: string; log: string; witness?: unknown }> = [];
    // What verification used, to compare again in the append step (P1).
    const usedFiles = new Map<string, Uint8Array | null>();
    const now = deps.now();
    // The parents' signers are judged as the child's are, and stored beside them (P14.10).
    const signedLines = [...candidate, ...parents.flatMap((p) => p.log.trimEnd().split('\n'))];
    for (const p of parents) usedFiles.set(p.key, p.held);
    for (const did of signerDids(signedLines)) {
      const base = `${siteKey}/originals/${signerPath(did)}`;
      const storedBytes = store.readHosted(`${base}/did.jsonl`);
      const stored = storedBytes ? text(storedBytes) : null;
      const witnessBytes = store.readHosted(`${base}/did-witness.json`);
      usedFiles.set(`${base}/did.jsonl`, storedBytes);
      usedFiles.set(`${base}/did-witness.json`, witnessBytes);
      const storedWitness = parseWitnessFile(witnessBytes);
      // Only what of the stored log verifies counts (#965/#08d review r2 #6): junk after it is not evidence.
      const held = stored === null ? { ids: [] as string[], complete: false } : await verifiedSignerLog(did, stored, storedWitness, now);
      const heldEvidence: AuthorDidEvidence | undefined =
        stored !== null && held.ids.length > 0 ? { did, log: logPrefix(stored, held.ids.length), ...(storedWitness !== undefined ? { witness: storedWitness } : {}) } : undefined;
      const submitted = s.identities.find((i) => i.did === did) as (AuthorDidEvidence & { log: string }) | undefined;
      if (submitted) {
        // The submitted log is judged with the stored witness file first; the submitted file is used,
        // and stored, only when the log needs it and verifies with it completely (r2 #7, r4 #3). So a
        // did:webvh 1.0 file pruned to the latest proof per witness is accepted, proofs are judged by
        // verification rather than their bytes, and a file that would not be written is not judged.
        // The stored log is replaced by the submitted one with it, which extends what of the stored
        // log verified, so the stored file's proofs are never needed again.
        const withStored = await verifiedSignerLog(did, submitted.log, storedWitness, now);
        const needsWitness = !withStored.complete && submitted.witness !== undefined;
        const proposed = needsWitness ? await verifiedSignerLog(did, submitted.log, submitted.witness, now) : withStored;
        if (!proposed.complete) return refuse(422, 'identity_log_invalid', { did });
        const witness = needsWitness ? submitted.witness : storedWitness;
        const extendsHeld = held.ids.every((id, i) => proposed.ids[i] === id);
        if (!extendsHeld && !proposed.ids.every((id, i) => held.ids[i] === id)) return refuse(422, 'identity_evidence_conflict', { did });
        if (extendsHeld && (proposed.ids.length > held.ids.length || !held.complete)) {
          identities.push({ did, log: submitted.log, ...(witness !== undefined ? { witness } : {}) });
          keepIdentities.push({ did, log: submitted.log, ...(needsWitness ? { witness: submitted.witness } : {}) });
          continue;
        }
        // The submitted log is what the host holds, or a prefix of it: the host's is used.
      }
      if (heldEvidence) identities.push(heldEvidence);
    }
    // 4b. The signer DID log verification uses must show the named version and key (#08d review r2 #8), for each signer.
    for (const [index, signer] of signers.entries()) {
      const signerLog = identities.find((i) => i.did === signer.did)?.log;
      if (typeof signerLog !== 'string') return refuse(422, 'identity_missing', { did: signer.did });
      const verifies = proofVerifies(s.parsed, signer, signerLog, index, signers.length);
      if (verifies === undefined) return refuse(422, 'signer_version_unavailable', { did: signer.did, versionId: signer.versionId });
      if (verifies === false) return refuse(422, 'proof_invalid');
    }

    // P14.4 (originals-spec #53): at most one transition, naming the new version's digest.
    const entryState = lineState(s.entry) as { transitions?: Array<{ to?: unknown }> } | undefined;
    const added = new Set((entryState?.transitions ?? []).map((t) => t.to).filter((d): d is string => typeof d === 'string'));
    for (const [digest, bytes] of s.resources) {
      if (!added.has(digest)) return refuse(422, 'resource_not_in_entry', { digest });
      if ((await resourceDigestAsync(bytes)) !== digest) return refuse(422, 'digest_mismatch', { digest });
    }
    const newBytes = new Map<string, Uint8Array>();
    for (const digest of added) {
      if (!DIGEST.test(digest)) return refuse(422, 'entry_invalid');
      if (store.readHosted(`${siteKey}/originals/resources/${digest}`)) continue;
      const bytes = s.resources.get(digest);
      if (!bytes) return refuse(422, 'resource_missing', { digest });
      newBytes.set(digest, bytes);
    }
    const bytesOf = (digest: string) => newBytes.get(digest) ?? (DIGEST.test(digest) ? store.readHosted(`${siteKey}/originals/resources/${digest}`) ?? undefined : undefined);
    const report = await verifyOriginal({
      log: `${candidate.join('\n')}\n`, authors: identities, bytes: bytesOf, now: deps.now(),
      ...(parents.length > 0 ? { parents: parents.map((p) => ({ did: p.did, log: p.log })) } : {}),
    });
    const ok =
      report.history.status === 'valid' && report.history.entries === candidate.length &&
      (report.parentAuthority === null || report.parentAuthority.status === 'verified') &&
      report.authorBinding.status === 'valid' && report.identityEvidence.status === 'complete' &&
      report.head === s.parsed.versionId &&
      report.resources.versions.filter((v) => v.versionId === s.parsed.versionId).every((v) => v.bytes === 'verified');
    // Use one checked snapshot for both refusal and append. Either decision
    // must use the same head, signer logs and resources that verification used (P1, P6.7).
    if (!sameBytes(store.readHosted(assetKey), logBytes)) return 'again';
    for (const [key, used] of usedFiles) {
      const now = store.readHosted(key);
      if (now === null ? used !== null : used === null || !sameBytes(now, used)) return 'again';
    }
    for (const digest of added) {
      if (!newBytes.has(digest) && !store.readHosted(`${siteKey}/originals/resources/${digest}`)) return 'again';
    }
    if (!ok) return refuse(422, 'entry_invalid', { reasons: report.reasons, failure: report.history.failure ?? null });
    const historical = report.historicallyAuthorizedOnly.find((h) => h.versionId === s.parsed.versionId);
    if (historical) {
      // P6.7, D25: the signer logs this refusal relied on are made durable before the answer, so a later
      // submission with older evidence of that DID cannot roll its authority state back. Each verified
      // from genesis and extends what the host held (step 4). Every log the decision used is written
      // again, not only new ones: a log written by an earlier attempt whose sync failed is synced here.
      // Nothing else of the submission is kept.
      for (const identity of identities) {
        if (typeof identity.log !== 'string') continue;
        const base = `${siteKey}/originals/${signerPath(identity.did)}`;
        store.saveBytes(owner, `${base}/did.jsonl`, encoder.encode(identity.log), 'application/jsonl');
        if (identity.witness !== undefined) store.saveBytes(owner, `${base}/did-witness.json`, encoder.encode(JSON.stringify(identity.witness)), 'application/json');
      }
      const { reason } = historical;
      const label = reason === 'key-not-in-latest-signer-document' ? 'key-removed-since'
        : reason === 'author-did-deactivated' || reason === 'signer-did-deactivated' ? 'did-deactivated-since' : null;
      return refuse(422, 'entry_historically_authorized_only',
        label === null ? { reason } : { result: 'rejected', rule: 'P6.7', head, reason: label, reasonDetail: reason });
    }
    // P7.20: a head that is historically authorized only, with no author entry after it, is extended
    // only by a current-key author entry; an editor entry on it is refused, the head unchanged.
    if (state?.editor && report.historicallyAuthorizedOnly.some((h) => h.versionId === head)) {
      return refuse(422, 'head_needs_author_endorsement', { result: 'rejected', rule: 'P7.20', head, reason: 'head-historically-authorized-only' });
    }
    // Store durably and publish only after admission (P6.2).
    for (const [digest, bytes] of newBytes) {
      store.saveBytes(owner, `${siteKey}/originals/resources/${digest}`, bytes, signedMediaType(s.entry, digest) ?? 'application/octet-stream');
    }
    // A parent log only grows here, as a signer DID log does: it replaces the held one only when it extends it.
    for (const p of parents) {
      if (p.write) store.saveBytes(owner, p.key, encoder.encode(p.log), 'application/jsonl');
    }
    for (const identity of keepIdentities) {
      const base = `${siteKey}/originals/${signerPath(identity.did)}`;
      store.saveBytes(owner, `${base}/did.jsonl`, encoder.encode(identity.log), 'application/jsonl');
      if (identity.witness !== undefined) store.saveBytes(owner, `${base}/did-witness.json`, encoder.encode(JSON.stringify(identity.witness)), 'application/json');
    }
    store.saveBytes(owner, assetKey, encoder.encode(`${candidate.join('\n')}\n`), 'application/jsonl');
    // The log write was the commit point: from here the save is accepted (C6).
    tryWriteManifest(owner, siteKey, s.original, s.parsed.versionId, report, signedLines);
    return { http: 200, body: { status: 'accepted', checkpoint: s.parsed.versionId, head: s.parsed.versionId } };
  }

  /** Accept, recognise or refuse one submission by `caller` for the Original hosted at `siteKey`. */
  function submit(siteKey: string, s: ParsedSubmission, caller: Caller): Promise<Response> {
    const queued = serialized(siteKey, async () => {
      for (let i = 0; i < 3; i++) {
        let outcome: Outcome;
        try {
          outcome = await attempt(siteKey, s, caller);
        } catch (e) {
          const msg = (e as Error).message;
          if (msg === 'STORE_FULL') {
            // The bytes count against the namespace owner. Only the owner hears the quota's
            // numbers; a granted editor learns the store is full, not the owner's usage.
            const owner = store.ownerOf(`${siteKey}/originals/asset/did.jsonl`);
            return json(owner === caller.sub ? storeFullBody(e) : { error: 'store_full' }, 507);
          }
          return json({ error: 'store_error', message: msg }, 500);
        }
        if (outcome === 'again') continue;
        return json(outcome.body, outcome.http);
      }
      return json({ error: 'busy' }, 503, { 'Retry-After': '1' });
    });
    return queued ?? Promise.resolve(json({ error: 'busy' }, 503, { 'Retry-After': '1' }));
  }

  return { mayCall, submit };
}
