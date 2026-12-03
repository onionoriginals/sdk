/**
 * Durable, filesystem-backed store for signed-in users' Originals.
 *
 * Two trees under `dataDir`:
 *   hosted/<host>/<path>      did:webvh logs and hosted Originals (public; see hosted-layout.ts;
 *                             served at the resolver's exact URL). A sibling
 *                             <file>.ctype holds the content-type so serve()
 *                             survives a restart.
 *   users/<sub>.json          per-user index { originals, sizes, totalBytes }.
 *
 * Everything reads/writes disk directly, so a fresh store on the same dir sees
 * all prior data (restart durability). Keys are `${domain}/${relativePath}` —
 * identical to the ephemeral host adapter — so serve() looks up
 * `${url.host}${url.pathname}`, byte-identical to the put key.
 */
import {
  mkdirSync,
  readFileSync,
  existsSync,
  statSync,
  openSync,
  writeSync,
  fsyncSync,
  closeSync,
  renameSync,
  linkSync,
  unlinkSync,
} from 'node:fs';
import { dirname, join, resolve, sep } from 'node:path';
import { randomUUID } from 'node:crypto';
import { untrustedHeaders } from './webvh-host.js';
import { signedMediaType } from './hosted-layout.js';

/** Bitcoin inscription state carried on an Original once it migrates to did:btco. */
export interface OriginalInscription {
  btcoDid?: string;
  inscriptionId?: string;
  commitTxId?: string;
  revealTxId?: string;
  satoshi?: string;
  /** pending = broadcast, not yet confirmed on-chain. */
  inscriptionStatus?: 'pending' | 'confirmed';
}

/** The did:webvh alias a published Original lists, recorded once (#976 B, G3). */
export interface OriginalAlias {
  alias?: string;
}

export interface OriginalSummary extends OriginalInscription, OriginalAlias {
  did: string;
  title: string;
  resourceHash: string;
  createdAt: string;
  /** Derived (not stored): the resolvable URL of the artwork resource, for the thumbnail. */
  resourceUrl?: string;
  /**
   * Derived: the resource's media type, read from its `.ctype` sidecar.
   *
   * Callers need this to know whether `resourceUrl` is something they may put
   * in an `<img>`. A text Original has a perfectly good resource URL that is
   * not an image, and rendering it as one draws a broken icon over a valid
   * asset — so the type travels with the URL rather than being assumed.
   */
  resourceContentType?: string;
}

interface UserIndex {
  originals: Array<
    { did: string; title: string; resourceHash: string; createdAt: string } & OriginalInscription & OriginalAlias
  >;
  sizes: Record<string, number>;
  totalBytes: number;
}

/**
 * The per-user quotas `createOriginalsStore` applies when not given others:
 * at most 100 recorded Originals and 25 MiB of hosted bytes per user. A
 * write past either is refused with a `StoreFullError` (HTTP 507
 * `store_full`, whose body names the limit). Set them for your deployment:
 * `createOriginalsStore({ dataDir, maxOriginals, maxTotalBytes })`.
 */
export const ORIGINALS_STORE_DEFAULTS = Object.freeze({ maxOriginals: 100, maxTotalBytes: 25 * 1024 * 1024 });

/** The quota a refused write would exceed, how much is used, and the limit. */
export interface StoreFullDetails {
  limit: 'maxOriginals' | 'maxTotalBytes';
  max: number;
  used: number;
  /** For `maxTotalBytes`: the bytes the refused write needed. */
  requested?: number;
}

/**
 * A write refused by a per-user quota. Its message stays `STORE_FULL`, so
 * code that matched the message keeps working; `details` says which quota.
 */
export class StoreFullError extends Error {
  readonly details: StoreFullDetails;
  constructor(details: StoreFullDetails) {
    super('STORE_FULL');
    this.name = 'StoreFullError';
    this.details = details;
  }
}

/** The 507 answer for a store-full refusal: `{ error: "store_full", limit, max, used, requested? }`. */
export function storeFullBody(e: unknown): Record<string, unknown> {
  return e instanceof StoreFullError ? { error: 'store_full', ...e.details } : { error: 'store_full' };
}

export interface OriginalsStore {
  saveBytes(subOrgId: string, key: string, bytes: Uint8Array, contentType: string): void;
  recordOriginal(
    subOrgId: string,
    o: { did: string; title: string; resourceHash: string; createdAt: string } & OriginalInscription & OriginalAlias
  ): void;
  list(subOrgId: string): OriginalSummary[];
  /** Private, account-owned evidence artifacts grouped by their hosted Original. */
  evidenceFiles?(subOrgId: string): Array<Map<string, Uint8Array>>;
  serve(url: URL): Response | null;
  /** Auth-scoped read by object key (adapter.get) — only keys this user wrote. */
  read(subOrgId: string, key: string): Response;
  /** The bytes of a hosted key, whoever wrote it, or null. For the server's own checks (shared-host saves). */
  readHosted(key: string): Uint8Array | null;
  /** The sub that owns a hosted key (first writer), or null when unclaimed. */
  ownerOf(key: string): string | null;
  /** The per-user quotas in force (`ORIGINALS_STORE_DEFAULTS` unless configured). */
  readonly limits?: Readonly<{ maxOriginals: number; maxTotalBytes: number }>;
  /** What a user has used against those quotas. */
  usage?(subOrgId: string): { originals: number; totalBytes: number };
}

const CTYPE_SUFFIX = '.ctype';
const OWNER_SUFFIX = '.owner';

function toBuffer(data: string | Uint8Array): Uint8Array {
  return typeof data === 'string' ? Buffer.from(data, 'utf8') : data;
}

/**
 * `writeSync` is permitted to write fewer bytes than given in one call (a
 * short write — possible on any fd, not just pipes/sockets). Looping until
 * every byte is written is what makes the callers below actually atomic:
 * an unchecked short write would durably commit a truncated file.
 */
function writeAllSync(fd: number, data: Uint8Array): void {
  let written = 0;
  while (written < data.length) {
    written += writeSync(fd, data, written, data.length - written);
  }
}

/** Best-effort remove; the caller is already unwinding from a real error. */
function tryUnlink(path: string): void {
  try {
    unlinkSync(path);
  } catch {
    /* best-effort cleanup */
  }
}

/**
 * Atomic AND durable write (write → fsync → rename → fsync dir), matching
 * `inscriptions-store.ts`'s `writeJson`. `rename(2)` on the same filesystem
 * is atomic against a process crash, and fsyncing the temp file before the
 * rename (then the containing directory after) closes the window where a
 * host crash leaves an empty/torn file after reboot. Any failure before the
 * rename removes the temp file rather than leaking it.
 */
function fsyncDirSync(dir: string): void {
  if (process.platform === 'win32') return;
  const fd = openSync(dir, 'r');
  try {
    fsyncSync(fd);
  } finally {
    closeSync(fd);
  }
}

/**
 * Create `dir` and any missing parents durably: the entry for each new directory lives in its parent,
 * so each parent from the first created one down is synced (a first signer log, D25).
 */
function mkdirDurable(dir: string): void {
  const created = mkdirSync(dir, { recursive: true });
  // Synced every time, not only when this call created them: a retry after a failed sync must still
  // make them durable before it succeeds. The two nearest levels cover every path this store writes.
  const top = created ?? dirname(dirname(dir));
  for (let d = dir; ; d = dirname(d)) {
    fsyncDirSync(dirname(d));
    if (d === top || dirname(d) === d) break;
  }
}

function atomicWriteFile(path: string, data: string | Uint8Array): void {
  mkdirDurable(dirname(path));
  const tmp = `${path}.${process.pid}.${randomUUID()}.tmp`;
  try {
    const fd = openSync(tmp, 'w');
    try {
      writeAllSync(fd, toBuffer(data));
      fsyncSync(fd);
    } finally {
      closeSync(fd);
    }
    renameSync(tmp, path);
  } catch (err) {
    tryUnlink(tmp);
    throw err;
  }
  if (process.platform !== 'win32') {
    const dirFd = openSync(dirname(path), 'r');
    try {
      fsyncSync(dirFd);
    } finally {
      closeSync(dirFd);
    }
  }
}

/**
 * Atomically CREATE `path` with `data`, never overwriting an existing file:
 * write to a uniquely-named temp file, fsync it, then `link(2)` it into
 * place. `link` fails with EEXIST if `path` already exists — an atomic
 * create-if-absent at the filesystem level, so two racing writers can never
 * both believe they created the file first. Throws with `.code === 'EEXIST'`
 * if `path` already exists; the temp file is always cleaned up, whether the
 * write, the link, or neither succeeded.
 */
function atomicCreateExclusive(path: string, data: string): void {
  mkdirDurable(dirname(path));
  const tmp = `${path}.${process.pid}.${randomUUID()}.tmp`;
  try {
    const fd = openSync(tmp, 'w');
    try {
      writeAllSync(fd, toBuffer(data));
      fsyncSync(fd);
    } finally {
      closeSync(fd);
    }
    linkSync(tmp, path);
  } finally {
    tryUnlink(tmp);
  }
  if (process.platform !== 'win32') {
    const dirFd = openSync(dirname(path), 'r');
    try {
      fsyncSync(dirFd);
    } finally {
      closeSync(dirFd);
    }
  }
}

/** Split a key into safe segments, rejecting empty / dot / traversal segments. */
function keySegments(key: string): string[] {
  const segs = decodeURIComponent(key).split('/').filter((s) => s.length > 0);
  if (segs.length === 0) throw new Error('BAD_KEY');
  for (const s of segs) {
    if (s === '.' || s === '..' || s.includes('\0')) throw new Error('BAD_KEY');
  }
  return segs;
}

/** Absolute path under baseDir for a key; throws if it would escape baseDir. */
function keyToPath(baseDir: string, key: string): string {
  const abs = resolve(baseDir, ...keySegments(key));
  const root = resolve(baseDir) + sep;
  if (!abs.startsWith(root)) throw new Error('BAD_KEY');
  return abs;
}

/** A subOrgId used as a filename — Turnkey sub-orgs are UUID-safe; reject anything else. */
function subFile(dataDir: string, subOrgId: string): string {
  if (!/^[A-Za-z0-9._-]+$/.test(subOrgId)) throw new Error('BAD_KEY');
  return join(dataDir, 'users', `${subOrgId}.json`);
}

export function createOriginalsStore(opts: {
  dataDir: string;
  /** Recorded Originals per user; default `ORIGINALS_STORE_DEFAULTS.maxOriginals` (100). */
  maxOriginals?: number;
  /** Hosted bytes per user; default `ORIGINALS_STORE_DEFAULTS.maxTotalBytes` (25 MiB). */
  maxTotalBytes?: number;
}): OriginalsStore {
  for (const [name, value] of [['maxOriginals', opts.maxOriginals], ['maxTotalBytes', opts.maxTotalBytes]] as const) {
    if (value !== undefined && !(Number.isSafeInteger(value) && value >= 0)) throw new TypeError(`createOriginalsStore: ${name} must be a whole number, 0 or more`);
  }
  const dataDir = opts.dataDir;
  const maxOriginals = opts.maxOriginals ?? ORIGINALS_STORE_DEFAULTS.maxOriginals;
  const maxTotalBytes = opts.maxTotalBytes ?? ORIGINALS_STORE_DEFAULTS.maxTotalBytes;
  const hostedDir = join(dataDir, 'hosted');

  function readIndex(subOrgId: string): UserIndex {
    const path = subFile(dataDir, subOrgId);
    if (!existsSync(path)) return { originals: [], sizes: {}, totalBytes: 0 };
    return JSON.parse(readFileSync(path, 'utf8')) as UserIndex;
  }

  function writeIndex(subOrgId: string, idx: UserIndex): void {
    const path = subFile(dataDir, subOrgId);
    atomicWriteFile(path, JSON.stringify(idx));
  }

  // First-writer-wins: an object is owned by the sub that created it. A
  // different user can never overwrite it (defense against a signed-in user
  // clobbering another's durable DID log/resources). Accidental collisions
  // don't arise — publisher logs are per-user-slug, asset logs/resources are
  // per-asset-SCID — so this only ever fires on a deliberate cross-user write.
  //
  // The owner marker is the SOLE commit point for ownership, and it is
  // established (via atomicCreateExclusive, below) BEFORE any resource bytes
  // are written — never after. That ordering, not just atomicity of each
  // individual file, is what closes the crash window: a process crash/kill
  // between this claim and the bytes write below leaves an owner marker with
  // no bytes yet (a legitimate, resumable in-progress write the same owner
  // can safely retry), never bytes with no owner marker (which the old code
  // let a different subOrgId then silently claim as "unowned").
  //
  // A key can still reach an inconsistent state from data written before this
  // fix landed (or from disk corruption): resource bytes present with no
  // owner marker. There is no way to recover who the true owner was, so that
  // state fails closed for every caller — including the original owner —
  // rather than let it be silently (re)claimed.
  function claimOrVerifyOwner(target: string, ownerPath: string, subOrgId: string): void {
    if (existsSync(ownerPath)) {
      if (readFileSync(ownerPath, 'utf8') !== subOrgId) throw new Error('FORBIDDEN');
      return; // already owned by this caller — safe to (re)write
    }
    if (existsSync(target)) {
      // Orphaned data: bytes with no owner marker. Never guessable/claimable.
      throw new Error('INCONSISTENT_OWNERSHIP');
    }
    try {
      atomicCreateExclusive(ownerPath, subOrgId);
    } catch (err) {
      // Lost the create race to a concurrent writer between the existsSync
      // check above and here: fall back to the normal verify-owner path.
      if ((err as NodeJS.ErrnoException).code !== 'EEXIST') throw err;
      if (!existsSync(ownerPath) || readFileSync(ownerPath, 'utf8') !== subOrgId) {
        // The EEXIST error names absolute store paths and the caller's key;
        // a lost race is just FORBIDDEN, like every other foreign owner.
        // eslint-disable-next-line preserve-caught-error
        throw new Error('FORBIDDEN');
      }
    }
  }

  function saveBytes(subOrgId: string, key: string, bytes: Uint8Array, contentType: string): void {
    const target = keyToPath(hostedDir, key); // validates traversal
    const ownerPath = target + OWNER_SUFFIX;

    // Quota is checked BEFORE the ownership claim below: claiming an
    // unclaimed key is a durable, one-way commitment (the true owner is then
    // FORBIDDEN from ever claiming it themselves), so a request that was
    // always going to be rejected for quota must never reserve the key first.
    const idx = readIndex(subOrgId);
    const prev = idx.sizes[key] ?? 0;
    const nextTotal = idx.totalBytes - prev + bytes.byteLength;
    if (nextTotal > maxTotalBytes) throw new StoreFullError({ limit: 'maxTotalBytes', max: maxTotalBytes, used: idx.totalBytes, requested: bytes.byteLength - prev });

    claimOrVerifyOwner(target, ownerPath, subOrgId);

    // The type first: a crash between the two never leaves bytes served with a stale type (P4).
    atomicWriteFile(target + CTYPE_SUFFIX, contentType);
    atomicWriteFile(target, bytes);

    idx.sizes[key] = bytes.byteLength;
    idx.totalBytes = nextTotal;
    writeIndex(subOrgId, idx);
  }

  function recordOriginal(
    subOrgId: string,
    o: { did: string; title: string; resourceHash: string; createdAt: string } & OriginalInscription & OriginalAlias
  ): void {
    const idx = readIndex(subOrgId);
    // Idempotent by did, upsert-merge for the inscription fields: the engine
    // posts once at publish (no inscription yet) and again after inscribing —
    // the second post must enrich the SAME row, never list the did twice.
    // Identity fields (title/hash/createdAt) are set once at publish and are
    // NOT overwritten by later merges.
    const existing = idx.originals.find((e) => e.did === o.did);
    if (existing) {
      // Generic per-key merge keeps the key↔value correlation TS loses in a
      // plain indexed loop over the union of keys.
      const merge = <K extends keyof OriginalInscription>(k: K): void => {
        if (o[k] !== undefined) existing[k] = o[k];
      };
      (['btcoDid', 'inscriptionId', 'commitTxId', 'revealTxId', 'satoshi', 'inscriptionStatus'] as const).forEach(merge);
      // An Original lists one alias and keeps it, so the record is set once and never changed.
      if (existing.alias === undefined && o.alias !== undefined) existing.alias = o.alias;
      writeIndex(subOrgId, idx);
      return;
    }
    if (idx.originals.length >= maxOriginals) throw new StoreFullError({ limit: 'maxOriginals', max: maxOriginals, used: idx.originals.length });
    idx.originals.push(o);
    writeIndex(subOrgId, idx);
  }

  // did:webvh:<SCID>:<host>[:<seg>…] → the resource-key prefix `${host}/${segs}/resources/`.
  function resourcePrefix(did: string): string | null {
    const parts = did.split(':');
    if (parts.length < 4 || parts[0] !== 'did' || parts[1] !== 'webvh') return null;
    try {
      const host = decodeURIComponent(parts[3] ?? '');
      const segs = parts.slice(4).map((s) => decodeURIComponent(s));
      return segs.length ? `${host}/${segs.join('/')}/resources/` : `${host}/resources/`;
    } catch {
      // A malformed recorded DID has no cover; other account rows still load.
      return null;
    }
  }

  function list(subOrgId: string): OriginalSummary[] {
    const idx = readIndex(subOrgId);
    const keys = Object.keys(idx.sizes);
    return idx.originals.map((o) => {
      // A cover image needs an authenticated history to vouch for it. Hosted
      // Originals are rebuilt on the Originals Protocol (plan 011, PR 8);
      // until then no summary has one.
      const resourceKey: string | undefined = undefined;
      const signedMediaType: string | undefined = undefined;
      return {
        ...o,
        resourceUrl: resourceKey ? `https://${resourceKey}` : undefined,
        resourceContentType: signedMediaType
      };
    });
  }

  function serve(url: URL): Response | null {
    const key = `${url.host}${url.pathname}`;
    if (key.endsWith(CTYPE_SUFFIX) || key.endsWith(OWNER_SUFFIX)) return null; // never serve the sidecars
    let path: string;
    try {
      path = keyToPath(hostedDir, key);
    } catch {
      return null; // traversal or bad key → miss, never escapes the dir
    }
    // Only serve regular files, and never let a filesystem error 500 the
    // request. A key can resolve to a DIRECTORY in the hosted tree — most
    // importantly the bare host for pathname '/' (key `<host>/` → `hosted/<host>`,
    // which exists once anything is hosted): readFileSync on a dir throws EISDIR.
    // A vanished file throws ENOENT. Either way it's a miss (falls through to the
    // SPA), never a crash. The single try/catch also closes the existsSync→stat
    // TOCTOU (no window where the file disappears between two syscalls).
    try {
      if (!statSync(path).isFile()) return null;
      // An Original's resource is public only once the hosted asset log lists it, and is served with
      // the media type its descriptor there declares (P9.7): bytes staged by a save that never
      // reached its log write are not served (P4).
      const resource = /^(.*\/originals)\/resources\/([^/]+)$/.exec(key);
      let contentType: string;
      if (resource) {
        const log = readHosted(`${resource[1]}/asset/did.jsonl`);
        const mediaType = log ? signedMediaType(new TextDecoder().decode(log), resource[2]) : null;
        if (!mediaType) return null;
        contentType = mediaType;
      } else {
        contentType = existsSync(path + CTYPE_SUFFIX) ? readFileSync(path + CTYPE_SUFFIX, 'utf8') : 'application/octet-stream';
      }
      const bytes = readFileSync(path);
      return new Response(new Uint8Array(bytes), { status: 200, headers: untrustedHeaders(contentType) });
    } catch {
      return null;
    }
  }

  // adapter.get: read back an object the user themselves wrote. Scoped to the
  // user's index (keys in idx.sizes) so it never reads another user's bytes.
  // 404 → the adapter returns null (its "not found" contract); other bytes 200.
  function read(subOrgId: string, key: string): Response {
    const idx = readIndex(subOrgId);
    if (!(key in idx.sizes)) return new Response('Not found', { status: 404 });
    let path: string;
    try {
      path = keyToPath(hostedDir, key);
    } catch {
      return new Response('Bad key', { status: 400 });
    }
    // Only read regular files, and never let a filesystem error escape: a
    // directory key would EISDIR, a vanished file ENOENT — both are 404. The
    // single try/catch also closes the existsSync→stat TOCTOU.
    try {
      if (!statSync(path).isFile()) return new Response('Not found', { status: 404 });
      const bytes = readFileSync(path);
      const contentType = existsSync(path + CTYPE_SUFFIX)
        ? readFileSync(path + CTYPE_SUFFIX, 'utf8')
        : 'application/octet-stream';
      return new Response(new Uint8Array(bytes), { status: 200, headers: untrustedHeaders(contentType) });
    } catch {
      return new Response('Not found', { status: 404 });
    }
  }

  function readHosted(key: string): Uint8Array | null {
    try {
      const path = keyToPath(hostedDir, key);
      if (!statSync(path).isFile()) return null;
      return new Uint8Array(readFileSync(path));
    } catch {
      return null;
    }
  }

  function ownerOf(key: string): string | null {
    try {
      return readFileSync(keyToPath(hostedDir, key) + OWNER_SUFFIX, 'utf8');
    } catch {
      return null;
    }
  }

  function evidenceFiles(subOrgId: string): Array<Map<string, Uint8Array>> {
    const keys = Object.keys(readIndex(subOrgId).sizes);
    const roots = keys.filter((k) => k.endsWith('/originals/originals-evidence.json')).map((k) => k.slice(0, -'originals-evidence.json'.length));
    return roots.map((root) => {
      const files = new Map<string, Uint8Array>();
      for (const key of keys) {
        if (!key.startsWith(root) || ownerOf(key) !== subOrgId) continue;
        const bytes = readHosted(key);
        if (bytes) files.set(key.slice(root.length), bytes);
      }
      return files;
    });
  }

  function usage(subOrgId: string): { originals: number; totalBytes: number } {
    const idx = readIndex(subOrgId);
    return { originals: idx.originals.length, totalBytes: idx.totalBytes };
  }

  return { saveBytes, recordOriginal, list, evidenceFiles, serve, read, readHosted, ownerOf, usage, limits: Object.freeze({ maxOriginals, maxTotalBytes }) };
}
