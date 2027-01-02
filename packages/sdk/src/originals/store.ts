/**
 * The durable local commit contract (P6.2). An Original's committed history is
 * its log; the SDK stores new resource bytes first and then replaces the log
 * in one atomic step, conditional on the head it built on. An interrupted
 * commit therefore leaves the prior log or the new one, never a checkpoint
 * whose bytes were not stored. Staged bytes may remain; they are content
 * addressed and are never a committed version on their own (P6.1).
 *
 * A store also keeps what freshness checks need (P7.8): the highest versionId
 * verified for each Original and each author DID, and any valid branch that
 * diverges from the committed log, so a fork stays visible (P6.6, Q5).
 *
 * After a shared host refuses a save with a stale-parent conflict, the store
 * keeps the refused signed candidate, labelled `refused`, beside the
 * committed log and never in it (P6.8). Nothing that reads the committed log
 * (verification, packaging, hosted files) sees it.
 *
 * A candidate being sent to a shared host is kept as `pending` first, so an
 * acknowledgement lost to a crash or the network is retried with the same
 * signed bytes rather than a new candidate (P6.4).
 */
import { OriginalsError } from "@originals/vh";
import { parseJson } from "@originals/vh/json";
import { resourceDigestAsync } from "@originals/vh/originals";
import type { AuthorDidEvidence, RetainedAnchor } from "@originals/vh/originals";

export interface StoredOriginal {
  /** The committed asset log, `did.jsonl` text. Asset logs have no witness file (P9.8). */
  log: string;
}

export interface CommitUpdate {
  /** The head the new log extends; null for a new Original. */
  expectedHead: string | null;
  log: string;
}

/**
 * A signed candidate a shared host definitively refused (P6.7, P6.8),
 * for a stale parent or historical authority. It is not history: it is
 * kept so the signer's change can be reconciled in a new candidate.
 */
/**
 * D25: merge a later write for the same version into a refusal record. The first signed entry stays;
 * every other signed copy and every descendant line is kept; a historical-authority reason is never
 * removed; the newer host head and reconciliation label win. Nothing a record held is lost.
 */
export function mergeRefused(existing: StoredRefused, incoming: StoredRefused): StoredRefused {
  const union = (a: string[] = [], b: string[] = []) => [...new Set([...a, ...b])];
  const copies = union(existing.copies, [...(incoming.entry !== existing.entry ? [incoming.entry] : []), ...(incoming.copies ?? [])]).filter((l) => l !== existing.entry);
  const descendants = union(existing.descendants, incoming.descendants);
  const reason = incoming.historicalAuthorityReason ?? existing.historicalAuthorityReason;
  const reconciledAs = incoming.reconciledAs ?? existing.reconciledAs;
  return {
    label: "refused", parent: existing.parent, entry: existing.entry,
    hostHead: reason !== undefined && incoming.historicalAuthorityReason === undefined ? existing.hostHead : incoming.hostHead,
    ...(reason !== undefined ? { historicalAuthorityReason: reason } : {}),
    ...(reconciledAs !== undefined ? { reconciledAs } : {}),
    ...(descendants.length > 0 ? { descendants } : {}),
    ...(copies.length > 0 ? { copies } : {}),
  };
}

export interface StoredRefused {
  label: "refused";
  /** The checkpoint it was signed against. */
  parent: string;
  /** The refused signed entry, exactly as submitted: one JSON line without a newline. */
  entry: string;
  /** The host's head when it refused. */
  hostHead: string;
  /** Historical-authority refusal; omitted for legacy and stale-parent records. */
  historicalAuthorityReason?: string;
  /** The accepted candidate that carried its change, once reconciled (P6.8). The refused entry is kept either way. */
  reconciledAs?: string;
  /**
   * D25: for an entry that was already committed when the host refused it, the exact lines of the
   * entries committed after it, kept here with it, blocked by the refusal, never history.
   */
  descendants?: string[];
  /** D25: other exact signed lines of the same version (a re-signed copy), kept beside `entry`. */
  copies?: string[];
}

/** A signed candidate sent, or about to be sent, to a shared host and not yet answered (P6.4). */
export interface StoredPending {
  /** The checkpoint it extends; null for a genesis entry. */
  parent: string | null;
  /** The signed entry, exactly as submitted: one JSON line without a newline. */
  entry: string;
}

export interface OriginalsStore {
  get(did: string): Promise<StoredOriginal | undefined>;
  /** Atomically replace the log if the stored head is `expectedHead`; otherwise a stale-parent conflict. */
  commit(did: string, update: CommitUpdate): Promise<void>;
  putResource(digest: string, bytes: Uint8Array): Promise<void>;
  getResource(digest: string): Promise<Uint8Array | undefined>;
  /**
   * Optional. The size of the bytes this store holds for `digest` when it
   * checked them against the digest (P4.3) and they cannot have changed
   * since; undefined otherwise, including for bytes that did not match. The
   * SDK then counts the version verified without reading and hashing its
   * bytes again (owner decision, 9 November 2026: checked when stored).
   *
   * Implement it only if the held bytes cannot change outside the store: a
   * store whose bytes something else can write (a file another process can
   * rewrite or map writable, a shared buffer) must not, since no cheap check
   * proves bytes unchanged. `MemoryStore` implements it: it keeps private
   * copies, checked when put (a subclass that overrides `getResource`, or
   * code that patches it, gets no answers unless it overrides
   * `checkedResource` too). The answer must cover exactly the bytes this
   * store's `getResource` serves: a wrapper that serves other bytes than the
   * store it wraps must not forward that store's `checkedResource`.
   * `FileStore` does not: file metadata does not
   * show every change (a shared writable mapping changes bytes without
   * touching size or times), so its bytes are read and hashed every time.
   */
  checkedResource?(digest: string): Promise<number | undefined>;
  /** Keep author DID evidence that arrived with imported Originals. Verified on every read. */
  putAuthorEvidence(evidence: AuthorDidEvidence): Promise<void>;
  getAuthorEvidence(did: string): Promise<AuthorDidEvidence | undefined>;
  /** The highest versionId verified for an Original or an author DID. The SDK never lowers it. */
  getRetained(did: string): Promise<string | undefined>;
  putRetained(did: string, versionId: string): Promise<void>;
  /**
   * The anchor last reported for an anchored Original, so a later change of
   * anchor is reported, never silent (P9.16). Optional: a store without it
   * reports a change only within one verification.
   */
  getRetainedAnchor?(did: string): Promise<RetainedAnchor | undefined>;
  putRetainedAnchor?(did: string, anchor: RetainedAnchor): Promise<void>;
  /**
   * Optional. Mark an Original first stored by importing a carried file, and
   * ask whether one is marked. Reads of a marked Original make no resolver
   * request without the caller's own opt-in, because importing is not one
   * (P7.13; PROVISIONAL, as carried logs are). A store without these keeps
   * the mark only for the life of the SDK instance that imported it.
   */
  putCarriedImport?(did: string): Promise<void>;
  getCarriedImport?(did: string): Promise<boolean>;
  /**
   * Optional. Keep, and read back, the body the author chose when the entry
   * `versionId` was committed with `body: "full"`: its inscription carries the
   * full version, not no body (P9.17, P9.18, P9.30). Written before the entry
   * is committed, so a resumed, replaced or delegated inscription of it cannot
   * inscribe another body than the author chose. A store without these keeps
   * the choice only for the life of the SDK instance that committed it.
   */
  putBodyChoice?(did: string, versionId: string, body: "full"): Promise<void>;
  getBodyChoice?(did: string, versionId: string): Promise<"full" | undefined>;
  /** Keep a valid branch of an Original that diverges from its committed log. */
  putBranch(did: string, log: string): Promise<void>;
  getBranches(did: string): Promise<string[]>;
  /**
   * Keep a refused candidate (P6.8), one record per versionId. A later write for the same versionId
   * merges into the record (`mergeRefused`): the first entry stays, other signed copies, descendants
   * and labels are added, a historical-authority reason is never removed and nothing is lost,
   * whatever order the writes arrive in (D25).
   */
  putRefused(did: string, refused: StoredRefused): Promise<void>;
  getRefused(did: string): Promise<StoredRefused[]>;
  /** Forget a refused candidate, when its signer abandons it. Reconciling never drops it (P6.8). */
  dropRefused(did: string, versionId: string): Promise<void>;
  /** Keep the candidate being sent to a shared host; null forgets it once the host answers (P6.4). */
  putPending(did: string, pending: StoredPending | null): Promise<void>;
  getPending(did: string): Promise<StoredPending | undefined>;
  list(): Promise<string[]>;
}

/** The versionId a stored refused candidate's entry names. */
export function refusedVersionId(refused: StoredRefused): string {
  const entry = parseJson(refused.entry) as { versionId?: unknown };
  return typeof entry.versionId === "string" ? entry.versionId : "";
}

/**
 * The higher of two retained versionIds, so a store never lowers one (P7.8). VH versionIds
 * compare by version number; ids without one (a did:btco version) are replaced as given.
 */
export function higherVersion(current: string | undefined, next: string): string {
  const n = (id: string) => Number(/^(\d+)-/.exec(id)?.[1] ?? NaN);
  return current !== undefined && n(current) > n(next) ? current : next;
}

/** The versionId of a log's last line, or null for an empty log. */
export function headOf(log: string | undefined): string | null {
  if (!log) return null;
  const lines = log.trimEnd().split("\n");
  const last = parseJson(lines[lines.length - 1]) as { versionId?: unknown };
  return typeof last.versionId === "string" ? last.versionId : null;
}

export function staleHead(did: string, expected: string | null, actual: string | null): OriginalsError {
  return new OriginalsError("stale-parent", "STALE_PARENT", `${did} is at ${actual ?? "nothing"}, not ${expected ?? "nothing"}`);
}

/** An in-memory store. Commits are atomic because they are synchronous. */
export class MemoryStore implements OriginalsStore {
  private readonly originals = new Map<string, StoredOriginal>();
  /** Runtime-private (not only to TypeScript): nothing outside the store reaches the held bytes. */
  readonly #resources = new Map<string, Uint8Array>();
  private readonly authors = new Map<string, AuthorDidEvidence>();
  private readonly retained = new Map<string, string>();
  private readonly anchors = new Map<string, RetainedAnchor>();
  private readonly branches = new Map<string, string[]>();
  private readonly refused = new Map<string, StoredRefused[]>();
  private readonly pending = new Map<string, StoredPending>();
  private readonly carriedImports = new Set<string>();
  private readonly bodyChoices = new Map<string, "full">();

  get(did: string): Promise<StoredOriginal | undefined> {
    return Promise.resolve(this.originals.get(did));
  }

  commit(did: string, update: CommitUpdate): Promise<void> {
    const current = headOf(this.originals.get(did)?.log);
    if (current !== update.expectedHead) return Promise.reject(staleHead(did, update.expectedHead, current));
    this.originals.set(did, { log: update.log });
    return Promise.resolve();
  }

  /**
   * Digests whose held bytes matched them when put, with their size. The
   * bytes are private copies (`new Uint8Array`, a real copy even of a Node
   * Buffer, whose own `slice` would share the caller's memory), held in a
   * runtime-private field (`#resources`, which JavaScript cannot reach the way
   * it can a TypeScript `private`) and only ever handed out as copies, so
   * nothing outside the store can change them.
   */
  readonly #checked = new Map<string, number>();

  async putResource(digest: string, bytes: Uint8Array): Promise<void> {
    if (this.#resources.has(digest)) return;
    const copy = new Uint8Array(bytes);
    this.#resources.set(digest, copy);
    if ((await resourceDigestAsync(copy)) === digest && this.#resources.get(digest) === copy) this.#checked.set(digest, copy.length);
  }

  /**
   * Vouches only for bytes `getResource` serves from this class's own copies.
   * A subclass that overrides `getResource` serves other bytes, so it gets
   * nothing here: it must override `checkedResource` itself to opt in, and
   * then keep the contract above for the bytes it serves.
   */
  checkedResource(digest: string): Promise<number | undefined> {
    if (this.getResource !== memoryStoreGetResource) return Promise.resolve(undefined);
    return Promise.resolve(this.#checked.get(digest));
  }

  getResource(digest: string): Promise<Uint8Array | undefined> {
    const bytes = this.#resources.get(digest);
    return Promise.resolve(bytes === undefined ? undefined : new Uint8Array(bytes));
  }

  putAuthorEvidence(evidence: AuthorDidEvidence): Promise<void> {
    this.authors.set(evidence.did, structuredClone(evidence));
    return Promise.resolve();
  }

  getAuthorEvidence(did: string): Promise<AuthorDidEvidence | undefined> {
    const evidence = this.authors.get(did);
    return Promise.resolve(evidence ? structuredClone(evidence) : undefined);
  }

  getRetained(did: string): Promise<string | undefined> {
    return Promise.resolve(this.retained.get(did));
  }

  putRetained(did: string, versionId: string): Promise<void> {
    this.retained.set(did, higherVersion(this.retained.get(did), versionId));
    return Promise.resolve();
  }

  getRetainedAnchor(did: string): Promise<RetainedAnchor | undefined> {
    const anchor = this.anchors.get(did);
    return Promise.resolve(anchor ? { ...anchor, ...(anchor.unverifiable ? { unverifiable: [...anchor.unverifiable] } : {}) } : undefined);
  }

  putRetainedAnchor(did: string, anchor: RetainedAnchor): Promise<void> {
    this.anchors.set(did, { ...anchor });
    return Promise.resolve();
  }

  putCarriedImport(did: string): Promise<void> {
    this.carriedImports.add(did);
    return Promise.resolve();
  }

  getCarriedImport(did: string): Promise<boolean> {
    return Promise.resolve(this.carriedImports.has(did));
  }

  putBodyChoice(did: string, versionId: string, body: "full"): Promise<void> {
    this.bodyChoices.set(`${did} ${versionId}`, body);
    return Promise.resolve();
  }

  getBodyChoice(did: string, versionId: string): Promise<"full" | undefined> {
    return Promise.resolve(this.bodyChoices.get(`${did} ${versionId}`));
  }

  putBranch(did: string, log: string): Promise<void> {
    const known = this.branches.get(did) ?? [];
    if (!known.includes(log)) this.branches.set(did, [...known, log]);
    return Promise.resolve();
  }

  getBranches(did: string): Promise<string[]> {
    return Promise.resolve([...(this.branches.get(did) ?? [])]);
  }

  putRefused(did: string, refused: StoredRefused): Promise<void> {
    const known = this.refused.get(did) ?? [];
    const id = refusedVersionId(refused);
    const at = known.findIndex((r) => refusedVersionId(r) === id);
    if (at < 0) this.refused.set(did, [...known, { ...refused }]);
    else this.refused.set(did, known.map((r, k) => (k === at ? mergeRefused(r, refused) : r)));
    return Promise.resolve();
  }

  getRefused(did: string): Promise<StoredRefused[]> {
    return Promise.resolve((this.refused.get(did) ?? []).map((r) => ({ ...r })));
  }

  dropRefused(did: string, versionId: string): Promise<void> {
    this.refused.set(did, (this.refused.get(did) ?? []).filter((r) => refusedVersionId(r) !== versionId));
    return Promise.resolve();
  }

  putPending(did: string, pending: StoredPending | null): Promise<void> {
    if (pending) this.pending.set(did, { ...pending });
    else this.pending.delete(did);
    return Promise.resolve();
  }

  getPending(did: string): Promise<StoredPending | undefined> {
    const pending = this.pending.get(did);
    return Promise.resolve(pending ? { ...pending } : undefined);
  }

  /** Forget stored bytes, as a store that lost them would. */
  deleteResource(digest: string): void {
    this.#resources.delete(digest);
    this.#checked.delete(digest);
  }

  list(): Promise<string[]> {
    return Promise.resolve([...this.originals.keys()]);
  }
}

/**
 * `MemoryStore`'s own `getResource`, captured when this module loads: a later
 * patch of `MemoryStore.prototype.getResource` cannot make the comparison in
 * `checkedResource` pass for a reader that serves other bytes.
 */
// eslint-disable-next-line @typescript-eslint/unbound-method -- compared by identity, never called
const memoryStoreGetResource = MemoryStore.prototype.getResource;
