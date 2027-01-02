/**
 * The Originals SDK, local slice (plan 011, PR 4; spec sections 6 and 7).
 *
 * - Create prepares a genesis entry; without a signer it returns an explicit
 *   unsigned draft (P6.3).
 * - Edit and deactivate name their parent. A moved parent is a conflict, never
 *   a rebase (P4.5, P6.4).
 * - Commit signs, verifies the whole resulting history, stores new bytes and
 *   then replaces the log atomically (P6.1, P6.2). Retrying an accepted,
 *   identical candidate returns its checkpoint.
 * - Package, load and import work on evidence packages (section 7). Loading
 *   or importing never confers signing authority (P7.5, P8.4).
 * - Every verification compares against the highest versionIds this store has
 *   verified for the Original and its author DIDs, so an older prefix is stale
 *   (P7.6, P7.8). Reads, commits and imports retain the new highest; loading a
 *   package changes nothing.
 * - An unanchored Original is never current (P7.10): a valid one is reported
 *   valid as of its verified checkpoint (`validAsOf`), naming the signer DID
 *   versions relied on and when each history was obtained. Evidence is stamped
 *   with when and where the SDK obtained it: `package`, `host` (a hosted
 *   snapshot), `fetched` (`identityFetch`), `retained` (this store), or
 *   `supplied` (the `authors` option, with the caller's own `obtainedAt`).
 * - Publication (P3.6): `publish` lists a did:webvh alias that already points
 *   back to the Original. `loadPublished` is the public reader: it retrieves
 *   the hosted snapshot through the alias and verifies that exact checkpoint
 *   (P9.1). There are no witnesses (owner decision Q14).
 * - An import that diverges from the committed log keeps the other branch.
 *   From then on the Original reports the fork, with every branch, and is not
 *   current; edits continue on the local branch. Only anchoring settles a
 *   fork (P6.6, P9.16; owner decision Q5).
 * - Shared-host saves (P6.7, P6.8; ./shared.ts): `sign` makes a verified
 *   candidate against the exact local parent without committing it;
 *   `submit` sends it to the host and commits it locally only once the host
 *   accepts it. A stale-parent refusal keeps the draft and the signed
 *   candidate, labelled `refused`, beside the log and never in it, and the
 *   SDK never commits, packages, publishes or submits it again. `reconcile`
 *   fetches and verifies the host's new head and has the caller's signer sign
 *   the caller's reconciled change against it; the SDK never merges or signs
 *   on its own.
 * - Signer sets (P5.19–P5.23): `create` with `authors:
 *   {threshold, members}` and every member's signer, and `edit` (or
 *   `deactivate`, `publish`, `anchor`) with the signer references of an
 *   author entry and their `signers`. When the signers are not all present,
 *   `prepare*` makes a draft, `cosign` adds one signer's proof at a time, and
 *   `commitDraft` commits once every signer the entry names has signed.
 */
import { OriginalsError } from "@originals/vh";
import { bytesView, multibaseEncode, snapshotBytes, type DataIntegrityProof } from "@originals/vh/crypto";
import { canonicalize, isJsonObject, parseJson, type JsonObject } from "@originals/vh/json";
import { serializeLog, utf8Length, vhHash, type LogEntry, type UnsignedEntry } from "@originals/vh/log";
import {
  prepareCreateOriginal,
  prepareDeactivateOriginal,
  prepareUpdateOriginal,
  checkAlias,
  resourceDigest,
  resourceDigestAsync,
  signerLocation,
  verifyAuthorHistory,
  verifyOriginal,
  authorRefsOf,
  parseBtcoAlias,
  anchoringIndex,
  carriedDisclosure,
  locateCarrier,
  readCarriedFile,
  writeCarriedFile,
  ORIGINALS_INSCRIPTION_MAX_BYTES,
  ORIGINALS_LIMITS,
  isImageMediaType,
  checkScopeChange,
  outsideGrant,
  DEFAULT_SCOPE_VIEWS,
  type ScopeCheck,
  type Carrier,
  type CarriedDisclosure,
  type CarriedFileReport,
  type AliasEvidence,
  type AliasReport,
  type AssetState,
  type AuthorDidEvidence,
  type AuthorRef,
  type AuthorSet,
  type EditorGrant,
  type EditorRef,
  type EntryState,
  type OriginalsReport,
  type ParentEvidence,
  type ParentRef,
  type PreviewDescriptor,
  type ResourceDescriptor,
  type ResourceVersion,
  type RetainedVersions,
  type SatEvidence,
  type ValidAsOf,
  type VerifyOriginalOptions,
} from "@originals/vh/originals";
import { didWebvhFilesUrl, didWebvhLogUrl, parseDidWebvh } from "@originals/vh/webvh";
import { inscriptionMetadata } from "./inscription.js";
import { isLocalCopy } from "./local-copy.js";
import { MANIFEST, parentDidOf, parentPath, signerPath, readEvidence, readEvidenceFiles, readManifest, writeEvidence, type EvidenceContents, type EvidenceManifest, type MissingItem } from "./evidence.js";
import { HOSTED_PREFIX, assertHostable, type HostedFetch, type RetrievalLimits } from "./hosting.js";
import { Retrieval, retrievalPlan } from "./retrieval.js";
import { describeEntry, summarize, type EntrySummary, type OriginalsSigner } from "./signer.js";
import type { HostAnswer, SharedHost, Submission } from "./shared.js";
import { MemoryStore, headOf, higherVersion, refusedVersionId, staleHead, type OriginalsStore, type StoredRefused } from "./store.js";
import type { ZipLimits } from "./zip.js";
import type { PreviewReport } from "./preview.js";

export type AuthorSource = AuthorDidEvidence[] | ((did: string) => Promise<AuthorDidEvidence | undefined>);

export interface OriginalsSDKOptions {
  store?: OriginalsStore;
  /**
   * Where author DID histories come from. Give each its `obtainedAt` (ISO
   * 8601): reports on unanchored Originals state when the evidence they relied
   * on was obtained (P7.10), and say null when it was not given.
   */
  authors: AuthorSource;
  /** Milliseconds since the epoch; used for entry timestamps and verification time. */
  clock?: () => number;
  /** Bounds on one evidence package: `load`, `import`, and the snapshot `loadPublished` retrieves. */
  archiveLimits?: ZipLimits;
  /**
   * Whole-operation bounds on `loadPublished` (PROVISIONAL; `RETRIEVAL_LIMITS`).
   * Its byte budget defaults to `archiveLimits.maxTotalBytes`.
   */
  retrievalLimits?: RetrievalLimits;
  /**
   * The largest resource version this SDK publishes or sends to a shared host, in bytes. It may
   * lower the 64 MiB a hosted reader fetches (P8.5, P14.13), for a host that serves less, but never
   * raise it: a larger value is held to 64 MiB. Defaults to 64 MiB.
   */
  hostedResourceLimit?: number;
  /**
   * Retrieve a did:webvh signer identity's log where P5.14 says to find it:
   * at the location of the DID in the verification method id of the latest
   * entry that identity signed. Redirects must not be followed (P8.5);
   * `safeFetch` fits: `async (url, o) => (await safeFetch(url, o)).bytes`.
   * A log retrieved there that verifies from the identity DID's genesis, and
   * extends any other evidence for it, is used, and the report states its URL,
   * when it was retrieved and its latest versionId. Its freshness is
   * established only when the DID's own witnesses approve that version and
   * the version's `id` names the location (P7.8; owner decision, 23 Oct
   * 2026; originals-spec #51, merged); otherwise, or if it cannot be obtained, it is not established.
   *
   * Bounded (08b review R1, R2, A4): only the author DID fixed at genesis is
   * an identity to retrieve, and its location is read from the log's
   * VH-chained entries. At most two requests (log and witness file) per
   * identity are made. In `loadPublished` they are planned and counted in the
   * call's retrieval budget, deadline and signal; every other operation gives
   * them a budget of its own from `retrievalLimits`, and an identity not
   * retrieved within it keeps its freshness not established. Without this
   * option nothing is ever requested.
   */
  identityFetch?: HostedFetch;
}

/**
 * The Original's one resource at genesis, its version 1 (P4.1, P4.4; owner
 * decision of 1 November 2026, originals-spec #53).
 */
export interface ResourceInput {
  mediaType: string;
  bytes: Uint8Array;
}

/**
 * The resource's next version (P4.1, P4.4; originals-spec #53). An Original
 * has exactly one resource, never added, removed or replaced by another; new
 * bytes are its next version, and the same bytes leave the version unchanged.
 * An editor needs a grant with `resource: true` (P5.16).
 */
export interface ResourceChange {
  bytes: Uint8Array;
  /** Defaults to the current media type. */
  mediaType?: string;
  /** The digest the caller edited from; a different current digest is a conflict (P4.5). */
  expectedDigest?: string;
}

export interface CreateInput {
  name: string;
  metadata?: JsonObject;
  /** The Original's one resource (P4.1). */
  resource: ResourceInput;
  /** The author: give this, or `authors` for a signer set. */
  author?: AuthorRef;
  /**
   * A signer set instead of one author (P5.19–P5.23): every
   * member's reference, since every member signs genesis (P5.19), and the
   * threshold of members that signs each later author entry (P5.20).
   */
  authors?: { threshold: number; members: AuthorRef[] };
  /** Editor grants (P5.15; PROVISIONAL member names, D4). */
  editors?: EditorGrant[];
  /**
   * A parent Original whose editor grants this one inherits, and the pin: a
   * versionId of the parent's log (P5.24). Set only now; later entries may
   * only advance the pin. The parent's author has no authority here.
   */
  parent?: ParentRef;
}

/** Who signs: one signer, or each signer of a set Original's author entry (P5.19). */
export interface SignersInput {
  signer?: OriginalsSigner;
  /** A set Original's author entry: one signer per signer reference, in any order (P5.22). */
  signers?: OriginalsSigner[];
}

export interface EditInput {
  /** The checkpoint this edit builds on. */
  parent: string;
  name?: string;
  metadata?: JsonObject | null;
  /** The resource's next version; omitted keeps the current one (P4.1). Earlier versions stay in history (P8.3). */
  resource?: ResourceChange;
  /**
   * The author reference: required for an author's edit; an editor's edit
   * carries its parent's (P5.16). For a set Original, the references of the
   * members that sign it: at least the parent's threshold (P5.20).
   */
  author?: AuthorRef | AuthorRef[];
  /**
   * Replace the signer set, or introduce one in a single-author Original
   * (P5.20, P5.21): every added member signs. Author only.
   */
  authors?: AuthorSet;
  /**
   * Edit as a granted editor (P5.16): the editor DID, its verification method
   * and exact versionId. The signer is the editor's key. The grant in the
   * parent's state must cover every change, or nothing is signed.
   */
  editor?: EditorRef;
  /** Replace the editor grants; null removes them all (P5.15, P5.17). Author only. */
  editors?: EditorGrant[] | null;
  /**
   * For an anchored Original, what its inscription carries (P9.30): see
   * `PreviewChoice`. Refused for an Original no anchoring entry has been
   * signed for: previews are made only for Bitcoin (PREVIEW_NOT_FOR_BITCOIN).
   */
  body?: PreviewChoice["body"];
  preview?: PreviewChoice["preview"];
  /**
   * For a child Original, the version of its parent's log this entry pins
   * (P5.24): the same as, or later than, its parent entry's. By default the
   * newest version of the parent this store holds that follows the current
   * pin. An editor relying on an inherited grant is judged at this pin.
   */
  pin?: string;
  /**
   * An editor entry relying on a scoped grant (P5.28) is checked against the
   * scope before anyone is asked to sign: a change outside it is refused
   * (`SCOPE_OUTSIDE`, `outside-grant`, naming the paths or operations), and
   * so is one the SDK cannot check (`SCOPE_UNCHECKED`, `incomplete-evidence`:
   * an unknown scope type, a media type with no view here, or bytes this
   * store does not hold). `"allow"` lets an unchecked one be signed anyway.
   * The SDK still cannot verify the signed entry, so it neither commits nor
   * submits it: `sign` returns it with `scope.status: "unchecked"`, for a
   * verifier that holds what the check needs. Never a pass (P5.28).
   */
  uncheckedScope?: "refuse" | "allow";
}

/**
 * The scope check made before signing an editor entry (P5.28): `checked`, or
 * `unchecked` when the caller allowed it (`EditInput.uncheckedScope`).
 */
export interface ScopeCheckResult {
  status: "checked" | "unchecked";
  type: string;
  source: "direct" | "inherited";
  /** For an unchecked scope: why, and the objects it lacked. */
  reason?: Extract<ScopeCheck, { status: "unchecked" }>["reason"];
  missing?: string[];
}

/**
 * What an entry prepared for Bitcoin names as its preview (P9.30, P14.5;
 * owner decision, 18 November 2026). Only the anchoring entry and entries
 * after it are prepared for Bitcoin.
 *
 * - `body: "preview"` (the default): name a preview when the entry may name a
 *   new one, that is, the anchoring entry or an entry with a new version: for
 *   a version of an `image/` type, the writer generates a WebP of at most
 *   8,192 bytes (`generateImagePreview`), never the author; for any other
 *   type, the author's `preview`, or none. An entry that keeps the version
 *   keeps its parent's preview, or none. With none named, the inscription has
 *   no body unless the full version is chosen when inscribing.
 * - `body: "full"`: name no preview, so the inscription can carry the full
 *   version, within 350,000 bytes with its entries (P9.17). For an entry that
 *   keeps the version, this removes the parent's preview until the version
 *   next changes. The choice is kept with the entry (`chosenBody`, the
 *   store's `putBodyChoice`): `prepareEntryInscription` inscribes the full
 *   version by default and refuses another body (BODY_CHOICE_CONFLICT).
 *
 * Whatever is named, the commit's `preview` says what, or why none, so the
 * author can be told (P9.30).
 */
export interface PreviewChoice {
  body?: "preview" | "full";
  /** The author's preview of a version that is not an image: any media type, 1 to 8,192 bytes. */
  preview?: { bytes: Uint8Array; mediaType: string };
}

export interface Draft {
  readonly kind: "draft";
  readonly signed: false;
  /** The Original's did:vh. */
  readonly original: string;
  /** The checkpoint the draft builds on, or null for a create. */
  readonly parent: string | null;
  /** The unsigned entry; preparing again makes a new candidate (P4.5). */
  readonly entry: UnsignedEntry;
  readonly summary: EntrySummary;
  /** What the signer is shown (P5.11): `describeEntry(summary)`. */
  readonly display: string;
  /** New resource bytes by digest, and the bytes of a preview the entry names (P9.30). */
  readonly bytes: ReadonlyMap<string, Uint8Array>;
  /** For an entry prepared for Bitcoin: the preview it names, or why none, to tell the author (P9.30). */
  readonly preview?: PreviewReport;
  /**
   * The proofs collected so far by `cosign`, in the order they came (P5.22). `commitDraft` orders them by signer once every signer has signed.
   */
  readonly proofs?: readonly DataIntegrityProof[];
  /** `EditInput.uncheckedScope`: an unchecked scope is signed only with `"allow"` (P5.28). */
  readonly uncheckedScope?: "refuse" | "allow";
}

/** A signed entry verified against its exact parent, not yet history (P6.1). */
export interface SignedCandidate {
  readonly kind: "candidate";
  readonly original: string;
  /** The checkpoint it extends; null for a genesis entry. */
  readonly parent: string | null;
  readonly versionId: string;
  readonly entry: LogEntry;
  /** The entry as one JSON line, no newline: the exact bytes a host stores and compares (P6.7). */
  readonly line: string;
  readonly summary: EntrySummary;
  /** New resource bytes by digest, and the bytes of a preview the entry names (P9.30). */
  readonly bytes: ReadonlyMap<string, Uint8Array>;
  /** For an entry prepared for Bitcoin: the preview it names, or why none (P9.30). */
  readonly preview?: PreviewReport;
  /**
   * An editor entry signed with an unchecked scope (`uncheckedScope: "allow"`,
   * P5.28): this SDK cannot verify it, so it is never committed or submitted
   * here; its `line` is for a verifier that holds what the check needs.
   */
  readonly scope?: ScopeCheckResult;
}

/**
 * A candidate a shared host refused for stale parent or historical authority
 * (P6.8). Kept for the signer's intended change, never used as history: the
 * SDK never commits, packages, publishes, resubmits or inscribes it.
 */
export interface RefusedCandidate {
  readonly label: "refused";
  readonly original: string;
  readonly parent: string;
  readonly versionId: string;
  /** The parsed refused entry. */
  readonly entry: LogEntry;
  /** The refused signed entry, exactly as submitted. */
  readonly line: string;
  readonly historicalAuthorityReason?: string;
  /** The draft it was signed from: the same entry without its proof, with its new bytes. */
  readonly draft: Draft;
  /** The host's head when it refused. */
  readonly hostHead: string;
  /** The accepted candidate that carried its change, once reconciled. */
  readonly reconciledAs?: string;
  /**
   * Entries committed locally after this one, kept with it on a local branch: blocked by this
   * refusal, not refused by the host themselves (P6.8, D25). Empty unless the entry was committed.
   */
  readonly blocked: string[];
  /** The exact signed lines of the `blocked` entries, in log order, for local recovery (D25). */
  readonly blockedLines: string[];
  /** Other exact signed lines of this same version (a re-signed copy), for recovery (D25). */
  readonly copies: string[];
}

export type SubmitResult =
  | {
      status: "accepted" | "already-accepted";
      /** The candidate's checkpoint, now committed locally. */
      checkpoint: string;
      /** The host's current head. */
      hostHead: string;
      /** True when the host's head is past this checkpoint; `sync` fetches it. */
      behind: boolean;
      original: OriginalView;
    }
  | { status: "stale-parent"; hostHead: string; refused: RefusedCandidate }
  | { status: "historical-authority"; hostHead: string; reason: string; refused: RefusedCandidate };

/** The content a reconciled candidate changes; its parent is always the host's new head. */
export type ReconciledChange = Pick<EditInput, "name" | "metadata" | "resource">;

export interface ReconcileInput {
  host: SharedHost;
  /** The refused candidate this reconciles, if any; it is forgotten once the reconciled one is accepted. */
  refused?: string;
  /** The author reference, or a set Original's signer references (P5.19). */
  author: AuthorRef | AuthorRef[];
  /** An authorized signer: the SDK never signs on anyone's behalf (P6.8). */
  signer?: OriginalsSigner;
  /** A set Original's signers, one per signer reference (P5.19). */
  signers?: OriginalsSigner[];
  /**
   * The reconciled change, or a function that returns it from the new head
   * and the refused candidate. Required: the SDK never merges (P6.8).
   */
  change: ReconciledChange | ((context: { head: OriginalView; refused?: RefusedCandidate }) => ReconciledChange | Promise<ReconciledChange>);
}

export interface OriginalView {
  did: string;
  checkpoint: string;
  head: string;
  state: AssetState;
  resources: ResourceVersion[];
  /** Never true for an unanchored Original (P7.10). */
  current: boolean;
  /**
   * P7.10: the checkpoint this result is valid as of, the signer DID versions
   * it relied on and when each history was obtained, for an anchored Original
   * as for an unanchored one; null when it does not verify (see
   * `report.reasons`). Entries that are historically authorized
   * only are in `report.historicallyAuthorizedOnly` (P7.9).
   */
  validAsOf: ValidAsOf | null;
  report: OriginalsReport;
}

export interface CommitResult {
  status: "committed" | "duplicate";
  original: OriginalView;
  /**
   * For an entry prepared for Bitcoin (the anchoring entry and every later
   * one): the preview it names, or why none. Show `message` to the author: an
   * image the writer could not decode, or could not fit in 8,192 bytes, gets
   * no preview, and the author must be told (P9.30).
   */
  preview?: PreviewReport;
}

export interface EvidencePackage {
  bytes: Uint8Array;
  manifest: EvidenceManifest;
}

export interface LoadedEvidence {
  manifest: EvidenceManifest;
  report: OriginalsReport;
  reasons: string[];
  /**
   * P7.14: for an anchored Original read without the anchor (no `bitcoin`
   * evidence), the versionIds of the anchoring entry and every later entry
   * in this copy. They are not checked against the anchor: `report` covers at
   * most the entries before the anchoring entry, with `bitcoin-evidence-missing`
   * among `reasons`. Empty otherwise.
   */
  notCheckedAgainstAnchor: string[];
}

export interface PublishedOriginal extends LoadedEvidence {
  alias: AliasReport;
  /**
   * The exact hosted snapshot verifies: valid history ending at the manifest's
   * checkpoint, author binding, complete identity evidence, no served bytes
   * that fail their digest, and the alias in both directions (P9.1, P3.6).
   * Missing bytes do not fail it: they are unavailable content, reported in
   * `report.resources` (P7.3, P7.4, P9.18); an application that needs the
   * content checks that too. It is never the latest state of an unanchored
   * Original: that is valid only as of the snapshot's checkpoint
   * (`report.validAsOf`, P7.10).
   */
  verified: boolean;
}

/**
 * Leave resource versions' bytes out of a package (P7.1, P7.4, P14.10): a
 * partial package lists each as a missing resource item, so a reader that
 * already holds them (a server one save behind) is sent only what it lacks.
 * A version is left out when it is one of the first `throughVersion`
 * versions or its digest is in `digests`, unless a version that is packaged
 * names the same bytes. Leaving bytes out never changes what verifies:
 * missing bytes are unavailable content, never a failure (P7.3).
 */
export interface OmitResources {
  throughVersion?: number;
  digests?: Iterable<string>;
}

export interface PackageOptions {
  /** Package through this checkpoint rather than the head (P7.1, P7.6). */
  checkpoint?: string;
  omitResources?: OmitResources;
}

export interface ImportOptions {
  /** Refuse (IMPORT_REJECTED) a package for any other Original, before anything is stored. */
  original?: string;
  /**
   * Accept a partial package only when this store already holds the bytes of
   * every version it leaves out, each matching its digest, and refuse one
   * whose packaged bytes do not match (P4.3). Checked before anything is
   * stored: RESOURCES_NOT_HELD (unavailable-bytes, `details.missing`) or
   * RESOURCE_DIGEST_MISMATCH (invalid-evidence).
   */
  requireResources?: boolean;
}

export interface ImportResult {
  status: "imported" | "already-current" | "kept-newer-local" | "conflict";
  original: OriginalView;
}

/**
 * Where a carried file's checkpoint comes from (P7.15): the head or an exact
 * committed checkpoint, and for an anchored Original what an adapter read
 * from its anchoring sat, without which no checkpoint from the anchoring
 * entry on is accepted.
 */
export interface CarryOptions {
  checkpoint?: string;
  bitcoin?: SatEvidence[];
}

/**
 * A carried file (P7.11): the version's exact bytes with the log from genesis
 * through the checkpoint in its media type's carrier. It is never an evidence
 * package and makes no claim to be complete.
 */
export interface CarriedFile {
  kind: "carried-file";
  bytes: Uint8Array;
  original: string;
  checkpoint: string;
  mediaType: string;
  carrier: Carrier;
  /** What the file discloses, as the user was told before it was written (P7.15). */
  disclosure: CarriedDisclosure;
}

export interface ReadCarriedOptions {
  /**
   * The caller's explicit opt-in to resolve the signer DIDs the carried log
   * names, through the configured `authors` source when it is a function
   * (P7.13, P8.5). Without it only signer histories this store retained, or
   * the configured `authors` list, are used, and no request is made: a file
   * opened, previewed or imported never resolves a DID.
   */
  resolveSigners?: boolean;
  /** A file name, extension or declared media type: only a hint of which carrier to try first (P14.14). */
  hint?: string;
  /** What an adapter read from the anchoring sat of an anchored Original (P7.14). */
  bitcoin?: SatEvidence[];
}

export interface ImportCarriedOptions extends ReadCarriedOptions {
  /** Refuse (IMPORT_REJECTED) a carried log of any other Original. */
  original?: string;
}

/** One candidate for a signer DID's evidence, with the versionIds of its log that verify (P7.8). */
interface HeldEvidence {
  evidence: AuthorDidEvidence;
  ids: string[] | undefined;
  complete: boolean;
}

/** True when `a`'s verified versionIds are `b`'s, then possibly more. */
function extendsIds(a: string[], b: string[]): boolean {
  return a.length >= b.length && b.every((id, i) => a[i] === id);
}

/**
 * The evidence to verify with, of `candidates` (most preferred first), compared
 * by the versionIds that verify, never by their bytes: the one with the newest
 * verified version is used (P7.8, P7.9; originals-spec #47,
 * merged). Two whose verified versions diverge are an identity fork: the
 * first is used, and `fork` names the other's versionId where they diverge,
 * which the verifier reports as AUTHOR_DID_FORK, incomplete identity evidence
 * (P7.8). `newest` is the newest verified versionId known, so a log that falls
 * short of it is stale.
 */
function newestEvidence(candidates: HeldEvidence[]): { chosen: AuthorDidEvidence; newest?: string; fork?: string } | undefined {
  const [first, ...rest] = candidates;
  if (!first) return undefined;
  let best = first;
  let fork: string | undefined;
  for (const c of rest) {
    if (!c.ids || !best.ids) {
      if (!best.ids && c.ids) best = c;
      continue;
    }
    if (extendsIds(c.ids, best.ids)) {
      if (c.ids.length > best.ids.length || (!best.complete && c.complete)) best = c;
    } else if (!extendsIds(best.ids, c.ids)) {
      const at = c.ids.findIndex((id, i) => best.ids![i] !== id);
      fork ??= c.ids[at];
    }
  }
  const verified = candidates.flatMap((c) => (c.ids && c.ids.length > 0 ? [c.ids] : []));
  const longest = verified.reduce<string[] | undefined>((a, b) => (!a || b.length > a.length ? b : a), undefined);
  return { chosen: best.evidence, ...(longest ? { newest: longest[longest.length - 1] } : {}), ...(fork ? { fork } : {}) };
}

function sdkError(category: ConstructorParameters<typeof OriginalsError>[0], code: string, message: string, details?: Record<string, unknown>): never {
  throw new OriginalsError(category, code, message, details);
}

const typedArrayBufferOf = (() => {
  // eslint-disable-next-line @typescript-eslint/unbound-method
  const get = Object.getOwnPropertyDescriptor(Object.getPrototypeOf(Uint8Array.prototype) as object, "buffer")!.get!;
  return (value: Uint8Array) => get.call(value) as ArrayBufferLike;
})();
// ArrayBuffer's own `detached` getter where the platform has it, called intrinsically: never a
// property the caller could define on the buffer.
// eslint-disable-next-line @typescript-eslint/unbound-method -- called with .call
const detachedGetter = Object.getOwnPropertyDescriptor(ArrayBuffer.prototype, "detached")?.get;
const isDetached = (buffer: ArrayBufferLike): boolean => {
  if (!detachedGetter) return false;
  try {
    return detachedGetter.call(buffer) === true;
  } catch {
    return false; // a SharedArrayBuffer has no detached state
  }
};

/**
 * A private copy of caller bytes, from the view `bytesView` built (never the
 * array's own properties: a Node Buffer's own `slice` would alias, and an
 * own `constructor` could make `slice` return other bytes). An empty array
 * is the empty resource, except that a detached or out-of-bounds view throws
 * the TypeError it did: this realm's own `slice` validates the array before
 * it would look at anything else, so for those it throws first.
 */
function copyBytes(view: Uint8Array, original: Uint8Array): Uint8Array {
  if (view.length > 0) return new Uint8Array(view);
  if (isDetached(typedArrayBufferOf(original))) Uint8Array.prototype.slice.call(original);
  // Validates without creating anything: throws for an out-of-bounds view of a shrunk buffer.
  Uint8Array.prototype.fill.call(original, 0, 0, 0);
  return new Uint8Array(0);
}

/**
 * The bytes of the resource version `digest` names (P4.3), or undefined: a
 * private copy taken when this is called, before anything is awaited, and the
 * copy is what is hashed and returned. Every size and every caller alike
 * (`resourceBytes`, pending and refused drafts, `package`, kept evidence): the
 * bytes returned, archived or stored are exactly the bytes whose digest was
 * checked, whatever a store, host or caller later does to its own buffer. As
 * when the digest was computed synchronously, the answer is the bytes as they
 * were when read. An empty view (a detached buffer's, say) is the empty
 * resource it hashed as; a value that is not a Uint8Array is hashed as given,
 * and refused as it was.
 */
/**
 * P5.28, P5.6: an entry signed with an unchecked scope does not verify here, so this SDK never keeps
 * it as history or sends it as an accepted save; its `line` goes to a verifier that can check it.
 */
function uncheckedNotKept(candidate: SignedCandidate, what: "committed" | "submitted"): void {
  if (candidate.scope?.status === "unchecked") {
    sdkError("incomplete-evidence", "SCOPE_UNCHECKED", `${candidate.versionId} was signed with its ${candidate.scope.type} scope unchecked (${candidate.scope.reason ?? "unchecked"}); this SDK cannot verify it, so it is not ${what} here (P5.28)`, { ...candidate.scope });
  }
}

async function checkedBytes(data: Uint8Array, digest: string): Promise<Uint8Array | undefined> {
  // A Uint8Array of any realm (an iframe's or a `vm` context's too) is copied through its internal
  // slots; a store handing over another realm's buffer gets the same guarantee as any other.
  const copy = snapshotBytes(data);
  if (copy === undefined) return resourceDigest(data) === digest ? data : undefined;
  return (await resourceDigestAsync(copy)) === digest ? copy : undefined;
}

interface SigningContext {
  stored: string;
  parentEntry?: UnsignedEntry;
  predecessor?: string;
  afterAnchor: boolean;
}

/**
 * P9.17 (originals-spec #53): after the anchoring entry each entry is published in an inscription
 * of its own, its metadata and the body it plans (P9.30) together at most 350,000 bytes. One that
 * could never be inscribed would block every later publication, so it is not signed into history.
 */
function checkInscribable(e: LogEntry, preview: PreviewReport | undefined): void {
  const size = inscriptionMetadata([JSON.stringify(e)]).length + plannedBody(e, preview);
  if (size > ORIGINALS_INSCRIPTION_MAX_BYTES) {
    sdkError("limit-exceeded", "INSCRIPTION_TOO_LARGE", `entry ${e.versionId} and the resource version it names would be ${size} bytes; an inscription holds at most ${ORIGINALS_INSCRIPTION_MAX_BYTES} (P9.17)`, { size, limit: ORIGINALS_INSCRIPTION_MAX_BYTES });
  }
}

/** The references whose proofs an entry needs, in proof order: its editor, its author, or a set Original's signers (P5.2, P5.16, P5.22). */
function namedSigners(entry: UnsignedEntry): AuthorRef[] {
  const state = entry.state as unknown as EntryState;
  return state.editor ? [state.editor] : authorRefsOf(state);
}

/**
 * The signers given, with the proofs already collected, are exactly the signers the entry names
 * (P5.19), checked before anyone is asked to sign: none outside it, none twice, none left out.
 */
function checkCoverage(named: AuthorRef[], had: readonly DataIntegrityProof[], signers: OriginalsSigner[]): void {
  const vms = [...had.map((p) => p.verificationMethod), ...signers.map((s) => s.verificationMethod)];
  for (const vm of vms) {
    if (!named.some((r) => r.verificationMethod === vm)) sdkError("invalid-evidence", "SIGNER_NOT_NAMED", `${vm} is not a signer this entry names (P5.22)`);
  }
  if (new Set(vms).size !== vms.length) sdkError("invalid-evidence", "PROOF_DUPLICATE", "a signer is given twice, or has already signed this draft");
  const missing = named.filter((r) => !vms.includes(r.verificationMethod));
  if (missing.length > 0) {
    const code = signers.length === 0 ? "PROOF_MISSING" : "SIGNER_MISSING";
    sdkError("unauthorized-key", code, `the entry names ${missing.map((r) => r.did).join(", ")} as signers; ${signers.length === 0 ? "they have not cosigned" : "no signer was given for them"} (P5.22)`);
  }
}

/** The proofs in the order of the signer references (P5.22). */
function ordered(named: AuthorRef[], proofs: DataIntegrityProof[]): DataIntegrityProof[] {
  return named.map((r) => proofs.find((p) => p.verificationMethod === r.verificationMethod)!);
}

/** `signers`, or the one `signer`, or undefined when neither is given (a draft). */
function signersOf(input: SignersInput): OriginalsSigner | OriginalsSigner[] | undefined {
  if (input.signers !== undefined && input.signer !== undefined) sdkError("invalid-evidence", "INPUT_INVALID", "give `signer`, or `signers` for a set Original's author entry, not both");
  if (input.signers !== undefined && !Array.isArray(input.signers)) sdkError("invalid-evidence", "INPUT_INVALID", "`signers` is an array of signers");
  return input.signers ?? input.signer;
}

/** A create's signer set (P5.19): the members as signer references and the set they form, or undefined for one author. */
function signerSetOf(input: CreateInput): { author: AuthorRef[]; authors: AuthorSet } | undefined {
  if (input.authors === undefined) return undefined;
  if (input.author !== undefined) sdkError("invalid-evidence", "INPUT_INVALID", "give `author`, or `authors` for a signer set (P5.19), not both");
  const a = input.authors;
  if (typeof a !== "object" || a === null || !Array.isArray(a.members)) sdkError("invalid-evidence", "INPUT_INVALID", "authors is {threshold, members}: the members' author references (P5.19)");
  exactKeys(a, ["threshold", "members"], "authors");
  return { author: a.members, authors: { threshold: a.threshold, dids: a.members.map((m) => m?.did) } };
}

function exactKeys(value: object, allowed: string[], where: string): void {
  for (const key of Object.keys(value)) {
    if (!allowed.includes(key)) sdkError("invalid-evidence", "INPUT_INVALID", `${where} has an unknown field ${key}`);
  }
}

function lines(log: string): string[] {
  return log.length === 0 ? [] : log.trimEnd().split("\n");
}

function versionIds(log: string): string[] {
  return lines(log).map((line) => (parseJson(line) as { versionId: string }).versionId);
}

/** The pin a log's last entry names (P5.24), unverified; undefined when it names none. */
function lastPin(log: string): string | undefined {
  const all = lines(log);
  try {
    const pin = (JSON.parse(all[all.length - 1]) as { state?: { asset?: { parent?: { versionId?: unknown } } } }).state?.asset?.parent?.versionId;
    return typeof pin === "string" ? pin : undefined;
  } catch {
    return undefined;
  }
}

/** The index of a log's anchoring entry, its first naming a did:btco alias (P9.10), before verification; -1 with none or an unreadable line. */
function anchoringIndexOf(logLines: string[]): number {
  try {
    return anchoringIndex(logLines.map((line) => JSON.parse(line) as unknown));
  } catch {
    return -1; // verification reports the malformed line
  }
}

/** A line's versionId as written, before verification, if it names one. */
function versionIdOfLine(line: string): string[] {
  try {
    const v = (JSON.parse(line) as { versionId?: unknown }).versionId;
    return typeof v === "string" ? [v] : [];
  } catch {
    return [];
  }
}

/** A log line in canonical (JCS) form: equal for any two encodings of the same signed entry (P14.2). */
function canonicalLine(line: string): string {
  return canonicalize(parseJson(line));
}

/** Lines of a log, each ending in its line feed: the leading lines' exact text (P14.2). */
function serializeLines(logLines: string[]): string {
  return logLines.map((line) => `${line}\n`).join("");
}

/** The signer identity DIDs a log names: its author and each editor of an editor entry (P7.1), before verification. */
function signerDidsOf(log: string): string[] {
  return [...signerRolesOf(log).keys()];
}

/**
 * Each signer identity DID a log names, with its role: the author, each signer of a set Original
 * (P5.19), and each editor of an editor entry (P7.1), before verification. A DID named as an
 * author anywhere is an author.
 */
function signerRolesOf(log: string): Map<string, "author" | "editor"> {
  const dids = new Map<string, "author" | "editor">();
  for (const line of lines(log)) {
    try {
      const entry = JSON.parse(line) as { state?: { author?: { did?: unknown } | Array<{ did?: unknown }>; editor?: { did?: unknown } } };
      const author = entry.state?.author;
      for (const ref of Array.isArray(author) ? author : [author]) if (typeof ref?.did === "string") dids.set(ref.did, "author");
      if (typeof entry.state?.editor?.did === "string" && !dids.has(entry.state.editor.did)) dids.set(entry.state.editor.did, "editor");
    } catch {
      // Verification reports the malformed line.
    }
  }
  return dids;
}

type ChainedEntry = JsonObject & { versionId: string };

/**
 * The parsed entries of the log's VH-chained prefix: each versionId is the
 * hash of its entry over its predecessor's versionId (the SCID for the
 * first), as VH-Log chains them. Checking this needs no key, so it can be
 * done before identity evidence is retrieved; it stops at the first line
 * that does not chain.
 */
function chainedEntries(log: string): ChainedEntry[] {
  const out: ChainedEntry[] = [];
  let predecessor: unknown;
  for (const [i, line] of lines(log).entries()) {
    try {
      const entry = parseJson(line);
      if (!isJsonObject(entry) || typeof entry.versionId !== "string") break;
      const id = /^(\d+)-(.+)$/.exec(entry.versionId);
      if (!id || Number(id[1]) !== i + 1) break;
      if (i === 0) predecessor = isJsonObject(entry.parameters) ? entry.parameters.scid : undefined;
      if (typeof predecessor !== "string") break;
      const { proof: _proof, ...unsigned } = entry;
      if (vhHash({ ...unsigned, versionId: predecessor }) !== id[2]) break;
      out.push(entry as ChainedEntry);
      predecessor = entry.versionId;
    } catch {
      break;
    }
  }
  return out;
}

/**
 * The signer identities whose logs `identityFetch` may retrieve (P5.14): the
 * author DID fixed at genesis (P5.8), and each editor DID a grant names in
 * the state of one of the first `verified` entries (P5.15), which the
 * verifier has checked. No other DID a line names is an identity of the
 * Original, so none is requested.
 */
function retrievableIdentities(chained: ChainedEntry[], verified: number): string[] {
  const out = new Set<string>();
  // The author, or every member of a set Original's genesis set, who all sign it (P5.19).
  const genesis = isJsonObject(chained[0]?.state) ? chained[0].state.author : undefined;
  for (const author of Array.isArray(genesis) ? genesis : [genesis]) if (isJsonObject(author) && typeof author.did === "string") out.add(author.did);
  for (const entry of chained.slice(0, verified)) {
    const asset = isJsonObject(entry.state) ? entry.state.asset : undefined;
    const editors = isJsonObject(asset) && Array.isArray(asset.editors) ? asset.editors : [];
    for (const grant of editors) if (isJsonObject(grant) && typeof grant.did === "string") out.add(grant.did);
    // A member a verified entry adds to the signer set (P5.20).
    const set = isJsonObject(asset) && isJsonObject(asset.authors) && Array.isArray(asset.authors.dids) ? asset.authors.dids : [];
    for (const did of set) if (typeof did === "string") out.add(did);
  }
  return [...out];
}

/**
 * Where to retrieve `did`'s log (P5.14), in the order to try: the DID in the
 * verification method id of the latest entry `did` signed among the first
 * `verified` chained entries, those that verified with the identity evidence
 * already held (08b review r2 #5). A hash-chained line anyone can append,
 * whose proof does not verify, chooses nothing once an entry by `did` has
 * verified. An editor entry is signed by its editor; the author reference it
 * carries is its parent's and says nothing of where the author is now.
 *
 * P5.14 (08b review r4 #5; originals-spec #51, merged): when the evidence held verifies no
 * entry `did` signed (a reader with no evidence for it), no proof can be
 * checked before the log is retrieved. The location named by the earliest
 * chained entry `did` signed (the genesis entry for the author), which is
 * bound to the Original's SCID and so cannot be steered by a line appended
 * to someone else's Original, is tried first; P5.14's latest chained entry
 * only when that location gives no usable log. A log retrieved from the
 * earlier location verifies the entries, and the latest verified entry then
 * names the location retrieved next (`withIdentities`). The verifier checks
 * that a retrieved log came from the latest verified entry's location, so an
 * unverified line can choose a request but never the result.
 */
function identityLocations(chained: ChainedEntry[], did: string, verified: number): string[] {
  const signedBy = (i: number) => {
    const state = chained[i].state;
    // An editor entry is signed by its editor; an author entry by its author, or by each signer of a set Original (P5.19).
    const author = isJsonObject(state) ? state.author : undefined;
    const signer = isJsonObject(state) ? (isJsonObject(state.editor) ? state.editor : Array.isArray(author) ? author.find((r) => isJsonObject(r) && r.did === did) : author) : undefined;
    return isJsonObject(signer) && signer.did === did && typeof signer.verificationMethod === "string" ? signerLocation(signer as unknown as AuthorRef) : undefined;
  };
  for (let i = Math.min(verified, chained.length) - 1; i >= 0; i--) {
    const location = signedBy(i);
    if (location) return [location];
  }
  const out: string[] = [];
  for (let i = Math.min(verified, chained.length); i < chained.length; i++) {
    const location = signedBy(i);
    if (location) {
      out.push(location);
      break;
    }
  }
  for (let i = chained.length - 1; i >= Math.min(verified, chained.length); i--) {
    const location = signedBy(i);
    if (location) {
      if (!out.includes(location)) out.push(location);
      break;
    }
  }
  return out;
}

/**
 * Where a did:webvh log held for an identity says it now is: the `id` of its
 * last version, when that is a did:webvh. Only a request; the verifier uses
 * what is found there only if it verifies from the identity's genesis, and
 * establishes freshness only if that log's own latest version names the
 * location (P5.14, P7.8).
 */
function movedTo(evidence: AuthorDidEvidence | undefined): string[] {
  // Any verified log held, fetched or a copy from a package or host (P5.14; owner decision on #993's review).
  if (typeof evidence?.log !== "string") return [];
  const last = evidence.log.trimEnd().split("\n").pop();
  try {
    const state = last ? (JSON.parse(last) as { state?: { id?: unknown } }).state : undefined;
    return typeof state?.id === "string" && state.id.startsWith("did:webvh:") ? [state.id] : [];
  } catch {
    return [];
  }
}

/** The did:webvh log URL of `location`, or undefined when it is not a did:webvh. */
function logUrlOf(location: string): string | undefined {
  try {
    return didWebvhLogUrl(location);
  } catch (error) {
    if (error instanceof OriginalsError) return undefined;
    throw error;
  }
}

/** The did:vh a log's genesis names, before verification; only used to look up what to compare with. */
function originalOf(log: string): string | undefined {
  try {
    const first = JSON.parse(lines(log)[0] ?? "null") as { state?: { id?: unknown } } | null;
    return typeof first?.state?.id === "string" ? first.state.id : undefined;
  } catch {
    return undefined;
  }
}

function aliasesOf(log: string): string[] {
  const out = new Set<string>();
  for (const line of lines(log)) {
    try {
      const entry = JSON.parse(line) as { state?: { asset?: { aliases?: unknown } } };
      const aliases = entry.state?.asset?.aliases;
      if (Array.isArray(aliases)) for (const a of aliases) if (typeof a === "string") out.add(a);
    } catch {
      // Verification reports the malformed line.
    }
  }
  return [...out];
}

function checkAnswer(answer: unknown, did: string): HostAnswer {
  const a = answer as Partial<Record<"status" | "checkpoint" | "head" | "reason", unknown>> | null;
  const ok = typeof a === "object" && a !== null && (
    (a.status === "historical-authority" && (a.reason === "key-removed-since" || a.reason === "did-deactivated-since")
      && (a.head === undefined || (typeof a.head === "string" && a.head.length > 0)))
    || (typeof a.head === "string" && (a.status === "stale-parent"
      || ((a.status === "accepted" || a.status === "already-accepted") && typeof a.checkpoint === "string")))
  );
  if (!ok) sdkError("invalid-evidence", "HOST_ANSWER_INVALID", `the host's answer for ${did} does not describe a recognized save outcome`);
  return a as HostAnswer;
}

/**
 * A carried file's log as `did.jsonl` text: a carrier's, or a log found where
 * no carrier is defined, whose own result P7.12 reports separately; undefined
 * when there is none or it does not parse.
 */
function carriedLogText(file: Uint8Array, hint?: string): string | undefined {
  const found = locateCarrier(file, hint !== undefined ? { hint } : {});
  // Two root `originalLog` members: neither is read (P14.17).
  const log = found.status === "found" ? found.log : found.status === "none" ? found.stray?.log : undefined;
  if (log?.status !== "parsed") return undefined;
  return log.entries.map((e) => `${JSON.stringify(e)}\n`).join("");
}

function digestsOf(log: string): string[] {
  const digests = new Set<string>();
  for (const line of lines(log)) {
    try {
      const entry = JSON.parse(line) as { state?: { asset?: { resource?: { digest?: unknown } } } };
      const digest = entry.state?.asset?.resource?.digest;
      if (typeof digest === "string") digests.add(digest);
    } catch {
      // As above.
    }
  }
  return [...digests];
}

/**
 * An options object: absent is `{}`; anything else must be a plain object
 * whose keys, own or inherited, are all `allowed` (INPUT_INVALID).
 */
function optionsObject<T extends object>(value: T | undefined, allowed: string[], where: string): T {
  if (value === undefined) return {} as T;
  if (typeof value !== "object" || value === null || Array.isArray(value)) sdkError("invalid-evidence", "INPUT_INVALID", `${where} is an object`);
  // for...in also sees inherited enumerable keys, which a plain own-key check would let through.
  for (const key in value) {
    if (!allowed.includes(key)) sdkError("invalid-evidence", "INPUT_INVALID", `${where} has an unknown field ${key}`);
  }
  return value;
}

/** Whether a resource version is to be left out of a package, from `omitResources`. */
function omittedResources(omit: OmitResources | undefined): (v: ResourceVersion) => boolean {
  if (omit === undefined) return () => false;
  optionsObject(omit, ["throughVersion", "digests"], "omitResources");
  const through = omit.throughVersion === undefined ? 0 : omit.throughVersion;
  if (!Number.isSafeInteger(through) || through < 0) sdkError("invalid-evidence", "INPUT_INVALID", "omitResources.throughVersion is a version number, 0 or more");
  if (omit.digests !== undefined && (typeof omit.digests !== "object" || omit.digests === null || typeof omit.digests[Symbol.iterator] !== "function")) {
    sdkError("invalid-evidence", "INPUT_INVALID", "omitResources.digests is an iterable of digests");
  }
  const digests = new Set(omit.digests ?? []);
  for (const d of digests) if (typeof d !== "string") sdkError("invalid-evidence", "INPUT_INVALID", "omitResources.digests is an iterable of digest strings");
  return (v) => v.version <= through || digests.has(v.digest);
}

/**
 * Every resource version a log introduces, genesis first, as verification
 * numbers them (P4.4): one per entry whose transitions change the resource.
 * The caller has verified the log to its last entry.
 */
function logResourceVersions(log: string): Array<{ version: number; digest: string; size: number; versionId: string }> {
  const out: Array<{ version: number; digest: string; size: number; versionId: string }> = [];
  for (const line of lines(log)) {
    const entry = parseJson(line) as { versionId: string; state: { transitions: unknown[]; asset: { resource: { digest: string; size: number } } } };
    if (entry.state.transitions.length === 0) continue;
    const { digest, size } = entry.state.asset.resource;
    out.push({ version: out.length + 1, digest, size, versionId: entry.versionId });
  }
  return out;
}

/**
 * The body an entry's inscription carries at least (P9.17, P9.30): its
 * preview, the full version when the author chose it, or none. An entry with
 * no preview can always be inscribed with no body, so only that choice makes
 * the full version count.
 */
function plannedBody(entry: { state: unknown }, report: PreviewReport | undefined): number {
  const asset = (entry.state as EntryState).asset;
  if (asset.preview) return asset.preview.size;
  return report?.body === "full" ? asset.resource.size : 0;
}

export class OriginalsSDK {
  private readonly store: OriginalsStore;
  private readonly clock: () => number;
  /** Originals this instance first stored from a carried file, for a store that keeps no mark itself (P7.13). */
  private readonly carriedImports = new Set<string>();

  private constructor(private readonly options: OriginalsSDKOptions) {
    this.store = options.store ?? new MemoryStore();
    this.clock = options.clock ?? (() => Date.now());
  }

  static create(options: OriginalsSDKOptions): OriginalsSDK {
    return new OriginalsSDK(options);
  }

  // ---------------------------------------------------------------- reading

  /**
   * Signer identity evidence for a log, looked up by identity DID (P5.14): an
   * evidence package's own, the author source's, and the store's; then, with
   * `identityFetch`, the log at the identity's current location, if it
   * extends that. Of what is supplied, configured and kept, the one with the
   * newest verified version is used, compared by verified versionIds and never
   * by bytes, so older evidence never rolls a newer DID log back, in
   * verification or in what is published (P7.8, P7.9; originals-spec #47,
   * merged; #965 review C2). With `retained`, the newest
   * verified versionId known is retained for the DID, so evidence that falls
   * short of it is stale; evidence that diverges is an identity fork, reported
   * as incomplete identity evidence (AUTHOR_DID_FORK), never as the package's.
   */
  private async authorEvidence(log: string, supplied: AuthorDidEvidence[] = [], others: string[] = [], retained?: RetainedVersions, optIn?: boolean): Promise<AuthorDidEvidence[]> {
    const out: AuthorDidEvidence[] = [];
    const resolve = await this.mayResolve(log, optIn);
    // Other branches compared with this log are verified too, and their editors may differ (P6.6).
    const dids = [...new Set([log, ...others].flatMap(signerDidsOf))];
    for (const did of dids) {
      const given = supplied.find((a) => a.did === did);
      const candidates = [...(given ? [given] : []), ...(await this.configuredAndStored(did, resolve))];
      const found = newestEvidence(await Promise.all(candidates.map((c) => this.held(c))));
      if (!found) continue;
      out.push(found.chosen);
      if (retained) {
        const authors = (retained.authors ??= {});
        if (found.fork) authors[did] = found.fork;
        else if (found.newest) authors[did] = higherVersion(authors[did], found.newest);
      }
    }
    return out;
  }

  /**
   * P7.13 (PROVISIONAL, as carried logs are): whether reading the Original
   * `log` names may make resolver requests (a function `authors` source,
   * `identityFetch`). Not for one first stored by importing a carried file,
   * since the import was no opt-in to resolve, unless the caller opts in for
   * this read (`optIn` true). `optIn` false makes no request at all: the
   * read that ends an import of a carried file without the caller's opt-in.
   */
  private async mayResolve(log: string, optIn?: boolean): Promise<boolean> {
    if (optIn !== undefined) return optIn;
    const did = originalOf(log);
    if (did === undefined) return true;
    if (this.carriedImports.has(did)) return false;
    return !(await this.store.getCarriedImport?.(did));
  }

  /**
   * The author source's evidence for `did`, then this store's, as candidates
   * (P7.8). Without `resolve`, a function source, which may make a request,
   * is not asked (P7.13).
   */
  private async configuredAndStored(did: string, resolve = true): Promise<AuthorDidEvidence[]> {
    const source = this.options.authors;
    const found = Array.isArray(source) ? source.find((a) => a.did === did) : resolve ? await source(did) : undefined;
    const configured = found ? { ...found, source: found.source ?? ("supplied" as const) } : undefined;
    const kept = await this.store.getAuthorEvidence(did);
    // Kept by this store when it verified it (P7.8): when and where it was first obtained is kept with it.
    const stored = kept ? { ...kept, source: "retained" as const } : undefined;
    return [...(configured ? [configured] : []), ...(stored ? [stored] : [])];
  }

  /** `evidence` with the versionIds of its log that verify; none when its method is not verified here. */
  private async held(evidence: AuthorDidEvidence): Promise<HeldEvidence> {
    try {
      const h = await verifyAuthorHistory(evidence, { now: this.clock() });
      return { evidence, ids: h.versions.map((v) => v.versionId), complete: !h.failure };
    } catch (error) {
      if (error instanceof OriginalsError) return { evidence, ids: undefined, complete: false };
      throw error;
    }
  }

  /** `evidence` as obtained now, from `source` (P7.10). */
  private obtained(evidence: AuthorDidEvidence, source: "package" | "host" | "fetched"): AuthorDidEvidence {
    return { ...evidence, obtainedAt: new Date(this.clock()).toISOString(), source };
  }

  /** `identityFetch`, with a fetcher's TypeError (offline, DNS) treated as unavailable. */
  private identityFetcher(): HostedFetch | undefined {
    const fetch = this.options.identityFetch;
    if (!fetch) return undefined;
    return async (url, options) => {
      try {
        return await fetch(url, options);
      } catch (error) {
        if (error instanceof TypeError) throw new OriginalsError("unavailable-bytes", "FETCH_FAILED", `${url} could not be retrieved`);
        throw error;
      }
    };
  }

  /**
   * Verify with `base` identity evidence; then, with `identityFetch`, retrieve
   * each retrievable identity's log from its latest location (P5.14) and
   * verify again with what was retrieved. Requests count in `retrieval`, the
   * call's budget (`loadPublished`), whose exhaustion, deadline or abort ends
   * the call. Any other operation gets a budget of its own from
   * `retrievalLimits`; when that runs out, what was not retrieved stays
   * unretrieved and its freshness is not established (P7.8).
   */
  private async withIdentities(
    log: string,
    base: AuthorDidEvidence[],
    run: (authors: AuthorDidEvidence[]) => Promise<OriginalsReport>,
    retrieval?: Retrieval,
    optIn?: boolean,
  ): Promise<{ report: OriginalsReport; authors: AuthorDidEvidence[] }> {
    let report = await run(base);
    let authors = base;
    // P7.13: no identity retrieval for an Original imported from a carried file, without the caller's opt-in.
    const fetch = (await this.mayResolve(log, optIn)) ? this.identityFetcher() : undefined;
    if (!fetch) return { report, authors };
    const budget = retrieval ?? new Retrieval(fetch, this.options.retrievalLimits, this.options.archiveLimits, undefined, "identity retrieval");
    const tried = new Set<string>();
    try {
      // A retrieved author log can verify entries whose states grant editors, and a log first retrieved
      // where an unverified entry said (`identityLocations`) verifies entries whose latest may name
      // another location: further rounds retrieve from those.
      for (let round = 0; round < 3; round++) {
        const next = await this.identityRound(log, authors, report.history.entries, budget, fetch, tried);
        if (next === authors) break;
        authors = next;
        report = await run(authors);
      }
    } catch (error) {
      if (retrieval || !(error instanceof OriginalsError) || (error.code !== "RETRIEVAL_BUDGET_EXCEEDED" && error.code !== "RETRIEVAL_ABORTED")) throw error;
      // This operation's own budget ran out: what was retrieved is used, the rest is not established.
      if (authors !== base) report = await run(authors);
    } finally {
      if (!retrieval) budget.close();
    }
    return { report, authors };
  }

  /**
   * One round of identity retrieval: each retrievable did:webvh identity, at
   * each of its locations (`identityLocations`) not yet tried, up to two
   * requests each (its log and witness file), planned before any is made.
   * Returns `base` itself when nothing new was retrieved.
   */
  private async identityRound(
    log: string,
    base: AuthorDidEvidence[],
    verified: number,
    budget: Retrieval,
    fetch: HostedFetch,
    tried = new Set<string>(),
  ): Promise<AuthorDidEvidence[]> {
    const chained = chainedEntries(log);
    // Only an identity that signed a chained entry has a location to retrieve from; none is asked twice.
    // P5.14 (originals-spec #51, merged): and where a log held for it says the DID now is, when that is elsewhere.
    const plan = retrievableIdentities(chained, verified)
      .filter((did) => did.startsWith("did:webvh:"))
      .map((did) => ({ did, locations: [...new Set([...identityLocations(chained, did, verified), ...movedTo(base.find((a) => a.did === did))])].filter((l) => !tried.has(`${did} ${logUrlOf(l)}`)) }))
      .filter((p) => p.locations.length > 0);
    if (plan.length === 0) return base;
    budget.plan(2 * plan.reduce((n, p) => n + p.locations.length, 0), 0);
    let out = base;
    for (const { did, locations } of plan) {
      const known = out.find((a) => a.did === did);
      const retrieved = await this.retrieveIdentity(did, locations, known, budget, fetch, (l) => tried.add(`${did} ${logUrlOf(l)}`));
      if (retrieved) out = known ? out.map((a) => (a.did === did ? retrieved : a)) : [...out, retrieved];
    }
    return out;
  }

  /** The evidence a package carries for `log`: as `verify` used it, identity retrieval included. */
  private async packagedIdentities(log: string, report: OriginalsReport): Promise<AuthorDidEvidence[]> {
    const base = await this.authorEvidence(log);
    const fetch = (await this.mayResolve(log)) ? this.identityFetcher() : undefined;
    if (!fetch) return base;
    const budget = new Retrieval(fetch, this.options.retrievalLimits, this.options.archiveLimits, undefined, "identity retrieval");
    let out = base;
    try {
      out = await this.identityRound(log, base, Math.min(report.history.entries, lines(log).length), budget, fetch);
    } catch (error) {
      if (!(error instanceof OriginalsError) || (error.code !== "RETRIEVAL_BUDGET_EXCEEDED" && error.code !== "RETRIEVAL_ABORTED")) throw error;
    } finally {
      budget.close();
    }
    return out;
  }

  /**
   * P5.14: retrieve a did:webvh identity's log from the location of the DID in
   * the verification method id of the latest entry it signed, with no
   * redirects (P8.5). Used only when it verifies from the identity DID's
   * genesis and extends `known`. The locations come from `identityLocations`;
   * they only choose the URL, and the verifier checks that the URL is the
   * latest verified entry's location.
   */
  private async retrieveIdentity(
    did: string,
    locations: string[],
    known: AuthorDidEvidence | undefined,
    retrieval: Retrieval,
    fetch: HostedFetch,
    asked: (location: string) => void = () => undefined,
  ): Promise<AuthorDidEvidence | undefined> {
    for (const location of locations) {
      asked(location);
      const found = await this.retrieveIdentityAt(did, location, known, retrieval, fetch);
      if (found) return found;
    }
    return undefined;
  }

  /** `did`'s log retrieved from `location` (with its witness file), when it verifies from genesis and extends `known`. */
  private async retrieveIdentityAt(did: string, location: string, known: AuthorDidEvidence | undefined, retrieval: Retrieval, fetch: HostedFetch): Promise<AuthorDidEvidence | undefined> {
    let url: string;
    try {
      if (parseDidWebvh(location).scid !== parseDidWebvh(did).scid) return undefined;
      url = didWebvhLogUrl(location);
    } catch (error) {
      if (error instanceof OriginalsError) return undefined;
      throw error;
    }
    const get = async (target: string): Promise<string | undefined> => {
      try {
        const data = await retrieval.get(target, { required: false, archive: false, fetch });
        return data === undefined ? undefined : new TextDecoder("utf-8", { fatal: true }).decode(data);
      } catch (error) {
        // The budget's own end stops the round; anything else leaves the identity unretrieved.
        if (error instanceof OriginalsError && (error.code === "RETRIEVAL_BUDGET_EXCEEDED" || error.code === "RETRIEVAL_ABORTED")) throw error;
        if (error instanceof OriginalsError || error instanceof TypeError) return undefined; // unavailable: freshness stays not established
        throw error;
      }
    };
    const text = await get(url);
    if (text === undefined) return undefined;
    const witnessText = await get(url.replace(/did\.jsonl$/, "did-witness.json"));
    let witness: unknown;
    try {
      witness = witnessText === undefined ? undefined : parseJson(witnessText);
    } catch (error) {
      if (error instanceof OriginalsError) return undefined;
      throw error;
    }
    const candidate: AuthorDidEvidence = this.obtained({ did, log: text, ...(witness !== undefined ? { witness } : {}), retrievedFrom: url }, "fetched");
    const read = async (evidence: AuthorDidEvidence) => {
      const h = await verifyAuthorHistory(evidence, { now: this.clock() });
      return h.failure ? undefined : { ids: h.versions.map((v) => v.versionId), witnessed: h.versions[h.versions.length - 1]?.witnessed === true };
    };
    const retrieved = await read(candidate);
    if (!retrieved || retrieved.ids.length === 0) return undefined;
    if (known) {
      const have = await read(known);
      if (have && !have.ids.every((id, i) => retrieved.ids[i] === id)) return undefined; // shorter or diverging: not used
      // The same versions do not replace a log witnessed at its latest with one that is not: following
      // a move never makes freshness worse (P5.14, P7.8; #993 review). The copy is kept and the move is
      // reported not obtained.
      if (have && have.ids.length === retrieved.ids.length && have.witnessed && !retrieved.witnessed) return undefined;
    }
    return candidate;
  }

  /**
   * The resource bytes to verify a log with: `extra` (new bytes, always
   * hashed), then what the store holds. Bytes the store checked when it
   * stored them are passed as `checked`, by size, and not read (P4.3; owner
   * decision, 9 November 2026); the rest are read and hashed.
   */
  private async storedBytes(log: string, extra?: ReadonlyMap<string, Uint8Array>): Promise<{ bytes: Record<string, Uint8Array>; checked: Map<string, number> }> {
    const bytes: Record<string, Uint8Array> = {};
    const checked = new Map<string, number>();
    for (const digest of digestsOf(log)) {
      const given = extra?.get(digest);
      if (given) {
        bytes[digest] = given;
        continue;
      }
      const size = this.store.checkedResource ? await this.store.checkedResource(digest) : undefined;
      if (size !== undefined) {
        checked.set(digest, size);
        continue;
      }
      const held = await this.store.getResource(digest);
      if (held) bytes[digest] = held;
    }
    return { bytes, checked };
  }

  /** What this store retains about a log's Original and author DIDs: retained versionIds and known branches (P7.8). */
  private async comparisons(log: string): Promise<Pick<VerifyOriginalOptions, "retained" | "copies">> {
    // The genesis id is unverified here: a malformed one simply has nothing to compare with.
    const quietly = async <T>(read: () => Promise<T>, fallback: T): Promise<T> => {
      try {
        return await read();
      } catch (error) {
        if (error instanceof OriginalsError) return fallback;
        throw error;
      }
    };
    const did = originalOf(log);
    const retained: RetainedVersions = { authors: {} };
    const original = did ? await quietly(() => this.store.getRetained(did), undefined) : undefined;
    // D25: a refused committed entry, or one blocked by it, is never the newest known version.
    const withheld = did ? await this.withheldVersions(did) : new Set<string>();
    if (original && !withheld.has(original)) retained.original = original;
    const anchor = did && this.store.getRetainedAnchor ? await quietly(() => this.store.getRetainedAnchor!(did), undefined) : undefined;
    if (anchor) retained.anchor = anchor;
    for (const author of signerDidsOf(log)) {
      const version = await quietly(() => this.store.getRetained(author), undefined);
      if (version) retained.authors![author] = version;
    }
    const branches = did ? await quietly(() => this.store.getBranches(did), []) : [];
    // D25: a copy is compared only up to its first refused or blocked entry; those are not history.
    const cut = (copy: string) => {
      const all = lines(copy);
      const k = all.findIndex((line) => withheld.has((JSON.parse(line) as { versionId: string }).versionId));
      return k < 0 ? copy : serializeLines(all.slice(0, k));
    };
    const copies = branches.map((branch, i) => ({ source: `branch-${i + 1}`, log: cut(branch) })).filter((c) => c.log.length > 0);
    // A log that is not this store's committed one is also compared with the committed log, so
    // a shorter log that diverges from local history is a fork, not merely stale (P6.6, P7.8).
    const committed = did ? (await quietly(() => this.store.get(did), undefined))?.log : undefined;
    if (committed !== undefined && committed !== log) copies.unshift({ source: "local", log: committed });
    return { retained, copies };
  }

  /** Keep the highest versionIds a report verified. The report never lowers them. */
  private async retain(report: OriginalsReport): Promise<void> {
    if (report.original && report.retain.original) await this.store.putRetained(report.original, report.retain.original);
    for (const [did, versionId] of Object.entries(report.retain.authors)) await this.store.putRetained(did, versionId);
    if (report.original && report.retain.anchor && this.store.putRetainedAnchor) await this.store.putRetainedAnchor(report.original, report.retain.anchor);
  }

  /** Alias logs this store keeps for the aliases a log lists (stored with the DID evidence). */
  private async aliasEvidence(log: string, supplied: AliasEvidence[] = []): Promise<AliasEvidence[]> {
    const out: AliasEvidence[] = [];
    for (const did of aliasesOf(log).filter((a) => a.startsWith("did:webvh:"))) {
      const found = supplied.find((a) => a.did === did) ?? (await this.store.getAuthorEvidence(did));
      if (found?.log !== undefined) out.push({ did: found.did, log: found.log, ...(found.witness !== undefined ? { witness: found.witness } : {}) });
    }
    return out;
  }

  /**
   * The parent Originals this store holds for `log`, nearest first (P5.25):
   * each one's held log, and its own parent's in turn, within the limit on
   * nested parents (P14.13). A parent not held ends the chain; verification
   * then reports the parent evidence missing.
   */
  private async heldParents(log: string, supplied: ParentEvidence[] = []): Promise<ParentEvidence[]> {
    const out: ParentEvidence[] = [...supplied];
    for (let did = parentDidOf(log); did !== undefined && out.length <= ORIGINALS_LIMITS.parents;) {
      const known = out.find((p) => p.did === did);
      let held: string | undefined;
      try {
        held = known ? undefined : await this.settledLog(did);
      } catch (error) {
        if (!(error instanceof OriginalsError)) throw error;
      }
      if (!known && held === undefined) break;
      if (!known) out.push({ did, log: held! });
      const text = known ? (typeof known.log === "string" ? known.log : undefined) : held!;
      const next = text === undefined ? undefined : parentDidOf(text);
      if (next === undefined || next === did) break;
      did = next;
    }
    return out;
  }

  /**
   * P5.28: verify, then fetch from this store the objects a scope check
   * needed and lacked, and verify again, until none is newly found. A code
   * tree's subtrees come to light one level at a time.
   */
  private async withObjects(objects: Map<string, Uint8Array>, run: (find: (digest: string) => Uint8Array | undefined) => Promise<OriginalsReport>, supplied?: Readonly<Record<string, Uint8Array>>): Promise<OriginalsReport> {
    const find = (digest: string) => objects.get(digest) ?? (supplied && Object.prototype.hasOwnProperty.call(supplied, digest) ? supplied[digest] : undefined);
    let report = await run(find);
    for (let round = 0; round < 64; round++) {
      let found = false;
      for (const digest of report.scopeObjects.missing) {
        if (objects.has(digest)) continue;
        const held = await this.store.getResource(digest);
        const checked = held && (await checkedBytes(held, digest));
        if (checked) {
          objects.set(digest, checked);
          found = true;
        }
      }
      if (!found) break;
      report = await run(find);
    }
    return report;
  }

  private async verify(log: string, checkpoint?: string, extra?: ReadonlyMap<string, Uint8Array>, bitcoin?: SatEvidence[], optIn?: boolean): Promise<OriginalsReport> {
    const aliases = await this.aliasEvidence(log);
    const { bytes, checked } = await this.storedBytes(log, extra);
    const comparisons = await this.comparisons(log);
    const parents = await this.heldParents(log);
    const objects = new Map<string, Uint8Array>();
    const run = (authors: AuthorDidEvidence[]) => this.withObjects(objects, (find) =>
      verifyOriginal({
        log,
        ...(parents.length > 0 ? { parents } : {}),
        ...(bitcoin ? { bitcoin } : {}),
        aliases,
        authors,
        bytes: (digest: string) => (Object.prototype.hasOwnProperty.call(bytes, digest) ? bytes[digest] : undefined) ?? find(digest),
        ...(checked.size > 0 ? { checked: (digest: string) => checked.get(digest) } : {}),
        now: this.clock(),
        ...comparisons,
        ...(checkpoint ? { checkpoint } : {}),
      }));
    const others = [...(comparisons.copies ?? []), ...parents].flatMap((c) => (typeof c.log === "string" ? [c.log] : []));
    const base = await this.authorEvidence(log, [], others, comparisons.retained, optIn);
    return (await this.withIdentities(log, base, run, undefined, optIn)).report;
  }

  private view(did: string, report: OriginalsReport): OriginalView {
    if (!report.checkpoint || !report.state || !report.head) {
      const failure = report.history.failure;
      sdkError(failure?.category ?? "incomplete-evidence", "ORIGINAL_NOT_VERIFIED", `${did} has no verified checkpoint: ${failure?.message ?? report.reasons.join(", ")}`, { report });
    }
    return { did, checkpoint: report.checkpoint, head: report.head, state: report.state, resources: report.resources.versions, current: report.current, validAsOf: report.validAsOf, report };
  }

  private async stored(did: string): Promise<string> {
    await this.settleRefused(did);
    const stored = await this.store.get(did);
    if (!stored) sdkError("incomplete-evidence", "ORIGINAL_NOT_FOUND", `${did} is not in this store`);
    return stored.log;
  }

  /**
   * The committed log of a stored Original, exactly as stored and not
   * verified: the committed head is its last line. The Bitcoin writer
   * inscribes these exact lines (P9.17); read state through `get`.
   */
  async committedLog(did: string): Promise<string> {
    // Under the lock: never a log a refusal is part-way through rewinding (D25).
    return this.exclusive(did, async () => {
      const log = await this.stored(did);
      await this.noWithheldPins(log); // P5.24, D25: history pinning a refused parent version is blocked
      return log;
    });
  }

  /**
   * The body the author chose for the inscription of the committed entry
   * `versionId` when it was committed (P9.18, P9.30): `"full"` when it was
   * committed with `body: "full"`, so it names no preview and its inscription
   * carries the full version; undefined when no choice was made, and its
   * inscription carries the preview it names, or no body. The Bitcoin writer
   * inscribes this body by default and refuses another (BODY_CHOICE_CONFLICT).
   * Kept by the store when it implements `putBodyChoice`, otherwise by this
   * instance only.
   */
  async chosenBody(did: string, versionId: string): Promise<"full" | undefined> {
    if (this.bodyChoices.has(`${did} ${versionId}`)) return "full";
    return (await this.store.getBodyChoice?.(did, versionId)) === "full" ? "full" : undefined;
  }

  /** Body choices committed through this instance, `${did} ${versionId}` (see `chosenBody`). */
  private readonly bodyChoices = new Set<string>();

  /**
   * The stored bytes of a resource version, by digest, only when they match it
   * (P4.3); otherwise undefined. The Bitcoin writer inscribes them as the body
   * of the inscription whose last entry names that version (P9.17;
   * originals-spec #53).
   */
  async resourceBytes(digest: string): Promise<Uint8Array | undefined> {
    const data = await this.store.getResource(digest);
    // The checked copy: the bytes returned are the ones whose digest matched (P4.3).
    return data ? checkedBytes(data, digest) : undefined;
  }

  /**
   * The verified state of a stored Original, at its head or an exact
   * checkpoint (P3.2). For an anchored Original, pass what an adapter read
   * from the anchoring sat (`satEvidence`): Bitcoin then decides the log from
   * the anchor on, and without it the result is unverified (P9.12, P9.13).
   * For an Original first stored by importing a carried file, no resolver
   * request is made unless `resolveSigners` is true: the import was no
   * opt-in to resolve (P7.13).
   */
  async get(did: string, options: { checkpoint?: string; bitcoin?: SatEvidence[]; resolveSigners?: boolean } = {}): Promise<OriginalView> {
    return this.read(did, options, options.resolveSigners === true ? true : undefined);
  }

  /**
   * `get`, with `resolve` deciding resolver requests (P7.13): true, the caller opted in for this
   * read; false, none at all (an import of a carried file without the caller's opt-in); undefined,
   * as `mayResolve` decides for the Original.
   */
  private async read(did: string, options: { checkpoint?: string; bitcoin?: SatEvidence[] }, resolve?: boolean): Promise<OriginalView> {
    let log = await this.stored(did);
    let report = await this.verify(log, options.checkpoint, undefined, options.bitcoin, resolve);
    // D25: a refusal recorded while this was verified: settled, and read again. A pin into a refused
    // parent version is refused outright: that history is blocked (P5.24).
    for (let attempt = 0; ; attempt++) {
      const stale = await this.exclusive(did, async () => {
        await this.noWithheldPins(log);
        const withheld = await this.withheldVersions(did);
        return versionIds(log).some((id) => withheld.has(id));
      });
      if (!stale) break;
      if (attempt >= 2) sdkError("incomplete-evidence", "CHECKPOINT_NOT_FOUND", `${did} keeps changing under refusals; read it again (D25)`);
      log = await this.stored(did);
      report = await this.verify(log, options.checkpoint, undefined, options.bitcoin, resolve);
    }
    await this.retain(report);
    if (options.checkpoint && report.checkpoint !== options.checkpoint) {
      sdkError("incomplete-evidence", "CHECKPOINT_NOT_FOUND", `${options.checkpoint} is not a verified checkpoint of ${did}`, { report });
    }
    return this.view(did, report);
  }

  // ---------------------------------------------------------------- preparing

  private versionTime(previous?: string): string {
    const after = previous ? Date.parse(previous) + 1 : -Infinity;
    return new Date(Math.max(this.clock(), after)).toISOString();
  }

  async prepareCreate(input: CreateInput): Promise<Draft> {
    exactKeys(input, ["name", "metadata", "resource", "author", "authors", "signer", "signers", "editors", "parent"], "create input");
    const set = signerSetOf(input);
    const bytes = new Map<string, Uint8Array>();
    const r = input.resource;
    if (typeof r !== "object" || r === null) sdkError("invalid-evidence", "INPUT_INVALID", "an Original has exactly one resource: give `resource` (P4.1)");
    exactKeys(r, ["mediaType", "bytes"], "resource");
    if (!(r.bytes instanceof Uint8Array)) sdkError("invalid-evidence", "INPUT_INVALID", "resource.bytes must be a Uint8Array");
    // Hashed now, synchronously, as before (like `prepareEdit`): the input is read exactly as it
    // was, once per field and before anything is awaited, and the entry is built from it directly.
    // Read through its internal slots (`bytesView`): the bytes hashed, kept and sized are one view.
    const view = bytesView(r.bytes)!;
    const digest = resourceDigest(view);
    bytes.set(digest, copyBytes(view, r.bytes));
    // `resource.bytes` is read as often and in the order as before (instanceof, digest, copy, then
    // mediaType, then size): a getter on the resource sees what it saw. The size is the view's, so
    // hashed, sized and kept agree.
    const resource: ResourceDescriptor = { mediaType: r.mediaType, size: (void r.bytes, view.length), digest };
    const entry = prepareCreateOriginal({
      versionTime: this.versionTime(), name: input.name, ...(input.metadata !== undefined ? { metadata: input.metadata } : {}), resource,
      author: set ? set.author : input.author!, ...(set ? { authors: set.authors } : {}),
      ...(input.editors !== undefined ? { editors: input.editors } : {}),
      ...(input.parent !== undefined ? { parent: input.parent } : {}),
    });
    const summary = summarize(entry);
    return Promise.resolve({ kind: "draft", signed: false, original: entry.state.id as string, parent: null, entry, summary, display: describeEntry(summary), bytes, proofs: [] });
  }

  /**
   * Create an Original, or return an unsigned draft when no signer is given.
   * A set Original's genesis needs every member's signer (P5.19).
   */
  async create(input: CreateInput & SignersInput): Promise<{ kind: "draft"; draft: Draft } | { kind: "original"; original: OriginalView }> {
    const draft = await this.prepareCreate(input);
    const signers = signersOf(input);
    if (!signers) return { kind: "draft", draft };
    return { kind: "original", original: (await this.commit(draft, signers)).original };
  }

  private async parentOf(did: string, parent: string): Promise<{ log: string; head: LogEntry; view: OriginalView }> {
    const log = await this.stored(did);
    const view = this.view(did, await this.verify(log));
    if (view.report.history.status !== "valid" || view.report.identityEvidence.status !== "complete") {
      sdkError("incomplete-evidence", "PARENT_NOT_VERIFIED", `${did} does not fully verify; it cannot be extended`, { report: view.report });
    }
    if (view.report.deactivated) sdkError("deactivated", "ORIGINAL_DEACTIVATED", `${did} is deactivated`);
    if (view.checkpoint !== parent) throw staleHead(did, parent, view.checkpoint);
    const all = lines(log);
    return { log, head: parseJson(all[all.length - 1]) as unknown as LogEntry, view };
  }

  /**
   * P5.24: the pin an edit of a child Original names, and for an editor the
   * grant it inherits there. Given, the pin is used as is (the verifier
   * refuses one that goes backwards). Omitted, it advances to the newest
   * version of the parent this store holds, when that log holds the current
   * pin; otherwise it stays. An editor's inherited grant is the one the
   * parent's state at the pin holds for it, unless the parent is deactivated
   * there (P5.25).
   */
  private async pinFor(head: LogEntry, given: string | undefined, editor: EditorRef | undefined): Promise<{ pin?: string; inherited?: EditorGrant }> {
    const parent = (head.state as unknown as EntryState).asset.parent;
    if (given !== undefined && typeof given !== "string") sdkError("invalid-evidence", "INPUT_INVALID", "pin is a versionId of the parent Original's log (P5.24)");
    if (!parent) {
      if (given !== undefined) sdkError("invalid-evidence", "STATE_PARENT", "only an Original that names a parent pins a version of it (P5.24)");
      return {};
    }
    let held: string | undefined;
    try {
      held = await this.settledLog(parent.did);
    } catch (error) {
      if (!(error instanceof OriginalsError)) throw error;
    }
    const ids = held ? versionIds(held) : [];
    const pin = given ?? (ids.includes(parent.versionId) ? ids[ids.length - 1] : parent.versionId);
    // Refused before anyone signs, as the verifier would (P5.24).
    if (ids.includes(pin) && ids.includes(parent.versionId) && ids.indexOf(pin) < ids.indexOf(parent.versionId)) {
      sdkError("invalid-evidence", "PARENT_PIN_BACKWARDS", `the pin ${pin} is older than the current pin ${parent.versionId} (P5.24)`);
    }
    if (!editor || !held) return pin !== parent.versionId ? { pin } : {};
    const at = ids.indexOf(pin);
    const state = at >= 0 ? (parseJson(lines(held)[at]) as unknown as LogEntry).state as unknown as EntryState : undefined;
    const grant = state && state.asset.status !== "deactivated" ? state.asset.editors?.find((g) => g.did === editor.did) : undefined;
    return { ...(pin !== parent.versionId ? { pin } : {}), ...(grant ? { inherited: grant } : {}) };
  }

  async prepareEdit(did: string, input: EditInput): Promise<Draft> {
    exactKeys(input, ["parent", "name", "metadata", "resource", "author", "authors", "editor", "editors", "signer", "signers", "body", "preview", "pin", "uncheckedScope"], "edit input");
    if (input.uncheckedScope !== undefined && input.uncheckedScope !== "refuse" && input.uncheckedScope !== "allow") {
      sdkError("invalid-evidence", "INPUT_INVALID", "uncheckedScope is \"refuse\" or \"allow\" (P5.28)");
    }
    const draft = await this.prepareUpdate(did, input);
    const withChoice: Draft = input.uncheckedScope !== undefined ? { ...draft, uncheckedScope: input.uncheckedScope } : draft;
    // Refused now, before any signer is involved (P5.28); sign and cosign check again.
    if (input.editor !== undefined) await this.checkScopeBeforeSigning(withChoice, await this.signingContext(withChoice));
    return withChoice;
  }

  private async prepareUpdate(did: string, input: EditInput, aliases?: string[]): Promise<Draft> {
    const { head, view } = await this.parentOf(did, input.parent);
    const bytes = new Map<string, Uint8Array>();
    let resource: ResourceDescriptor | undefined;
    if (input.resource !== undefined) {
      const r = input.resource;
      if (typeof r !== "object" || r === null) sdkError("invalid-evidence", "INPUT_INVALID", "resource is the resource's next version: {bytes, mediaType?, expectedDigest?} (P4.1)");
      exactKeys(r, ["bytes", "mediaType", "expectedDigest"], "resource");
      if (!(r.bytes instanceof Uint8Array)) sdkError("invalid-evidence", "INPUT_INVALID", "resource.bytes must be a Uint8Array");
      const current = view.state.resource;
      // P4.5: an edit made from other bytes than the current version's is a conflict, never a rebase.
      if (r.expectedDigest !== undefined && current.digest !== r.expectedDigest) {
        sdkError("stale-parent", "STALE_DIGEST", `the resource is at ${current.digest}, not ${r.expectedDigest}`);
      }
      // Hashed now, synchronously, as before: the entry keeps the caller's objects (metadata, author,
      // editors), so it is built before anything is awaited. One version's digest costs little.
      // Read through its internal slots (`bytesView`): the bytes hashed, kept and sized are one view.
      const read = bytesView(r.bytes)!;
      const digest = resourceDigest(read);
      bytes.set(digest, copyBytes(read, r.bytes));
      // Read as often and in the order as before (instanceof, digest, copy, mediaType, size); the size is the view's.
      resource = { mediaType: r.mediaType ?? current.mediaType, size: (void r.bytes, read.length), digest };
    }
    const { pin, inherited } = await this.pinFor(head, input.pin, input.editor);
    const built = prepareUpdateOriginal(head, {
      versionTime: this.versionTime(head.versionTime),
      ...(pin !== undefined ? { pin } : {}),
      ...(inherited !== undefined ? { inherited } : {}),
      ...(input.name !== undefined ? { name: input.name } : {}),
      ...(input.metadata !== undefined ? { metadata: input.metadata } : {}),
      ...(resource !== undefined ? { resource } : {}),
      ...(input.author !== undefined ? { author: input.author } : {}),
      ...(input.editor !== undefined ? { editor: input.editor } : {}),
      ...(input.editors !== undefined ? { editors: input.editors } : {}),
      ...(input.authors !== undefined ? { authors: input.authors } : {}),
      ...(aliases ? { aliases } : {}),
    });
    // Read once, now, before anything is awaited: the entry holds the caller's objects (C12-02).
    const entry = parseJson(JSON.stringify(built)) as unknown as UnsignedEntry;
    const parentState = head.state as unknown as EntryState;
    const choice: PreviewChoice = { ...(input.body !== undefined ? { body: input.body } : {}), ...(input.preview !== undefined ? { preview: input.preview } : {}) };
    const chosen = await this.previewEntry(head, entry, bytes, choice, input.editor !== undefined, inherited);
    const summary = summarize(chosen.entry, parentState);
    return { kind: "draft", signed: false, original: did, parent: input.parent, entry: chosen.entry, summary, display: describeEntry(summary), bytes, ...(chosen.report ? { preview: chosen.report } : {}), proofs: [] };
  }

  /**
   * P9.30: the preview an entry prepared for Bitcoin names. `entry` was built
   * with the builder's default (the parent's preview for the same version,
   * none for a new one) and copied before anything was awaited; it is rebuilt
   * from that copy with the preview chosen. An entry not prepared for Bitcoin
   * names none, and a choice for it is refused.
   */
  private async previewEntry(head: LogEntry, entry: UnsignedEntry, bytes: Map<string, Uint8Array>, choice: PreviewChoice, editor: boolean, inherited?: EditorGrant): Promise<{ entry: UnsignedEntry; report?: PreviewReport }> {
    const parent = (head.state as unknown as EntryState).asset;
    const next = (entry.state as unknown as EntryState).asset;
    if (!next.aliases.some((a) => a.startsWith("did:btco:"))) {
      if (choice.body !== undefined || choice.preview !== undefined) {
        sdkError("invalid-evidence", "PREVIEW_NOT_FOR_BITCOIN", "previews are made only for entries prepared for Bitcoin, from the anchoring entry on: anchor the Original first (P9.30)");
      }
      return { entry };
    }
    const snapshot = entry;
    const plan = await this.planPreview(parent, next, bytes, choice, editor);
    if (plan.preview === undefined) return { entry, report: plan.report };
    if (plan.bytes) bytes.set(plan.preview!.digest, plan.bytes);
    const s = snapshot.state as unknown as EntryState;
    const rebuilt = s.operation === "deactivate"
      ? prepareDeactivateOriginal(head, { versionTime: snapshot.versionTime, author: s.author, preview: null })
      : prepareUpdateOriginal(head, {
          versionTime: snapshot.versionTime, name: s.asset.name, metadata: s.asset.metadata ?? null, resource: s.asset.resource,
          ...(s.editor ? { editor: s.editor, ...(inherited ? { inherited } : {}) } : { author: s.author, aliases: s.asset.aliases, editors: s.asset.editors ?? null, ...(s.asset.authors ? { authors: s.asset.authors } : {}) }),
          ...(s.asset.parent ? { pin: s.asset.parent.versionId } : {}),
          preview: plan.preview,
        });
    return { entry: rebuilt, report: plan.report };
  }

  /**
   * Decide the preview of an entry prepared for Bitcoin (P9.30). `preview`
   * undefined keeps the builder's default; null names none; a descriptor names
   * that one, its bytes in `bytes`.
   */
  private async planPreview(parent: AssetState, next: AssetState, newBytes: ReadonlyMap<string, Uint8Array>, choice: PreviewChoice, editor: boolean): Promise<{ preview?: PreviewDescriptor | null; bytes?: Uint8Array; report: PreviewReport }> {
    const body = choice.body ?? "preview";
    if (body !== "preview" && body !== "full") sdkError("invalid-evidence", "INPUT_INVALID", "body is \"preview\" or \"full\" (P9.30)");
    const supplied = choice.preview;
    if (supplied !== undefined) {
      if (typeof supplied !== "object" || supplied === null || !(supplied.bytes instanceof Uint8Array) || typeof supplied.mediaType !== "string") {
        sdkError("invalid-evidence", "INPUT_INVALID", "preview is {bytes: Uint8Array, mediaType} (P9.30)");
      }
      exactKeys(supplied, ["bytes", "mediaType"], "preview");
    }
    const anchoring = !parent.aliases.some((a) => a.startsWith("did:btco:"));
    const newVersion = parent.resource.digest !== next.resource.digest;
    const what = next.resource.mediaType;
    if (!newVersion && !anchoring) {
      // The same version: its parent's preview, or none; never a new one (P9.30).
      if (supplied) sdkError("invalid-evidence", "PREVIEW_NEEDS_NEW_VERSION", "a new preview goes only with a new version of the resource, or with the anchoring entry (P9.30)");
      if (body === "full") {
        if (parent.preview && editor) sdkError("outside-grant", "EDITOR_OUTSIDE_GRANT", "an editor entry that does not change the resource carries its parent's preview unchanged (P5.16, P9.30)");
        return {
          ...(parent.preview ? { preview: null } : {}),
          report: { status: "none", body: "full", reason: "full-version-chosen", message: `No preview is named${parent.preview ? ", removing the parent's until the version next changes" : ""}: its inscription carries the full version, the choice kept with the entry (P9.30).` },
        };
      }
      return parent.preview
        ? { report: { status: "kept", body: "preview", descriptor: parent.preview, message: `The entry keeps its parent's preview (${parent.preview.mediaType}, ${parent.preview.size} bytes); the inscription carries it again (P9.30).` } }
        : { report: { status: "none", body: "none", reason: "parent-named-none", message: "Its parent names no preview, so neither does this entry: the inscription has no body unless the full version is chosen when inscribing (P9.30)." } };
    }
    if (body === "full") {
      if (supplied) sdkError("invalid-evidence", "INPUT_INVALID", "a preview and body \"full\" exclude each other: with the full version the entry names no preview (P9.30)");
      return { preview: null, report: { status: "none", body: "full", reason: "full-version-chosen", message: "No preview is named: its inscription carries the full version, the choice kept with the entry (P9.30)." } };
    }
    const none = (reason: NonNullable<PreviewReport["reason"]>, message: string) => ({ preview: null, report: { status: "none" as const, body: "none" as const, reason, message } });
    const avoid = newVersion && parent.preview ? [parent.preview.digest] : [];
    if (isImageMediaType(what)) {
      if (supplied) sdkError("invalid-evidence", "PREVIEW_OF_IMAGE_SUPPLIED", `the writer generates the preview of an ${what} version as WebP; the author does not supply it (P9.30)`);
      const version = newBytes.get(next.resource.digest) ?? (await this.resourceBytes(next.resource.digest));
      if (!version) return none("version-bytes-missing", `This SDK does not hold the bytes of the ${what} version, so it cannot make its preview: no preview is named, and the inscription has no body unless the full version is chosen (P9.30).`);
      const { generateImagePreview } = await import("./preview.js");
      const made = await generateImagePreview(version, what, { avoid });
      if (made.status === "failed") return none(made.failure.reason, `No preview could be made for this ${what} version: ${made.failure.message}. The inscription has no body unless the full version is chosen.`);
      const p = made.preview;
      return {
        preview: p.descriptor, bytes: p.bytes,
        report: {
          status: "generated", body: "preview", descriptor: p.descriptor, generated: { width: p.width, height: p.height, quality: p.quality, source: p.source },
          message: `A ${p.width}×${p.height} WebP preview (${p.bytes.length} bytes) of the ${what} version is named; the inscription carries it, not the full version (P9.30).`,
        },
      };
    }
    if (supplied) {
      const bytes = copyBytes(bytesView(supplied.bytes)!, supplied.bytes);
      if (bytes.length < 1) sdkError("invalid-evidence", "PREVIEW_EMPTY", "a preview is at least 1 byte (P9.30)");
      if (bytes.length > ORIGINALS_LIMITS.previewBytes) sdkError("limit-exceeded", "PREVIEW_TOO_LARGE", `a preview is at most ${ORIGINALS_LIMITS.previewBytes} bytes; this one is ${bytes.length} (P9.30, P14.13)`);
      const descriptor: PreviewDescriptor = { mediaType: supplied.mediaType, size: bytes.length, digest: resourceDigest(bytes) };
      if (avoid.includes(descriptor.digest) && parent.preview?.mediaType === descriptor.mediaType) {
        sdkError("invalid-evidence", "PREVIEW_REUSED", "an entry with a new version names a preview made for it, never its parent's unchanged (P9.30)");
      }
      return { preview: descriptor, bytes, report: { status: "supplied", body: "preview", descriptor, message: `The author's ${descriptor.mediaType} preview (${bytes.length} bytes) is named; the inscription carries it, not the full version (P9.30).` } };
    }
    return none("not-an-image", `No preview was supplied for this ${what} version, which is not an image: the inscription has no body unless the full version is chosen (P9.30).`);
  }

  /** Edit and commit. A set Original's author entry takes one signer per signer reference (P5.19). */
  async edit(did: string, input: EditInput & SignersInput): Promise<CommitResult> {
    return this.commit(await this.prepareEdit(did, input), signersOf(input) as OriginalsSigner);
  }

  /**
   * Only the author, or a threshold of a set Original's members, deactivates
   * (P5.16, P6.5). For an anchored Original the deactivation keeps
   * its parent's preview, or with `body: "full"` names none (P9.30).
   */
  async prepareDeactivate(did: string, input: { parent: string; author: AuthorRef | AuthorRef[]; body?: PreviewChoice["body"] }): Promise<Draft> {
    exactKeys(input, ["parent", "author", "signer", "signers", "body"], "deactivate input");
    const { head } = await this.parentOf(did, input.parent);
    const bytes = new Map<string, Uint8Array>();
    // Read once, now, before anything is awaited (C12-02).
    const built = parseJson(JSON.stringify(prepareDeactivateOriginal(head, { versionTime: this.versionTime(head.versionTime), author: input.author }))) as unknown as UnsignedEntry;
    const { entry, report } = await this.previewEntry(head, built, bytes, input.body !== undefined ? { body: input.body } : {}, false);
    const summary = summarize(entry, head.state as unknown as EntryState);
    return { kind: "draft", signed: false, original: did, parent: input.parent, entry, summary, display: describeEntry(summary), bytes, ...(report ? { preview: report } : {}), proofs: [] };
  }

  async deactivate(did: string, input: { parent: string; author: AuthorRef | AuthorRef[]; body?: PreviewChoice["body"] } & SignersInput): Promise<CommitResult> {
    return this.commit(await this.prepareDeactivate(did, input), signersOf(input) as OriginalsSigner);
  }

  /**
   * Publish to the web (P3.6): one entry that lists `alias`. The alias log
   * must already point back to this Original, and it is kept with the store's
   * DID evidence so later reads confirm it.
   */
  async publish(did: string, input: { parent: string; author: AuthorRef | AuthorRef[]; alias: AliasEvidence } & SignersInput): Promise<CommitResult> {
    exactKeys(input, ["parent", "author", "signer", "signers", "alias"], "publish input");
    const check = await checkAlias(did, input.alias, input.alias.did, this.clock());
    if (check.status !== "confirmed") {
      sdkError("invalid-evidence", "ALIAS_NOT_CONFIRMED", `${input.alias.did} does not point to ${did}: ${check.reason ?? check.message ?? check.status}`);
    }
    const draft = await this.prepareUpdate(did, { parent: input.parent, author: input.author }, [input.alias.did]);
    assertHostable(await this.stored(did), this.options.hostedResourceLimit);
    await this.store.putAuthorEvidence(input.alias);
    return this.commit(draft, signersOf(input) as OriginalsSigner);
  }

  /**
   * The anchoring entry (P9.10; plan 012 §3.1): an ordinary update that adds
   * the sat's did:btco alias. It counts only once inscribed on that sat; until
   * then reads report the Original as unverified on Bitcoin. Inscribing it is
   * the Bitcoin writer's job (plan 011, PR 10). The anchoring inscription
   * carries the whole log through this entry as its metadata and the current
   * resource version as its body, so an Original whose log and current
   * version together would exceed 350,000 bytes is refused before anything
   * is committed (ANCHORING_LOG_TOO_LARGE, P9.17; originals-spec #53).
   */
  async anchor(did: string, input: { parent: string; author: AuthorRef | AuthorRef[]; sat: string } & PreviewChoice & SignersInput): Promise<CommitResult> {
    exactKeys(input, ["parent", "author", "signer", "signers", "sat", "body", "preview"], "anchor input");
    parseBtcoAlias(input.sat);
    const aliases = (await this.get(did)).state.aliases;
    if (aliases.some((a) => a.startsWith("did:btco:"))) sdkError("invalid-evidence", "ALREADY_ANCHORED", `${did} is already anchored (P9.10)`);
    const draft = await this.prepareUpdate(did, {
      parent: input.parent, author: input.author, ...(input.body !== undefined ? { body: input.body } : {}), ...(input.preview !== undefined ? { preview: input.preview } : {}),
    }, [...aliases, input.sat]);
    // The anchoring inscription carries the whole log through the anchoring entry as metadata and
    // the body the entry sets: its preview, or the full version when chosen, or none. Together they
    // must fit: refuse before committing (P9.17).
    const candidate = await this.sign(draft, signersOf(input) as OriginalsSigner);
    const carried = [...lines(await this.stored(did)), candidate.line];
    const size = inscriptionMetadata(carried).length + plannedBody(candidate.entry, draft.preview);
    if (size > ORIGINALS_INSCRIPTION_MAX_BYTES) {
      sdkError("limit-exceeded", "ANCHORING_LOG_TOO_LARGE", `the log of ${did} through the anchoring entry and the body it inscribes would be ${size} bytes; an inscription holds at most ${ORIGINALS_INSCRIPTION_MAX_BYTES} (P9.17)`, { size, limit: ORIGINALS_INSCRIPTION_MAX_BYTES });
    }
    return this.commitCandidate(candidate);
  }

  // ---------------------------------------------------------------- committing

  private readonly signedReports = new WeakMap<SignedCandidate, { log: string; report: OriginalsReport }>();

  /**
   * P6.8, D25: an entry already in local history that a shared host refused for historical authority
   * stays local history: its refusal record holds its exact signed line and those of the entries
   * committed after it, and the main line returns to the entry before it. So nothing presents it, or anything after
   * it, as accepted, bundles, publishes or inscribes it, or builds on it, and reconciliation starts from
   * the host's head. Idempotent and safe without a lock: a crash part-way, an import or another SDK on
   * the same store converges here on the next read.
   */
  private async settleRefused(did: string): Promise<void> {
    for (let attempt = 0; attempt < 3; attempt++) {
      const log = (await this.store.get(did))?.log;
      if (!log) return;
      const records = (await this.store.getRefused(did)).filter((r) => r.historicalAuthorityReason !== undefined);
      if (records.length === 0) return;
      const all = lines(log);
      const idOf = (line: string) => (JSON.parse(line) as { versionId: string }).versionId;
      const k = all.findIndex((line) => records.some((r) => refusedVersionId(r) === idOf(line)));
      if (k <= 0) return; // a refused genesis cannot be a shared-host save
      // The refusal record keeps the descendants' exact lines, written atomically before the main line
      // moves, so a crash or power loss never loses them; it is not a fork branch (P6.6 is unchanged).
      const record = records.find((r) => refusedVersionId(r) === idOf(all[k]))!;
      const descendants = [...new Set([...(record.descendants ?? []), ...all.slice(k + 1)])];
      // The main-line copy of the refused version is kept too when its signed bytes differ (D25).
      const copies = [...new Set([...(record.copies ?? []), ...(all[k] !== record.entry ? [all[k]] : [])])];
      if (descendants.length !== (record.descendants ?? []).length || copies.length !== (record.copies ?? []).length) {
        await this.store.putRefused(did, { ...record, descendants, ...(copies.length > 0 ? { copies } : {}) });
      }
      try {
        await this.store.commit(did, { expectedHead: headOf(log), log: serializeLines(all.slice(0, k)) });
        return;
      } catch (e) {
        if (!(e instanceof OriginalsError && e.code === "STALE_PARENT")) throw e;
      }
    }
  }

  /** P6.8: these exact signed bytes were refused by a host, whatever became of their version. */
  private async notRefusedCopy(did: string, candidate: SignedCandidate): Promise<void> {
    const record = (await this.store.getRefused(did)).find((r) => refusedVersionId(r) === candidate.versionId);
    const mine = canonicalLine(candidate.line);
    if (record && [record.entry, ...(record.copies ?? [])].some((line) => canonicalLine(line) === mine)) {
      sdkError(record.historicalAuthorityReason === undefined ? "stale-parent" : "unauthorized-key", "CANDIDATE_REFUSED",
        `this signed copy of ${candidate.versionId} was refused by a shared host and is never sent again (P6.8)`);
    }
  }

  /** D25: the versionIds of refused committed entries and of the entries they block. */
  private async withheldVersions(did: string): Promise<Set<string>> {
    const out = new Set<string>();
    for (const r of await this.store.getRefused(did)) {
      if (r.historicalAuthorityReason === undefined) continue;
      for (const line of [r.entry, ...(r.descendants ?? [])]) out.add((JSON.parse(line) as { versionId: string }).versionId);
    }
    if (out.size === 0) return out;
    // Derived from the held log as well, never only from what a record managed to store: every entry
    // after a refused one on the main line is blocked by it, even before settling has recorded it.
    const held = (await this.store.get(did))?.log;
    if (held) {
      const ids = versionIds(held);
      const k = ids.findIndex((id) => out.has(id));
      if (k >= 0) for (const id of ids.slice(k + 1)) out.add(id);
    }
    return out;
  }

  /** P5.24, D25: no entry of `log` pins a parent version that a refusal withholds. */
  private async noWithheldPins(log: string): Promise<void> {
    for (const line of lines(log)) {
      const parent = (JSON.parse(line) as { state?: { asset?: { parent?: { did?: unknown; versionId?: unknown } } } }).state?.asset?.parent;
      if (typeof parent?.did === "string" && typeof parent.versionId === "string") await this.noWithheldAncestry(parent.did, parent.versionId);
    }
  }

  /**
   * P5.24, D25: a pinned parent version, and every version its own entries pin in turn through the
   * parent logs this store holds, is not one a refusal withholds.
   */
  private async noWithheldAncestry(did: string, versionId: string, seen = new Set<string>()): Promise<void> {
    const key = `${did} ${versionId}`;
    if (seen.has(key)) return;
    seen.add(key);
    if ((await this.withheldVersions(did)).has(versionId)) {
      sdkError("unauthorized-key", "PARENT_VERSION_REFUSED", `an entry pins ${versionId} of ${did}, which a shared host refused or blocked (P6.8, D25)`);
    }
    // Settled first: a refusal whose rewind did not finish is completed, so its descendants are withheld.
    await this.settleRefused(did);
    if ((await this.withheldVersions(did)).has(versionId)) {
      sdkError("unauthorized-key", "PARENT_VERSION_REFUSED", `an entry pins ${versionId} of ${did}, which a shared host refused or blocked (P6.8, D25)`);
    }
    const held = (await this.store.get(did))?.log;
    if (!held) return;
    const all = lines(held);
    const at = all.findIndex((line) => (JSON.parse(line) as { versionId?: unknown }).versionId === versionId);
    for (const line of all.slice(0, at + 1)) {
      const parent = (JSON.parse(line) as { state?: { asset?: { parent?: { did?: unknown; versionId?: unknown } } } }).state?.asset?.parent;
      if (typeof parent?.did === "string" && typeof parent.versionId === "string") await this.noWithheldAncestry(parent.did, parent.versionId, seen);
    }
  }


  /** D25: under the lock, no exported entry is refused or blocked, and none pins such a version. */
  private notWithheldExport(did: string, entries: LogEntry[]): Promise<void> {
    return this.exclusive(did, async () => {
      const withheld = await this.withheldVersions(did);
      if (entries.some((e) => withheld.has(e.versionId))) {
        sdkError("incomplete-evidence", "CHECKPOINT_NOT_FOUND", `a shared host refused an entry of ${did} in this checkpoint (P6.8, D25)`);
      }
      await this.noWithheldPins(serializeLog(entries));
    });
  }

  /** D25: no bundled parent log holds a refused entry or pins a refused version. */
  private async noWithheldParents(parents: ReadonlyArray<{ did: string; log: string }>): Promise<void> {
    for (const p of parents) {
      const withheld = await this.withheldVersions(p.did);
      if (versionIds(p.log).some((id) => withheld.has(id))) {
        sdkError("incomplete-evidence", "PARENT_VERSION_REFUSED", `the parent log of ${p.did} holds an entry a shared host refused (P6.8, D25)`);
      }
      await this.noWithheldPins(p.log);
    }
  }

  /** A held log after settling any refusal in it (D25), or undefined when this store holds none. */
  private async settledLog(did: string): Promise<string | undefined> {
    await this.settleRefused(did);
    return (await this.store.get(did))?.log;
  }

  /**
   * One local decision at a time in this SDK, across all Originals: a refusal and a local commit,
   * import, send or export can never interleave, even when they concern related Originals (a parent
   * and its child), so a version is never both refused and used (P6.8, D25). Host calls and `authors`
   * resolvers always run outside it, and no locked section takes it again, so it cannot deadlock.
   * `did` names the Original concerned; the lock itself is shared.
   */
  private readonly decisions = new Map<string, Promise<unknown>>();
  private exclusive<T>(_did: string, fn: () => Promise<T>): Promise<T> {
    const did = "*";
    const run = (this.decisions.get(did) ?? Promise.resolve()).then(fn);
    const settled = run.then(() => undefined, () => undefined);
    this.decisions.set(did, settled);
    void settled.then(() => { if (this.decisions.get(did) === settled) this.decisions.delete(did); });
    return run;
  }

  private requireSigner(signer: OriginalsSigner, original: string): void {
    // Holding evidence is not authority (P8.4): with no usable signer there is nothing to sign with.
    if (typeof signer !== "object" || signer === null || typeof signer.sign !== "function") {
      sdkError("unauthorized-key", "SIGNER_REQUIRED", `committing to ${original} needs a signer for an author or editor key`);
    }
  }

  /** A refused candidate is never signed, committed or submitted again (P6.8). */
  private async notRefused(did: string, versionId: string): Promise<void> {
    const refused = (await this.store.getRefused(did)).find((r) => refusedVersionId(r) === versionId);
    // A stale-parent record of a version that is accepted history (another signed copy was accepted)
    // only keeps that copy's bytes: it does not refuse the accepted version (P6.8).
    const accepted = refused?.historicalAuthorityReason === undefined && refused !== undefined
      && versionIds((await this.store.get(did))?.log ?? "").includes(versionId);
    if (refused && !accepted) {
      sdkError(refused.historicalAuthorityReason === undefined ? "stale-parent" : "unauthorized-key",
        "CANDIDATE_REFUSED", `${versionId} was refused by a shared host; reconcile it into a new candidate against the current head (P6.8)`);
    }
    // D25: an entry blocked by a refusal of an entry before it is never sent, committed or reported accepted.
    if ((await this.withheldVersions(did)).has(versionId)) {
      sdkError("unauthorized-key", "CANDIDATE_REFUSED", `${versionId} descends from an entry a shared host refused; reconcile from the host's head (P6.8, D25)`);
    }
  }


  /** The stored log a draft extends, its parent entry for the signer (P5.11), and whether that is after anchoring. */
  private async signingContext(draft: Draft): Promise<SigningContext> {
    // D25: never sign on a refused entry, even one a crash left on the main line.
    const stored = (await this.settledLog(draft.original)) ?? "";
    const head = headOf(stored);
    if (head !== draft.parent) throw staleHead(draft.original, draft.parent, head);
    // The parent entry, so the signer can tell what this entry changes (P5.11).
    const storedLines = lines(stored);
    const parentEntry = storedLines.length > 0 ? (parseJson(storedLines[storedLines.length - 1]) as unknown as UnsignedEntry) : undefined;
    const predecessor = storedLines.length > 1 ? (parseJson(storedLines[storedLines.length - 2]) as { versionId: string }).versionId : undefined;
    const afterAnchor = ((parentEntry?.state as unknown as EntryState | undefined)?.asset?.aliases ?? []).some((a) => a.startsWith("did:btco:"));
    return { stored, parentEntry, predecessor, afterAnchor };
  }

  /**
   * The size checks before anyone is asked to sign (P14.13, P9.17), with the shortest proof a
   * 64-byte signature encodes to (P5.12) for every signer the entry names: an entry refused anyway
   * is never signed. `known` gives the proofs and proof options already settled.
   */
  private checkSizeBeforeSigning(draft: Draft, context: SigningContext, known: Array<{ type: "DataIntegrityProof"; cryptosuite: string; verificationMethod: string; proofPurpose: string; proofValue?: string }>): void {
    const shortest: LogEntry = { ...draft.entry, proof: known.map((p): DataIntegrityProof => ({ ...p, proofValue: p.proofValue ?? multibaseEncode(new Uint8Array(64)) })) };
    const size = utf8Length(canonicalize(shortest as unknown as JsonObject));
    if (size > ORIGINALS_LIMITS.entryBytes) {
      sdkError("limit-exceeded", "ENTRY_TOO_LARGE", `entry ${draft.entry.versionId} would be at least ${size} bytes as its JCS form; an entry holds at most ${ORIGINALS_LIMITS.entryBytes} (P14.13)`, { size, limit: ORIGINALS_LIMITS.entryBytes });
    }
    if (context.afterAnchor) checkInscribable(shortest, draft.preview);
  }

  /**
   * P5.28, before anyone is asked to sign: an editor entry that changes the
   * resource's digest, relying on a scoped grant, must stay within the scope.
   * The grant is chosen as the verifier chooses it (P5.24): a direct grant
   * allowing the change first, then the grant inherited at the pin; a grant
   * without a scope, or an entry keeping the digest, needs no check. Bytes
   * come from the draft and this store, read until no more are found (a code
   * tree's subtrees come to light a level at a time). Outside: refused,
   * naming the paths or operations. Unchecked: refused unless the draft
   * allows it. Undefined when no check was needed.
   */
  private async checkScopeBeforeSigning(draft: Draft, context: SigningContext): Promise<ScopeCheckResult | undefined> {
    const state = draft.entry.state as unknown as EntryState;
    const parent = context.parentEntry?.state as unknown as EntryState | undefined;
    if (!state.editor || !parent || state.asset.resource.digest === parent.asset.resource.digest) return undefined;
    const editor = state.editor.did;
    const uses: Array<{ source: "direct" | "inherited"; grant: EditorGrant }> = [];
    const direct = parent.asset.editors?.find((g) => g.did === editor);
    if (direct && outsideGrant(direct, state.asset, parent.asset) === null) uses.push({ source: "direct", grant: direct });
    const pinned = state.asset.parent;
    if (pinned) {
      let held: string | undefined;
      try {
        held = await this.settledLog(pinned.did);
      } catch (error) {
        if (!(error instanceof OriginalsError)) throw error;
      }
      const at = held ? versionIds(held).indexOf(pinned.versionId) : -1;
      const pinState = at >= 0 ? ((parseJson(lines(held!)[at]) as unknown as LogEntry).state as unknown as EntryState) : undefined;
      const inherited = pinState && pinState.asset.status !== "deactivated" ? pinState.asset.editors?.find((g) => g.did === editor) : undefined;
      if (inherited && outsideGrant(inherited, state.asset, parent.asset) === null) uses.push({ source: "inherited", grant: inherited });
    }
    if (uses.length === 0 || uses.some((u) => !u.grant.scope)) return undefined;
    const objects = new Map<string, Uint8Array>(draft.bytes);
    const lookup = (digest: string) => objects.get(digest);
    const fetchMissing = async (digests: readonly string[]): Promise<boolean> => {
      let found = false;
      for (const digest of digests) {
        if (objects.has(digest)) continue;
        const data = await this.store.getResource(digest);
        const checked = data && (await checkedBytes(data, digest));
        if (checked) {
          objects.set(digest, checked);
          found = true;
        }
      }
      return found;
    };
    let unchecked: { use: (typeof uses)[number]; result: Extract<ScopeCheck, { status: "unchecked" }> } | undefined;
    let outside: { use: (typeof uses)[number]; result: Extract<ScopeCheck, { status: "outside" }> } | undefined;
    for (const use of uses) {
      const scope = use.grant.scope!;
      let result = checkScopeChange(scope, parent.asset.resource, state.asset.resource, lookup, DEFAULT_SCOPE_VIEWS);
      for (let round = 0; round < 64 && result.status === "unchecked" && result.reason === "missing-bytes"; round++) {
        if (!(await fetchMissing(result.missing ?? []))) break;
        result = checkScopeChange(scope, parent.asset.resource, state.asset.resource, lookup, DEFAULT_SCOPE_VIEWS);
      }
      if (result.status === "checked") return { status: "checked", type: scope.type, source: use.source };
      if (result.status === "unchecked") unchecked ??= { use, result };
      else outside ??= { use, result };
    }
    if (unchecked) {
      const { use, result } = unchecked;
      if (draft.uncheckedScope === "allow") {
        return { status: "unchecked", type: result.type, source: use.source, reason: result.reason, ...(result.missing ? { missing: result.missing } : {}) };
      }
      sdkError("incomplete-evidence", "SCOPE_UNCHECKED", `${editor}'s ${result.type} scope cannot be checked before signing: ${result.message}; nothing was signed (P5.28). Pass uncheckedScope: "allow" to sign it anyway`, {
        type: result.type, reason: result.reason, missing: result.missing ?? [], source: use.source,
      });
    }
    const { use, result } = outside!;
    sdkError("outside-grant", "SCOPE_OUTSIDE", `${editor}'s ${result.type} scope does not allow ${result.outside.join(", ")}; nothing was signed (P5.28, P5.29)`, { type: result.type, outside: result.outside, source: use.source });
  }

  /** Ask one signer for its signature over the draft's entry, showing it the entry as itself (P5.11). */
  private async requestProof(draft: Draft, signer: OriginalsSigner, context: SigningContext, summary: EntrySummary, display: string): Promise<DataIntegrityProof> {
    const proofOptions = { type: "DataIntegrityProof" as const, cryptosuite: signer.cryptosuite, verificationMethod: signer.verificationMethod, proofPurpose: "assertionMethod" };
    const signature = await signer.sign({
      entry: draft.entry, proofOptions, summary, display,
      ...(context.parentEntry ? { parent: { entry: context.parentEntry, ...(context.predecessor ? { predecessor: context.predecessor } : {}) } } : {}),
    });
    return { ...proofOptions, proofValue: multibaseEncode(signature) };
  }

  /** The summary and display for one signer of a draft: the draft's own when it names one signer. */
  private shownTo(draft: Draft, signer: OriginalsSigner, context: SigningContext): { summary: EntrySummary; display: string } {
    if (namedSigners(draft.entry).length === 1) return { summary: draft.summary, display: draft.display ?? describeEntry(draft.summary) };
    const summary = summarize(draft.entry, context.parentEntry?.state as unknown as EntryState | undefined, signer.verificationMethod);
    return { summary, display: describeEntry(summary) };
  }

  /**
   * Sign a draft and verify the whole resulting history against its exact
   * parent, without committing anything (P6.1, P6.4). The result is a
   * candidate for `submit` to a shared host, or for `commit` locally. A set
   * Original's author entry takes one signer per signer reference not yet
   * cosigned (P5.19): each is checked against the entry before anyone
   * is asked to sign, and each is shown the entry as itself (P5.11).
   */
  async sign(draft: Draft, signer: OriginalsSigner | OriginalsSigner[]): Promise<SignedCandidate> {
    const signers = Array.isArray(signer) ? signer : [signer];
    if (signers.length === 0) this.requireSigner(undefined as never, draft.original);
    for (const s of signers) this.requireSigner(s, draft.original);
    await this.notRefused(draft.original, draft.entry.versionId);
    const context = await this.signingContext(draft);
    const had = draft.proofs ?? [];
    const named = namedSigners(draft.entry);
    // One signer for one named signer, nothing cosigned: exactly as before signer sets.
    const single = named.length === 1 && signers.length === 1 && had.length === 0;
    if (!single) checkCoverage(named, had, signers);
    const options = (s: OriginalsSigner) => ({ type: "DataIntegrityProof" as const, cryptosuite: s.cryptosuite, verificationMethod: s.verificationMethod, proofPurpose: "assertionMethod" });
    this.checkSizeBeforeSigning(draft, context, single ? [options(signers[0])] : named.map((r) => had.find((p) => p.verificationMethod === r.verificationMethod) ?? options(signers.find((s) => s.verificationMethod === r.verificationMethod)!)));
    const scope = await this.checkScopeBeforeSigning(draft, context);
    const proofs = [...had];
    for (const s of signers) {
      const shown = this.shownTo(draft, s, context);
      proofs.push(await this.requestProof(draft, s, context, shown.summary, shown.display));
    }
    return this.candidate(draft, single ? proofs : ordered(named, proofs), context, scope);
  }

  /** Verify a signed entry against its exact parent and make it a candidate (P6.1, P6.4). */
  private async candidate(draft: Draft, proof: DataIntegrityProof[], context: SigningContext, scope?: ScopeCheckResult): Promise<SignedCandidate> {
    const entry: LogEntry = { ...draft.entry, proof };
    const candidate = context.stored + serializeLog([entry]);
    if (context.afterAnchor) checkInscribable(entry, draft.preview);

    const report = await this.verify(candidate, undefined, draft.bytes);
    const added = report.resources.versions.filter((v) => v.versionId === entry.versionId);
    // Signed with an unchecked scope the caller allowed (P5.28): incomplete at this entry only, every
    // earlier one verified. Kept as a candidate for a verifier that can check it; never committed here.
    const failure = report.history.failure;
    if (
      scope?.status === "unchecked" && report.history.status === "incomplete" && failure?.code === "SCOPE_UNCHECKED" &&
      failure.versionId === entry.versionId && report.history.entries === lines(candidate).length - 1
    ) {
      return {
        kind: "candidate", original: draft.original, parent: draft.parent, versionId: entry.versionId, entry, line: JSON.stringify(entry), summary: draft.summary, bytes: draft.bytes,
        ...(draft.preview ? { preview: draft.preview } : {}), scope,
      };
    }
    if (
      report.history.status !== "valid" || report.history.entries !== lines(candidate).length ||
      report.authorBinding.status !== "valid" || report.identityEvidence.status !== "complete" ||
      added.some((v) => v.bytes !== "verified")
    ) {
      // An entry over a profile limit is limit-exceeded (P7.7); any other failure is invalid evidence.
      const category = report.history.failure?.category === "limit-exceeded" ? "limit-exceeded" : "invalid-evidence";
      sdkError(category, "COMMIT_VERIFICATION_FAILED", `the signed entry does not verify: ${report.history.failure?.message ?? report.reasons.join(", ")}`, { report });
    }
    const signed: SignedCandidate = {
      kind: "candidate", original: draft.original, parent: draft.parent, versionId: entry.versionId, entry, line: JSON.stringify(entry), summary: draft.summary, bytes: draft.bytes,
      ...(draft.preview ? { preview: draft.preview } : {}),
    };
    this.signedReports.set(signed, { log: candidate, report });
    return signed;
  }

  /**
   * Add one signer's proof to a draft (P5.19): for a set Original's
   * author entry whose signers are not all present. The signer must be one the
   * entry names and has not signed yet; it is shown the entry as itself
   * (P5.11). Returns a new draft; the one given is unchanged. Nothing is
   * verified or committed until `commitDraft` (or `finalizeDraft`).
   */
  async cosign(draft: Draft, signer: OriginalsSigner): Promise<Draft> {
    this.requireSigner(signer, draft.original);
    await this.notRefused(draft.original, draft.entry.versionId);
    const context = await this.signingContext(draft);
    const had = draft.proofs ?? [];
    const named = namedSigners(draft.entry);
    if (!named.some((r) => r.verificationMethod === signer.verificationMethod)) {
      sdkError("invalid-evidence", "SIGNER_NOT_NAMED", `${signer.verificationMethod} is not a signer this entry names (P5.22)`);
    }
    if (had.some((p) => p.verificationMethod === signer.verificationMethod)) sdkError("invalid-evidence", "PROOF_DUPLICATE", `${signer.verificationMethod} has already signed this draft`);
    const options = (vm: string) => ({ type: "DataIntegrityProof" as const, cryptosuite: vm === signer.verificationMethod ? signer.cryptosuite : "eddsa-jcs-2022" as const, verificationMethod: vm, proofPurpose: "assertionMethod" });
    this.checkSizeBeforeSigning(draft, context, named.map((r) => had.find((p) => p.verificationMethod === r.verificationMethod) ?? options(r.verificationMethod)));
    await this.checkScopeBeforeSigning(draft, context);
    const shown = this.shownTo(draft, signer, context);
    const proof = await this.requestProof(draft, signer, context, shown.summary, shown.display);
    return { ...draft, proofs: [...had, proof] };
  }

  /**
   * The verified candidate of a cosigned draft, once every signer it names has
   * signed (P5.19), with its proofs ordered by signer; for `submit`.
   */
  async finalizeDraft(draft: Draft): Promise<SignedCandidate> {
    await this.notRefused(draft.original, draft.entry.versionId);
    const context = await this.signingContext(draft);
    const named = namedSigners(draft.entry);
    checkCoverage(named, draft.proofs ?? [], []);
    const scope = await this.checkScopeBeforeSigning(draft, context);
    return this.candidate(draft, ordered(named, [...(draft.proofs ?? [])]), context, scope);
  }

  /** Verify and durably commit a cosigned draft once every signer it names has signed (P5.19; P6.1, P6.2, P6.4). */
  async commitDraft(draft: Draft): Promise<CommitResult> {
    const stored = (await this.settledLog(draft.original)) ?? "";
    if (versionIds(stored).includes(draft.entry.versionId)) {
      const original = await this.get(draft.original);
      // D25: refused meanwhile: a refusal, never a duplicate.
      await this.exclusive(draft.original, () => this.notRefused(draft.original, draft.entry.versionId));
      return { status: "duplicate", original };
    }
    return this.commitCandidate(await this.finalizeDraft(draft));
  }

  /** Sign, verify and durably commit a draft (P6.1, P6.2, P6.4). */
  async commit(draft: Draft, signer: OriginalsSigner | OriginalsSigner[]): Promise<CommitResult> {
    for (const s of Array.isArray(signer) ? signer : [signer]) this.requireSigner(s, draft.original);
    if (Array.isArray(signer) && signer.length === 0) this.requireSigner(undefined as never, draft.original);
    const stored = (await this.settledLog(draft.original)) ?? "";
    if (versionIds(stored).includes(draft.entry.versionId)) {
      const original = await this.get(draft.original);
      // D25: refused meanwhile: a refusal, never a duplicate.
      await this.exclusive(draft.original, () => this.notRefused(draft.original, draft.entry.versionId));
      return { status: "duplicate", original };
    }
    return this.commitCandidate(await this.sign(draft, signer));
  }

  /** Store a verified candidate's new bytes, then replace the log atomically (P6.2). */
  private async commitCandidate(candidate: SignedCandidate): Promise<CommitResult> {
    const log = await this.exclusive(candidate.original, () => this.commitCandidateLocked(candidate));
    return this.finishCommit(candidate, log);
  }

  /** Verify and report a committed candidate, outside the lock: an `authors` resolver may call back in. */
  private async finishCommit(candidate: SignedCandidate, log: string): Promise<CommitResult> {
    const signed = this.signedReports.get(candidate);
    const report = signed?.log === log ? signed.report : await this.verify(log);
    await this.retain(report);
    // Refused or blocked while this was verified: the refusal stands and the result is never reported (D25).
    await this.exclusive(candidate.original, async () => {
      await this.notRefused(candidate.original, candidate.versionId);
      await this.notPinnedToWithheld(candidate);
    });
    return { status: "committed", original: this.view(candidate.original, report), ...(candidate.preview ? { preview: candidate.preview } : {}) };
  }

  /** P5.24, D25: an entry pinning a parent version that a refusal withholds is never sent or committed. */
  private async notPinnedToWithheld(candidate: SignedCandidate): Promise<void> {
    await this.noWithheldPins(candidate.line);
  }


  private async commitCandidateLocked(candidate: SignedCandidate): Promise<string> {
    uncheckedNotKept(candidate, "committed");
    await this.notRefused(candidate.original, candidate.versionId);
    await this.notPinnedToWithheld(candidate);
    // P6.8, D25: never build on a refused entry, even one a crash left on the main line.
    await this.settleRefused(candidate.original);
    const stored = (await this.store.get(candidate.original))?.log ?? "";
    const log = stored + serializeLog([candidate.entry]);
    for (const [digest, bytes] of candidate.bytes) await this.store.putResource(digest, bytes);
    // The author's body: "full", kept with the entry before it is committed, so whoever inscribes it
    // later inscribes the body the author chose and was told of, never no body (P9.18, P9.30).
    if (this.signedReports.get(candidate) && candidate.preview?.body === "full") {
      this.bodyChoices.add(`${candidate.original} ${candidate.versionId}`);
      await this.store.putBodyChoice?.(candidate.original, candidate.versionId, "full");
    }
    await this.store.commit(candidate.original, { expectedHead: candidate.parent, log });
    // Another SDK on this store may have recorded a refusal of this entry meanwhile: it wins (D25).
    if ((await this.store.getRefused(candidate.original)).some((r) => refusedVersionId(r) === candidate.versionId)) {
      await this.settleRefused(candidate.original);
      await this.notRefused(candidate.original, candidate.versionId);
    }
    return log;
  }

  // ---------------------------------------------------------------- shared hosts

  /**
   * Save a signed candidate through a shared host (P6.7, P6.8). Accepted or
   * already accepted: the candidate is committed locally and returned with
   * the host's head. Stale parent: the draft and the signed candidate are
   * kept, labelled `refused`, local history does not move, and the result
   * names the host's head. A refused candidate is never submitted again.
   */
  async submit(candidate: SignedCandidate, host: SharedHost): Promise<SubmitResult> {
    if (candidate?.kind !== "candidate" || typeof candidate.line !== "string") sdkError("invalid-evidence", "INPUT_INVALID", "submit takes a candidate from sign()");
    uncheckedNotKept(candidate, "submitted");
    const did = candidate.original;
    // Local steps hold the Original's lock; the host call does not, so a host that calls back into
    // this SDK cannot deadlock it. The decision re-reads local state after the answer.
    const withEntry = await this.exclusive(did, () => this.prepareSubmission(candidate));
    // Evidence is gathered outside the lock too: an `authors` resolver may call back into this SDK.
    const sending = await this.submissionOf(candidate, withEntry);
    // Refused meanwhile (another submit's answer while evidence was gathered): never sent (P6.8).
    await this.exclusive(did, async () => {
      await this.notRefused(did, candidate.versionId);
      await this.notRefusedCopy(did, candidate);
      // Its parent refused meanwhile: the candidate is blocked by that refusal too (D25).
      if (candidate.parent !== null) await this.notRefused(did, candidate.parent);
      await this.notPinnedToWithheld(candidate);
      await this.noWithheldParents(sending.parents ?? []);
    });
    const answer = checkAnswer(await host.submit(sending), did);
    const finish = await this.exclusive(did, () => this.decideSubmission(candidate, answer));
    return finish();
  }

  /** The local checks and the pending record, under the lock; returns the log the entry extends. */
  private async prepareSubmission(candidate: SignedCandidate): Promise<string> {
    const did = candidate.original;
    await this.notRefused(did, candidate.versionId);
    await this.notRefusedCopy(did, candidate);
    await this.notPinnedToWithheld(candidate);
    const stored = await this.stored(did);
    // Any encoding of these signed bytes in local history is this entry (P14.2): retried byte-identical (P6.7).
    const committed = lines(stored).map(canonicalLine).includes(canonicalLine(candidate.line));
    if (!committed && headOf(stored) !== candidate.parent) throw staleHead(did, candidate.parent, headOf(stored));
    // A shared host serves what it accepts (P6.7): nothing it could not serve is sent (P8.5, P14.13).
    assertHostable(committed ? stored : `${stored.trimEnd()}\n${candidate.line}`, this.options.hostedResourceLimit);
    // Kept before it is sent, with its staged bytes, so a lost acknowledgement is retried with the
    // same signed bytes (P6.4). Staged bytes are content addressed and never a version on their own (P6.1).
    for (const [digest, bytes] of candidate.bytes) await this.store.putResource(digest, bytes);
    await this.store.putPending(did, { parent: candidate.parent, entry: candidate.line });
    return committed ? stored : `${stored.trimEnd()}\n${candidate.line}\n`;
  }

  private async submissionOf(candidate: SignedCandidate, withEntry: string): Promise<Submission> {
    const did = candidate.original;
    // The host takes resource versions only: a preview is not one (P9.30), and it stays with this store.
    const versions = new Set((candidate.entry.state as unknown as EntryState).transitions.map((t) => t.to));
    const identities: AuthorDidEvidence[] = await this.authorEvidence(withEntry);
    // P5.25, P7.1: a child's entry is checked against its parent's log through the highest pin, with
    // the parent's signers, so the host gets them as a package would carry them. A parent this store
    // does not hold is not sent; the host then refuses the entry as incomplete, never accepts it.
    const { parents } = await this.parentEvidence(withEntry, identities, []);
    return {
      original: did,
      entry: candidate.line,
      resources: Object.fromEntries([...candidate.bytes].filter(([digest]) => versions.has(digest))),
      identities,
      ...(parents.length > 0 ? { parents } : {}),
    };
  }

  /** Clear the pending slot only if it still holds this entry: another submit may have filled it since. */
  private async clearPending(did: string, line: string): Promise<void> {
    if ((await this.store.getPending(did))?.entry === line) await this.store.putPending(did, null);
  }

  /**
   * The local decision on a host's answer, under the lock. Returns what is left to do outside it,
   * so nothing that may call an `authors` resolver runs while the lock is held.
   */
  private async decideSubmission(candidate: SignedCandidate, answer: HostAnswer): Promise<() => Promise<SubmitResult>> {
    const done = (result: SubmitResult) => () => Promise.resolve(result);
    const did = candidate.original;
    // Committed if any signed copy of this version is on the main line, not only these exact bytes (D25).
    const committed = versionIds(await this.stored(did)).includes(candidate.versionId);
    if (answer.status === "stale-parent" || answer.status === "historical-authority") {
      const historical = answer.status === "historical-authority";
      const hostHead = answer.head ?? candidate.parent;
      // The legacy 422 omitted head but was returned only after a parent match.
      if (candidate.parent === null || hostHead === null
          || (historical ? hostHead !== candidate.parent : hostHead === candidate.parent)) {
        sdkError("invalid-evidence", "HOST_ANSWER_INVALID", `the host's refusal of ${candidate.versionId} is inconsistent with its parent`);
      }
      const record: StoredRefused = { label: "refused", parent: candidate.parent, entry: candidate.line, hostHead,
        ...(historical ? { historicalAuthorityReason: answer.reason } : {}) };
      // Already local history and refused for historical authority: not a fork (P6.8, D25). The refusal
      // is recorded first, then the entry, and anything after it, is kept as a refused branch and the
      // main line returns to its parent, so the entry is never sent, presented, bundled or built on again.
      // A historical refusal already recorded for this entry is kept as it is: never replaced by a later
      // answer, historical or stale-parent, so the descendants it holds are never lost.
      const earlier = (await this.store.getRefused(did)).find((r) => refusedVersionId(r) === candidate.versionId);
      if (earlier?.historicalAuthorityReason !== undefined) {
        // This copy's exact bytes are kept beside the record when they differ (D25).
        if (candidate.line !== earlier.entry && !(earlier.copies ?? []).includes(candidate.line)) {
          await this.store.putRefused(did, { ...earlier, copies: [...(earlier.copies ?? []), candidate.line] });
        }
        await this.settleRefused(did);
        await this.clearPending(did, candidate.line);
        const kept = (await this.store.getRefused(did)).find((r) => refusedVersionId(r) === candidate.versionId)!;
        return done({ status: "historical-authority", hostHead: kept.hostHead, reason: kept.historicalAuthorityReason!, refused: await this.hydrateRefused(did, kept) });
      }
      // Another signed copy of this version already refused as stale-parent: that record is upgraded in
      // place (one record per version) and this copy's exact bytes are kept beside it; it then settles.
      const sameVersion = (await this.store.getRefused(did)).find((r) => refusedVersionId(r) === candidate.versionId);
      if (sameVersion && historical) {
        const copies = [...new Set([...(sameVersion.copies ?? []), ...(candidate.line !== sameVersion.entry ? [candidate.line] : [])])];
        await this.store.putRefused(did, { ...sameVersion, hostHead, historicalAuthorityReason: answer.reason, ...(copies.length > 0 ? { copies } : {}) });
        await this.settleRefused(did);
        await this.clearPending(did, candidate.line);
        const kept = (await this.store.getRefused(did)).find((r) => refusedVersionId(r) === candidate.versionId)!;
        return done({ status: "historical-authority", hostHead, reason: answer.reason, refused: await this.hydrateRefused(did, kept) });
      }
      if (committed && historical) {
        await this.store.putRefused(did, record);
        await this.settleRefused(did);
        await this.clearPending(did, candidate.line);
        const kept = (await this.store.getRefused(did)).find((r) => refusedVersionId(r) === candidate.versionId)!;
        return done({ status: "historical-authority", hostHead, reason: answer.reason, refused: await this.hydrateRefused(did, kept) });
      }
      // Already local history: retain that branch, not a refused copy of history (P6.6).
      // This very entry, in any encoding, is local history: the committed-entry path, never a refused copy.
      if (!historical && lines(await this.stored(did)).map(canonicalLine).includes(canonicalLine(candidate.line))) {
        await this.clearPending(did, candidate.line);
        sdkError("fork", "HOST_DIVERGES", `${candidate.versionId} is committed locally but not accepted at the host's head ${hostHead}; sync keeps the host's branch beside local history (P6.6)`, { hostHead });
      }
      if (sameVersion && !historical) {
        // Another copy of a version already refused: this copy's bytes are kept beside the record (D25).
        if (candidate.line !== sameVersion.entry && !(sameVersion.copies ?? []).includes(candidate.line)) {
          await this.store.putRefused(did, { ...sameVersion, copies: [...(sameVersion.copies ?? []), candidate.line] });
        }
        await this.clearPending(did, candidate.line);
        const kept = (await this.store.getRefused(did)).find((r) => refusedVersionId(r) === candidate.versionId)!;
        return done({ status: "stale-parent", hostHead, refused: await this.hydrateRefused(did, kept) });
      }
      // Another signed copy of this version is local history, not these bytes: this copy is kept,
      // labelled refused, beside it, and the answer is reported as the stale-parent it is (P6.8, D25).
      // Compared in canonical form: any encoding of these signed bytes already in local history is this entry (P14.2).
      if (committed && !historical && !lines(await this.stored(did)).map(canonicalLine).includes(canonicalLine(candidate.line))) {
        await this.store.putRefused(did, record);
        await this.clearPending(did, candidate.line);
        const kept = (await this.store.getRefused(did)).find((r) => refusedVersionId(r) === candidate.versionId)!;
        return done({ status: "stale-parent", hostHead, refused: await this.hydrateRefused(did, kept) });
      }
      if (committed) {
        await this.clearPending(did, candidate.line);
        sdkError("fork", "HOST_DIVERGES", `${candidate.versionId} is committed locally but not accepted at the host's head ${hostHead}; sync keeps the host's branch beside local history (P6.6)`, { hostHead });
      }
      // Persist the irreversible decision first. If deleting pending fails, pending() suppresses this same entry.
      await this.store.putRefused(did, record);
      if (historical) await this.settleRefused(did);
      await this.clearPending(did, candidate.line);
      const settled = (await this.store.getRefused(did)).find((r) => refusedVersionId(r) === candidate.versionId) ?? record;
      const refused = await this.hydrateRefused(did, settled);
      return done(historical
        ? { status: "historical-authority", hostHead, reason: answer.reason, refused }
        : { status: "stale-parent", hostHead, refused });
    }
    if (answer.head === candidate.parent) {
      sdkError("invalid-evidence", "HOST_ANSWER_INVALID", `the host accepted ${candidate.versionId} but names its parent ${answer.head} as the head`);
    }
    if (answer.checkpoint !== candidate.versionId) {
      sdkError("invalid-evidence", "HOST_ANSWER_INVALID", `the host answered for ${answer.checkpoint}, not ${candidate.versionId}`);
    }
    // These exact bytes refused meanwhile by another host's answer: the refusal stands (P6.8).
    await this.notRefusedCopy(did, candidate);
    const log = committed ? undefined : await this.commitCandidateLocked(candidate);
    await this.clearPending(did, candidate.line);
    const status = answer.status, hostHead = answer.head;
    return async () => {
      const original = log === undefined ? await this.get(did) : (await this.finishCommit(candidate, log)).original;
      // Refused or blocked by another host's answer while this was verified: the refusal stands (D25).
      await this.exclusive(did, async () => {
        await this.notRefused(did, candidate.versionId);
        await this.notRefused(did, original.checkpoint);
        await this.notRefusedCopy(did, candidate);
        await this.noWithheldPins((await this.store.get(did))?.log ?? "");
      });
      return { status, checkpoint: candidate.versionId, hostHead, behind: hostHead !== candidate.versionId, original };
    };
  }

  /**
   * The candidate last sent to a shared host for `did` and not yet answered,
   * if any: after a lost acknowledgement or a crash, `submit` it again, byte
   * for byte, rather than preparing a new one (P6.4, P6.7).
   */
  async pending(did: string): Promise<SignedCandidate | undefined> {
    const record = await this.store.getPending(did);
    if (!record) return undefined;
    if ((await this.store.getRefused(did)).some((r) => refusedVersionId(r) === (JSON.parse(record.entry) as { versionId: string }).versionId)) return undefined;
    // D25: an entry on a refused or blocked parent is blocked by that refusal, never offered for retry.
    if (record.parent !== null && (await this.withheldVersions(did)).has(record.parent)) return undefined;
    const entry = parseJson(record.entry) as unknown as LogEntry;
    const { proof: _proof, ...unsigned } = entry;
    const parentLine = lines((await this.store.get(did))?.log ?? "").find((line) => (JSON.parse(line) as { versionId?: unknown }).versionId === record.parent);
    const previous = parentLine ? ((parseJson(parentLine) as unknown as LogEntry).state as unknown as EntryState) : undefined;
    const bytes = new Map<string, Uint8Array>();
    for (const t of (unsigned.state as unknown as EntryState).transitions) {
      const data = await this.store.getResource(t.to);
      const checked = data && (await checkedBytes(data, t.to));
      if (checked) bytes.set(t.to, checked);
    }
    // D25: refused meanwhile (another submit's answer during the reads above): not offered for retry.
    const blocked = await this.exclusive(did, async () => {
      const withheld = await this.withheldVersions(did);
      return (await this.store.getRefused(did)).some((r) => refusedVersionId(r) === entry.versionId)
        || (record.parent !== null && withheld.has(record.parent)) || (await this.store.getPending(did))?.entry !== record.entry;
    });
    if (blocked) return undefined;
    return { kind: "candidate", original: did, parent: record.parent, versionId: entry.versionId, entry, line: record.entry, summary: summarize(unsigned, previous), bytes };
  }

  /** The candidates shared hosts refused for `did`, each with its draft (P6.8). */
  async refused(did: string): Promise<RefusedCandidate[]> {
    const out: RefusedCandidate[] = [];
    for (const record of await this.store.getRefused(did)) out.push(await this.hydrateRefused(did, record));
    return out;
  }

  private async hydrateRefused(did: string, record: StoredRefused): Promise<RefusedCandidate> {
    const entry = parseJson(record.entry) as unknown as LogEntry;
    const { proof: _proof, ...unsigned } = entry;
    const parentLine = lines((await this.store.get(did))?.log ?? "").find((line) => (JSON.parse(line) as { versionId?: unknown }).versionId === record.parent);
    const previous = parentLine ? ((parseJson(parentLine) as unknown as LogEntry).state as unknown as EntryState) : undefined;
    const bytes = new Map<string, Uint8Array>();
    for (const t of (unsigned.state as unknown as EntryState).transitions) {
      const data = await this.store.getResource(t.to);
      const checked = data && (await checkedBytes(data, t.to));
      if (checked) bytes.set(t.to, checked);
    }
    const summary = summarize(unsigned, previous);
    const draft: Draft = { kind: "draft", signed: false, original: did, parent: record.parent, entry: unsigned, summary, display: describeEntry(summary), bytes };
    const blocked = (record.descendants ?? []).map((line) => (JSON.parse(line) as { versionId: string }).versionId);
    return { label: "refused", original: did, parent: record.parent, versionId: entry.versionId, entry, line: record.entry, draft, hostHead: record.hostHead, blocked, blockedLines: [...(record.descendants ?? [])], copies: [...(record.copies ?? [])],
      ...(record.historicalAuthorityReason === undefined ? {} : { historicalAuthorityReason: record.historicalAuthorityReason }),
      ...(record.reconciledAs ? { reconciledAs: record.reconciledAs } : {}) };
  }

  /**
   * Fetch a shared host's accepted log and verify it (P6.8). A log that
   * extends local history is committed; one that diverges is kept as a
   * branch and reported as a fork (P6.6), exactly as `import` does.
   */
  async sync(did: string, host: SharedHost): Promise<ImportResult> {
    return this.importContents(await host.accepted(did), did, "host");
  }

  /**
   * Reconcile a refused candidate (P6.8): fetch and verify the
   * host's new head, prepare a candidate with the caller's reconciled change
   * against it, show the signer the change from the new head (P5.11) and
   * submit what the signer signs. The SDK never merges and never signs on its
   * own; a host that diverges from local history is a fork, not a parent.
   */
  async reconcile(did: string, input: ReconcileInput): Promise<SubmitResult> {
    exactKeys(input, ["host", "refused", "author", "signer", "signers", "change"], "reconcile input");
    const signers = signersOf(input);
    if (input.change === undefined || input.change === null) {
      sdkError("invalid-evidence", "RECONCILE_CHANGE_REQUIRED", "reconcile needs the reconciled change; the SDK never merges (P6.8)");
    }
    for (const s of Array.isArray(signers) ? signers : [signers]) this.requireSigner(s as OriginalsSigner, did);
    const kept = input.refused === undefined ? undefined : (await this.refused(did)).find((r) => r.versionId === input.refused);
    if (input.refused !== undefined && !kept) sdkError("invalid-evidence", "REFUSED_NOT_FOUND", `${input.refused} is not a refused candidate of ${did}`);
    const accepted = await input.host.accepted(did);
    const synced = await this.importContents(accepted, did, "host");
    if (synced.status === "conflict") {
      sdkError("fork", "HOST_DIVERGES", `the host's history of ${did} diverges from local history; it is kept as a branch (P6.6)`, { report: synced.original.report });
    }
    // P6.8: reconciliation starts from the host's head, even when local history is ahead of it.
    const hostIds = versionIds(accepted.log);
    const hostHead = hostIds[hostIds.length - 1];
    const localHead = headOf(await this.stored(did));
    if (localHead !== hostHead) {
      sdkError("stale-parent", "LOCAL_AHEAD_OF_HOST", `local history of ${did} is at ${localHead}, ahead of the host's head ${hostHead}; submit or resolve the local entries first (P6.8)`);
    }
    const head = await this.get(did, { checkpoint: hostHead });
    const change = typeof input.change === "function" ? await input.change({ head, ...(kept ? { refused: kept } : {}) }) : input.change;
    if (typeof change !== "object" || change === null) sdkError("invalid-evidence", "RECONCILE_CHANGE_REQUIRED", "reconcile needs the reconciled change; the SDK never merges (P6.8)");
    exactKeys(change, ["name", "metadata", "resource"], "reconciled change");
    const draft = await this.prepareEdit(did, { ...change, parent: head.checkpoint, author: input.author });
    const result = await this.submit(await this.sign(draft, signers as OriginalsSigner), input.host);
    // The refused candidate stays, labelled with what carried its change (P6.8).
    if ((result.status === "accepted" || result.status === "already-accepted") && kept) {
      await this.exclusive(did, async () => {
        // Read and written under the lock, so a copy recorded meanwhile is never overwritten (D25).
        const record = (await this.store.getRefused(did)).find((r) => refusedVersionId(r) === kept.versionId);
        if (record) await this.store.putRefused(did, { ...record, reconciledAs: draft.entry.versionId });
      });
    }
    return result;
  }

  // ---------------------------------------------------------------- evidence

  /**
   * An evidence package for the head or an exact checkpoint (P7.1). With
   * `omitResources`, a partial package without those versions' bytes.
   */
  async package(did: string, options?: PackageOptions): Promise<EvidencePackage> {
    options = optionsObject(options, ["checkpoint", "omitResources"], "package options");
    if (options.checkpoint !== undefined && typeof options.checkpoint !== "string") sdkError("invalid-evidence", "INPUT_INVALID", "package options.checkpoint is a versionId");
    const omit = omittedResources(options.omitResources);
    const log = await this.stored(did);
    const view = await this.get(did, options.checkpoint !== undefined ? { checkpoint: options.checkpoint } : {});
    const ids = versionIds(log);
    const prefix = `${lines(log).slice(0, ids.indexOf(view.checkpoint) + 1).join("\n")}\n`;
    // A did:btco signer's history is read from Bitcoin and never packaged, complete or not, so it is
    // not a missing item either (P7.1, P5.13, P14.10; C12-298).
    const authors = (await this.packagedIdentities(prefix, view.report))
      .filter((a) => a.log !== undefined)
      .map(({ did, log, witness }) => ({ did, log, ...(witness !== undefined ? { witness } : {}) }));
    const missing: MissingItem[] = [];
    // A set Original has several author DIDs (P5.19); a single-author one names its author.
    const roles = signerRolesOf(prefix);
    const single = view.report.identityEvidence.author;
    for (const did of roles.keys()) {
      if (did.startsWith("did:btco:") || authors.some((a) => a.did === did)) continue;
      const role = single !== null ? (did === single ? "author" : "editor") : (roles.get(did) ?? "author");
      missing.push({ kind: "identity", did, role });
    }
    // P5.25, P7.1: a child's parent Original through the highest pin the packaged entries name, and
    // its own parent through the highest pin of that, with their signers; one not held is missing.
    const { parents } = await this.parentEvidence(prefix, authors, missing);
    const bytes: Record<string, Uint8Array> = {};
    // P7.1, P14.10: the objects scope checks read, each held one packaged, any other a missing item (P5.28).
    for (const digest of view.report.scopeObjects.read) {
      const held = await this.store.getResource(digest);
      const checked = held && (await checkedBytes(held, digest));
      if (checked) bytes[digest] = checked;
      else missing.push({ kind: "object", digest });
    }
    for (const digest of view.report.scopeObjects.missing) {
      if (!bytes[digest] && !missing.some((m) => m.kind === "object" && m.digest === digest)) missing.push({ kind: "object", digest });
    }
    const versions = view.report.resources.versions;
    // Bytes are packaged by digest: a version is left out only when no packaged version names the same bytes.
    const kept = new Set(versions.filter((v) => !omit(v)).map((v) => v.digest));
    for (const v of versions) {
      if (!kept.has(v.digest)) {
        missing.push({ kind: "resource", version: v.version, digest: v.digest, versionId: v.versionId });
        continue;
      }
      if (bytes[v.digest]) continue;
      const data = await this.store.getResource(v.digest);
      // The bytes archived are the ones checked, never the store's buffer read again later.
      const checked = data && (await checkedBytes(data, v.digest));
      if (checked) bytes[v.digest] = checked;
      else missing.push({ kind: "resource", version: v.version, digest: v.digest, versionId: v.versionId });
    }
    const manifest: EvidenceManifest = {
      format: "originals-evidence/0.1",
      profile: "originals:1.0",
      original: did,
      checkpoint: view.checkpoint,
      head: ids[ids.length - 1],
      // Complete: every item a package can hold is in it (P7.1). A did:btco signer's history is never one.
      completeness: missing.length === 0 ? "complete" : "partial",
      missing,
    };
    // D25: refused while this was assembled (another call's answer during the reads above): never
    // exported. Checked under the lock, so no refusal lands part-way through the checks.
    await this.exclusive(did, async () => {
      const withheld = await this.withheldVersions(did);
      if (versionIds(log).some((id) => withheld.has(id))) {
        sdkError("incomplete-evidence", "CHECKPOINT_NOT_FOUND", `${view.checkpoint} is not a verified checkpoint of ${did}: a shared host refused an entry in it (P6.8, D25)`);
      }
      await this.noWithheldPins(log);
      await this.noWithheldParents(parents);
    });
    return { bytes: writeEvidence({ manifest, log: prefix, authors, bytes, ...(parents.length > 0 ? { parents } : {}) }), manifest };
  }

  /**
   * P5.25, P7.1, P14.10: the parent Originals a child's `prefix` depends on,
   * nearest first: each one's held log through the highest pin the entries
   * before it name, and its own parent through the highest pin of that. Their
   * signers' histories are added to `authors`, and a parent or signer not held
   * to `missing`. A package and a shared-host submission carry the same.
   */
  private async parentEvidence(prefix: string, authors: Array<{ did: string; log?: string | unknown[]; witness?: unknown }>, missing: MissingItem[]): Promise<{ parents: Array<{ did: string; log: string }> }> {
    const parents: Array<{ did: string; log: string }> = [];
    for (let did = parentDidOf(prefix), pin = lastPin(prefix); did !== undefined && pin !== undefined && parents.length < ORIGINALS_LIMITS.parents;) {
      let held: string | undefined;
      try {
        held = await this.settledLog(did);
      } catch (error) {
        if (!(error instanceof OriginalsError)) throw error;
      }
      const at = held ? versionIds(held).indexOf(pin) : -1;
      if (!held || at < 0) {
        missing.push({ kind: "parent", did, versionId: pin });
        break;
      }
      const through = `${lines(held).slice(0, at + 1).join("\n")}\n`;
      parents.push({ did, log: through });
      for (const a of await this.authorEvidence(through)) {
        if (a.log !== undefined && !authors.some((b) => b.did === a.did)) authors.push({ did: a.did, log: a.log, ...(a.witness !== undefined ? { witness: a.witness } : {}) });
      }
      for (const [signer, role] of signerRolesOf(through)) {
        if (signer.startsWith("did:btco:") || authors.some((a) => a.did === signer) || missing.some((m) => m.kind === "identity" && m.did === signer)) continue;
        missing.push({ kind: "identity", did: signer, role });
      }
      const next = parentDidOf(through);
      if (next === did) break;
      did = next;
      pin = lastPin(through);
    }
    return { parents };
  }

  /**
   * Verify an evidence package without storing it. Needs no key (P7.3), and
   * no network unless `identityFetch` is configured; its requests are then
   * bounded by a budget of their own (`retrievalLimits`).
   */
  async load(zip: Uint8Array, options: { bitcoin?: SatEvidence[] } = {}): Promise<LoadedEvidence> {
    return this.loadContents(readEvidence(zip, this.options.archiveLimits), "package", [], undefined, options.bitcoin, isLocalCopy(zip));
  }

  private async loadContents(
    contents: EvidenceContents,
    from: "package" | "host",
    aliases: AliasEvidence[] = [],
    retrieval?: Retrieval,
    bitcoin?: SatEvidence[],
    localCopy = false,
  ): Promise<LoadedEvidence> {
    const aliasEvidence = await this.aliasEvidence(contents.log, aliases);
    const comparisons = await this.comparisons(contents.log);
    // P7.14 (and P7.1): a copy of an anchored Original's log that is not read from the anchor, a
    // package's or a host's, is never preferred to it. Without the anchor a reader reports missing
    // evidence and at most the entries before the first anchoring entry; that entry and every later
    // one are not checked against the anchor. (A writer's own check of its committed log is P9.18's
    // local copy, never this report.)
    const all = lines(contents.log);
    const k = localCopy || (bitcoin && bitcoin.length > 0) ? -1 : anchoringIndexOf(all);
    const notCheckedAgainstAnchor = k > 0 ? all.slice(k).flatMap(versionIdOfLine) : [];
    // P5.25: the package's parent logs, then any this store holds.
    const parents = await this.heldParents(contents.log, contents.parents ?? []);
    const objects = new Map<string, Uint8Array>();
    const run = (authors: AuthorDidEvidence[]) => this.withObjects(objects, (find) => verifyOriginal({
        ...(parents.length > 0 ? { parents } : {}),
        ...(bitcoin ? { bitcoin } : {}),
        aliases: aliasEvidence,
        log: k > 0 ? serializeLines(all.slice(0, k)) : contents.log,
        authors,
        bytes: find,
        ...(k > 0 ? {} : { checkpoint: contents.manifest.checkpoint }),
        now: this.clock(),
        ...comparisons,
      }), contents.bytes);
    // A host's snapshot is a copy, like a package: no fetch location, so the location rule does not
    // apply to its signer logs (P7.8; owner decision on #993's review).
    const supplied = contents.authors.map(({ did, log, witness }) => this.obtained({ did, log, ...(witness !== undefined ? { witness } : {}) }, from));
    const others = [...(comparisons.copies ?? []), ...parents].flatMap((c) => (typeof c.log === "string" ? [c.log] : []));
    const base = await this.authorEvidence(contents.log, supplied, others, comparisons.retained);
    const { report } = await this.withIdentities(contents.log, base, run, retrieval);
    const reasons = [...report.reasons];
    if (k > 0 && !reasons.includes("bitcoin-evidence-missing")) reasons.push("bitcoin-evidence-missing");
    const m = contents.manifest;
    if (m.original !== report.original) reasons.push("manifest-original-mismatch");
    if (m.checkpoint !== m.head) reasons.push("package-checkpoint-is-not-its-head");
    // P7.1: complete means the package holds every item a package can hold: the bytes, and each signer's
    // history except a did:btco signer's, which is read from Bitcoin and never packaged (C12-298).
    const packaged = new Set(contents.authors.map((a) => a.did));
    // P7.1, P5.25: and a child's parent logs through its pins, with their signers.
    const packagedParents = contents.parents ?? [];
    const actuallyComplete = report.resources.missing.length === 0 && report.scopeObjects.missing.length === 0 &&
      [contents.log, ...packagedParents.map((p) => p.log)].flatMap(signerDidsOf).every((d) => d.startsWith("did:btco:") || packaged.has(d)) &&
      (parentDidOf(contents.log) === undefined || packagedParents.some((p) => p.did === parentDidOf(contents.log)));
    if ((m.completeness === "complete") !== actuallyComplete) reasons.push("manifest-completeness-mismatch");
    return { manifest: m, report: { ...report, current: report.current && reasons.length === report.reasons.length }, reasons, notCheckedAgainstAnchor };
  }

  /**
   * The public reader (P9.1, P3.6). Retrieve the snapshot hosted under the
   * alias did:webvh's `#files` base with `fetch`, and verify that exact
   * checkpoint with no key. Missing bytes are reported as unavailable content
   * and do not fail the result (P7.3, P7.4);
   * an alias that does not name this Original in both directions gives no
   * result (ALIAS_NOT_CONFIRMED).
   *
   * Retrieval is bounded as a whole (issue #970; `retrievalLimits`, which
   * follow `archiveLimits`): the number of requests, the bytes accepted, and
   * the time, as well as `options.signal`. The manifest is checked, and the
   * requests the unverified asset log asks for are checked for shape and
   * number, before any of them is made; a line without that shape stops
   * them all with SNAPSHOT_LOG_INVALID (its rule's category). An exhausted
   * budget is a `limit-exceeded` RETRIEVAL_BUDGET_EXCEEDED error, a caller's
   * abort RETRIEVAL_ABORTED; neither is ever a result.
   */
  async loadPublished(aliasDid: string, fetch: HostedFetch, options: { signal?: AbortSignal } = {}): Promise<PublishedOriginal> {
    const retrieval = new Retrieval(fetch, this.options.retrievalLimits, this.options.archiveLimits, options.signal);
    try {
      return await this.retrievePublished(aliasDid, retrieval);
    } finally {
      retrieval.close();
    }
  }

  /**
   * Retrieve the snapshot hosted under a did:webvh alias, unverified, within
   * the same bounds as `loadPublished`. A shared host's `accepted` can use it
   * to give `sync` and `reconcile` the host's accepted log, which they verify
   * before using any of it (P6.8).
   */
  async retrieveHosted(aliasDid: string, fetch: HostedFetch, options: { signal?: AbortSignal } = {}): Promise<EvidenceContents> {
    const retrieval = new Retrieval(fetch, this.options.retrievalLimits, this.options.archiveLimits, options.signal);
    try {
      return readEvidenceFiles((await this.retrieveSnapshot(aliasDid, retrieval, false)).files);
    } finally {
      retrieval.close();
    }
  }

  /** `identities`: plan the identity requests the verification that follows makes in the same budget. */
  private async retrieveSnapshot(aliasDid: string, retrieval: Retrieval, identities: boolean): Promise<{ alias: AliasEvidence; files: Map<string, Uint8Array> }> {
    // A hosted file that is not UTF-8 is invalid evidence, as in a package (EVIDENCE_ENCODING).
    const text = (data: Uint8Array, name: string) => {
      try {
        return new TextDecoder("utf-8", { fatal: true }).decode(data);
      } catch {
        return sdkError("invalid-evidence", "EVIDENCE_ENCODING", `${name} is not UTF-8`);
      }
    };
    const logUrl = didWebvhLogUrl(aliasDid);
    const witnessUrl = logUrl.replace(/did\.jsonl$/, "did-witness.json");
    const aliasWitness = await retrieval.get(witnessUrl, { required: false, archive: false });
    const aliasLog = (await retrieval.get(logUrl, { required: true, archive: false }))!;
    const alias: AliasEvidence = { did: aliasDid, log: text(aliasLog, logUrl), ...(aliasWitness ? { witness: parseJson(text(aliasWitness, witnessUrl)) } : {}) };

    const base = `${didWebvhFilesUrl(aliasDid)}${HOSTED_PREFIX}`;
    const files = new Map<string, Uint8Array>();
    const put = async (path: string, required: boolean, resource = false) => {
      const data = await retrieval.get(`${base}${path}`, { required, archive: true, resource });
      if (data) files.set(path, data);
      return data;
    };
    readManifest((await put(MANIFEST, true))!);
    const log = text((await put("asset/did.jsonl", true))!, `${base}asset/did.jsonl`);
    // The log is unverified: what it asks for is checked for shape and number before any of it is requested.
    const plan = retrievalPlan(log);
    // Each signer's log and witness file (the signers/ layout, P14.10, PROVISIONAL), and each resource; no asset witness file (P9.8, D3).
    const planned = 2 * plan.authors.length + plan.digests.length;
    // With identityFetch, up to six more requests per did:webvh signer (P5.14), in the same budget:
    // a log and witness file from up to two locations, then from the latest verified location.
    const identityRequests = identities && this.options.identityFetch ? 6 * plan.authors.filter((did) => did.startsWith("did:webvh:")).length : 0;
    retrieval.plan(planned + identityRequests, files.size + planned);
    const fetchSigner = async (did: string) => {
      if (await put(`${signerPath(did)}/did.jsonl`, false)) await put(`${signerPath(did)}/did-witness.json`, false);
    };
    for (const did of plan.authors) await fetchSigner(did);
    for (const digest of plan.digests) await put(`resources/${digest}`, false, true);
    // P5.25, P14.10: a child's parent logs, nearest first, each planned before it is requested, then
    // their signers not already fetched. A parent the host does not serve is missing evidence.
    const signers = new Set(plan.authors);
    for (let did = parentDidOf(log), depth = 0; did !== undefined && depth < ORIGINALS_LIMITS.parents; depth++) {
      retrieval.plan(1, files.size + 1);
      const parentBytes = await put(`${parentPath(did)}/did.jsonl`, false);
      if (!parentBytes) break;
      const parentLog = text(parentBytes, `${base}${parentPath(did)}/did.jsonl`);
      const added = retrievalPlan(parentLog).authors.filter((a) => !signers.has(a));
      const addedIdentityRequests = identities && this.options.identityFetch ? 6 * added.filter((a) => a.startsWith("did:webvh:")).length : 0;
      retrieval.plan(2 * added.length + addedIdentityRequests, files.size + 2 * added.length);
      for (const a of added) {
        signers.add(a);
        await fetchSigner(a);
      }
      const next = parentDidOf(parentLog);
      if (next === undefined || next === did) break;
      did = next;
    }
    return { alias, files };
  }

  private async retrievePublished(aliasDid: string, retrieval: Retrieval): Promise<PublishedOriginal> {
    const { alias, files } = await this.retrieveSnapshot(aliasDid, retrieval, true);
    // Every file is already within the budget and the archive limits; no archive is assembled.
    const loaded = await this.loadContents(readEvidenceFiles(files), "host", [alias], retrieval);
    const r = loaded.report;
    // Both directions (P3.6): the checkpoint's own state must list the alias. A did:webvh that
    // merely points at an Original gives no result through it.
    const aliasReport = r.aliases.find((a) => a.did === aliasDid);
    if (!aliasReport || aliasReport.status !== "confirmed" || loaded.manifest.original !== r.original) {
      sdkError("invalid-evidence", "ALIAS_NOT_CONFIRMED", `${aliasDid} and the Original it is served with do not name each other`, { report: r });
    }
    const reasons = [...loaded.reasons];
    if (r.head !== loaded.manifest.checkpoint) reasons.push("snapshot-history-is-not-its-checkpoint");
    const verified =
      r.history.status === "valid" && r.authorBinding.status === "valid" && r.identityEvidence.status === "complete" &&
      r.resources.status !== "digest-failure" && r.checkpoint === loaded.manifest.checkpoint && r.head === loaded.manifest.checkpoint && r.fork === null;
    return { ...loaded, reasons, alias: aliasReport, verified };
  }

  /**
   * Verify a package and store it, unless that would roll back or replace
   * local history (P7.5). A diverging branch is kept beside the local one and
   * reported as a fork. Author evidence is stored only when it is at least as
   * new as what this store has verified (P7.8).
   */
  async import(zip: Uint8Array, options?: ImportOptions): Promise<ImportResult> {
    options = optionsObject(options, ["original", "requireResources"], "import options");
    if (options.original !== undefined && typeof options.original !== "string") sdkError("invalid-evidence", "INPUT_INVALID", "import options.original is a DID");
    if (options.requireResources !== undefined && typeof options.requireResources !== "boolean") sdkError("invalid-evidence", "INPUT_INVALID", "import options.requireResources is a boolean");
    return this.importContents(readEvidence(zip, this.options.archiveLimits), options.original, "package", options.requireResources === true);
  }

  private async importContents(contents: EvidenceContents, expected?: string, from: "package" | "host" = "package", requireResources = false): Promise<ImportResult> {
    // Importing stores a copy (P7.5), checked whole like the writer's local copy (P9.18): never current
    // without the anchor, and not a report given to a reader, which `load` makes (P7.14).
    const loaded = await this.loadContents(contents, from, [], undefined, undefined, true);
    const r = loaded.report;
    if (!r.original || r.history.status !== "valid" || r.authorBinding.status !== "valid" || r.identityEvidence.status !== "complete") {
      sdkError("invalid-evidence", "IMPORT_REJECTED", "the package does not verify", { report: r });
    }
    if (expected !== undefined && r.original !== expected) {
      sdkError("invalid-evidence", "IMPORT_REJECTED", `the evidence is for ${r.original}, not ${expected}`, { report: r });
    }
    // The verified head must be the package's own last entry: nothing else may be stored (P7.5).
    const own = versionIds(contents.log);
    if (r.head !== own[own.length - 1]) {
      sdkError("invalid-evidence", "IMPORT_REJECTED", "the package's log does not verify to its last entry", { report: r });
    }
    if (requireResources) await this.requireHeld(contents, r);
    // P5.25: the parent logs the child verified against are kept, where this store holds none.
    // P5.24, D25: no log in the copy, the Original's or a parent's, may pin a version a refusal withholds.
    for (const log of [contents.log, ...(contents.parents ?? []).map((p) => p.log)]) await this.noWithheldPins(log);
    for (const parent of contents.parents ?? []) {
      if (!r.parentAuthority || r.parentAuthority.status !== "verified") break;
      await this.exclusive(parent.did, async () => {
        if (await this.store.get(parent.did)) return;
        // P5.24, D25: checked again right before it is stored, with every other bundled parent log, so
        // an ancestor reached only through the bundle is covered too.
        await this.noWithheldParents(contents.parents ?? []);
        await this.store.commit(parent.did, { expectedHead: null, log: parent.log });
      });
    }
    return this.storeImport(contents, r, from);
  }

  /**
   * Store a verified import unless it would roll back or replace local
   * history (P7.5): a prefix of the local log keeps the local one, and a
   * diverging branch is kept beside it and reported as a conflict.
   */
  private async storeImport(
    contents: Pick<EvidenceContents, "log" | "authors" | "bytes">,
    r: OriginalsReport,
    from: "package" | "host" | "fetched",
    carried?: { resolveSigners: boolean },
  ): Promise<ImportResult> {
    const did = r.original!;
    const incoming = versionIds(contents.log);
    const local = (await this.store.get(did))?.log;
    // P7.13: an Original first stored from a carried file is marked, so later reads make no resolver
    // request without the caller's opt-in; the import's own read uses only the import's opt-in.
    // The store keeps the mark once the log is committed (a FileStore lists an Original by its directory).
    const marked = carried !== undefined && !local;
    if (marked) this.carriedImports.add(did);
    // Importing a carried file is never an opt-in (P7.13): its own read resolves only on the caller's,
    // whether or not the Original was already held.
    const result = async (status: ImportResult["status"]): Promise<ImportResult> => ({ status, original: await this.read(did, {}, carried ? carried.resolveSigners : undefined) });
    // The store decision runs under the Original's lock, so it never interleaves with a refusal; the
    // verifying read that reports it runs outside the lock (an \`authors\` resolver may call back in).
    const status = await this.exclusive(did, () => this.storeImportLocked(contents, r, from, did, incoming, marked));
    return result(status);
  }

  private async storeImportLocked(
    contents: Pick<EvidenceContents, "log" | "authors" | "bytes">, r: OriginalsReport, from: "package" | "host" | "fetched",
    did: string, incoming: string[], marked: boolean,
  ): Promise<ImportResult["status"]> {
    const result = (status: ImportResult["status"]) => status;
    await this.settleRefused(did);
    const local = (await this.store.get(did))?.log;
    // P5.24, D25: checked again under the lock, so a refusal recorded meanwhile is honoured, over the
    // Original's log and every bundled parent log the verification relied on, held here or not.
    await this.noWithheldPins(contents.log);
    await this.noWithheldParents((contents as { parents?: Array<{ did: string; log: string }> }).parents ?? []);
    // D25: a copy whose only difference is entries a refusal withholds brings nothing new.
    const withheld = await this.withheldVersions(did);
    const cutAt = incoming.findIndex((id) => withheld.has(id));
    if (local && cutAt >= 0) {
      const have = versionIds(local);
      const kept = incoming.slice(0, cutAt);
      if (kept.length <= have.length && kept.every((id, i) => have[i] === id)) {
        await this.keepBytes(contents, local);
        return result(kept.length === have.length ? "already-current" : "kept-newer-local");
      }
    }
    if (local) {
      const have = versionIds(local);
      const sharesPrefix = (a: string[], b: string[]) => a.every((id, i) => b[i] === id);
      // Nothing new to store but content: keep supplied bytes the held log names, each matching its digest (P7.3).
      if (incoming.length <= have.length && sharesPrefix(incoming, have)) {
        await this.keepBytes(contents, local);
        return result(incoming.length === have.length ? "already-current" : "kept-newer-local");
      }
      if (!sharesPrefix(have, incoming)) {
        await this.keepEvidence(contents, r, from);
        await this.store.putBranch(did, contents.log);
        return result("conflict");
      }
    }
    // A refused candidate is never history (P6.8): a log carrying one is kept as a branch, a fork (P6.6).
    // A stale-parent record of a version that is already local history keeps another copy's bytes only;
    // it does not make a log extending that history a fork (P6.8).
    const localIds = new Set(local ? versionIds(local) : []);
    const refused = new Set((await this.store.getRefused(did))
      .filter((r) => r.historicalAuthorityReason !== undefined || !localIds.has(refusedVersionId(r)))
      .map(refusedVersionId));
    // Exact refused bytes are never history, even for a version another copy of which is (P6.8).
    const records = await this.store.getRefused(did);
    // Compared in canonical (JCS) form: a re-encoding of the refused bytes is the same signed entry (P14.2).
    const refusedLines = new Set(records.flatMap((r) => [r.entry, ...(r.copies ?? [])]).map(canonicalLine));
    const localLines = new Set((local ? lines(local) : []).map(canonicalLine));
    const carriesRefusedCopy = lines(contents.log).map(canonicalLine).some((line) => refusedLines.has(line) && !localLines.has(line));
    if (carriesRefusedCopy || incoming.some((id) => refused.has(id))) {
      await this.keepEvidence(contents, r, from);
      await this.store.putBranch(did, contents.log);
      return result("conflict");
    }
    await this.keepEvidence(contents, r, from);
    await this.store.commit(did, { expectedHead: headOf(local), log: contents.log });
    // A refusal recorded meanwhile, here or by another SDK on this store, is settled at once (D25).
    await this.settleRefused(did);
    if (marked) await this.store.putCarriedImport?.(did);
    return result("imported");
  }

  /**
   * Every resource version the imported log introduces, not only those up to
   * the manifest's checkpoint, is in the package, matching, or already held
   * here, matching (P4.3, P7.4): the whole log is stored, so a manifest that
   * names an earlier or unknown checkpoint cannot narrow the check.
   */
  private async requireHeld(contents: EvidenceContents, r: OriginalsReport): Promise<void> {
    const versions = logResourceVersions(contents.log);
    const supplied = (digest: string) => (Object.prototype.hasOwnProperty.call(contents.bytes, digest) ? contents.bytes[digest] : undefined);
    const mismatched = versions.filter((v) => {
      const data = supplied(v.digest);
      return data !== undefined && !(data.length === v.size && resourceDigest(data) === v.digest);
    });
    if (mismatched.length > 0) {
      sdkError("invalid-evidence", "RESOURCE_DIGEST_MISMATCH", `the packaged bytes of version ${mismatched[0].version} do not match its digest`, { report: r });
    }
    const missing: Array<{ version: number; digest: string; versionId: string }> = [];
    for (const v of versions) {
      if (supplied(v.digest) !== undefined) continue;
      const held = await this.resourceBytes(v.digest);
      if (!held) missing.push({ version: v.version, digest: v.digest, versionId: v.versionId });
      // Held bytes are held to the signed descriptor as supplied bytes are: digest and size (P4.3).
      else if (held.length !== v.size) {
        sdkError("invalid-evidence", "RESOURCE_DIGEST_MISMATCH", `the held bytes of version ${v.version} are ${held.length} bytes; its descriptor says ${v.size}`, { report: r });
      }
    }
    if (missing.length > 0) {
      sdkError("unavailable-bytes", "RESOURCES_NOT_HELD", `the package leaves out ${missing.length} resource version(s) this store does not hold, starting with version ${missing[0].version}`, { missing, report: r });
    }
  }

  /** Store supplied bytes that `log` names, each only under its own digest. */
  private async keepBytes(contents: Pick<EvidenceContents, "bytes">, log: string): Promise<void> {
    const named = new Set(digestsOf(log));
    for (const [digest, bytes] of Object.entries(contents.bytes)) {
      if (named.has(digest) && resourceDigest(bytes) === digest) await this.store.putResource(digest, bytes);
    }
  }

  private async keepEvidence(contents: Pick<EvidenceContents, "authors" | "bytes">, report: OriginalsReport, from: "package" | "host" | "fetched"): Promise<void> {
    for (const [digest, bytes] of Object.entries(contents.bytes)) {
      const checked = await checkedBytes(bytes, digest);
      if (checked) await this.store.putResource(digest, checked);
    }
    for (const evidence of contents.authors) {
      const history = await verifyAuthorHistory(evidence, { now: this.clock() });
      const latest = history.versions[history.versions.length - 1]?.versionId;
      // Kept with when and where it was obtained, which later reports state (P7.10).
      if (latest !== undefined && report.retain.authors[evidence.did] === latest) {
        await this.store.putAuthorEvidence(this.obtained({ did: evidence.did, log: evidence.log, ...(evidence.witness !== undefined ? { witness: evidence.witness } : {}) }, from));
      }
    }
  }

  // ---------------------------------------------------------------- carried logs

  /**
   * The accepted checkpoint a carried file is written for, its entries from
   * genesis, and its version's bytes (P7.15). A draft, a pending or refused
   * candidate, or anything else not committed is not one; nor is an entry from
   * the anchoring entry on unless the anchor shows it accepted (P9.12): pass
   * `bitcoin`, what an adapter read from the anchoring sat.
   */
  private async carriedCheckpoint(did: string, options: CarryOptions): Promise<{ entries: LogEntry[]; version: Uint8Array }> {
    const log = await this.stored(did);
    const ids = versionIds(log);
    const checkpoint = options.checkpoint ?? ids[ids.length - 1];
    const at = ids.indexOf(checkpoint);
    if (at < 0) sdkError("invalid-evidence", "CARRIER_NOT_ACCEPTED", `${checkpoint} is not a committed checkpoint of ${did}: a carrier is written only for an accepted checkpoint, never a draft (P7.15, P6.3)`);
    const view = await this.get(did, { checkpoint, ...(options.bitcoin ? { bitcoin: options.bitcoin } : {}) });
    if (!view.validAsOf) sdkError("invalid-evidence", "CARRIER_NOT_ACCEPTED", `${checkpoint} does not verify, so it is not an accepted checkpoint (P7.15)`, { report: view.report });
    const entries = lines(log).slice(0, at + 1).map((line) => parseJson(line) as unknown as LogEntry);
    const k = anchoringIndex(entries);
    if (k >= 0) {
      // P7.15, P9.12: after anchoring, only an entry accepted on the anchor is an accepted checkpoint.
      const a = view.report.anchoring;
      const accepted = a?.status === "anchored" ? [a.anchor!.versionId, ...a.accepted.map((p) => p.versionId)] : [];
      if (!accepted.includes(checkpoint)) {
        sdkError("invalid-evidence", "CARRIER_NOT_ACCEPTED", `${checkpoint} is at or after the anchoring entry and not accepted on the anchor${options.bitcoin ? "" : " (no Bitcoin evidence was given)"} (P7.15, P9.12)`, { report: view.report });
      }
    }
    const state = entries[entries.length - 1].state as unknown as EntryState;
    const version = await this.resourceBytes(state.asset.resource.digest);
    if (!version) sdkError("unavailable-bytes", "RESOURCE_NOT_HELD", `this store does not hold the bytes of the version ${checkpoint} names`);
    return { entries, version };
  }

  /**
   * What a carried file of `did` at the head, or an exact checkpoint, would
   * disclose (P7.15): the whole history, every earlier name and metadata, the
   * signers' DIDs, and for a JSON carrier that the document's data gains a
   * member. Show it to the user, then pass it to `carry`.
   */
  async carriedDisclosure(did: string, options?: CarryOptions): Promise<CarriedDisclosure> {
    options = optionsObject(options, ["checkpoint", "bitcoin"], "carry options");
    const { entries } = await this.carriedCheckpoint(did, options);
    await this.notWithheldExport(did, entries);
    return carriedDisclosure(entries);
  }

  /**
   * Write a carried file (P7.11, P7.15): the version the checkpoint names,
   * with the log from genesis through it in the carrier its media type has.
   * `disclosed` is the disclosure the user was shown (`carriedDisclosure`).
   * Refused for a checkpoint that is not accepted, a media type with no
   * carrier, or a version the carrier cannot be added to (P14.16, P14.17); the
   * log is then offered separately, as `committedLog`. Nothing is signed, and
   * the Original does not change (P7.16).
   */
  async carry(did: string, options: CarryOptions & { disclosed: CarriedDisclosure }): Promise<CarriedFile> {
    options = optionsObject(options, ["checkpoint", "bitcoin", "disclosed"], "carry options");
    const { entries, version } = await this.carriedCheckpoint(did, options);
    const bytes = await writeCarriedFile(version, entries, { disclosed: options.disclosed });
    // D25: refused while this was written (another call's answer meanwhile): never exported.
    await this.notWithheldExport(did, entries);
    const disclosure = carriedDisclosure(entries);
    return { kind: "carried-file", bytes, original: disclosure.original, checkpoint: disclosure.checkpoint, mediaType: disclosure.mediaType, carrier: disclosure.carrier, disclosure };
  }

  /** Read a carried file with this store's retained evidence, resolving signer DIDs only on `resolveSigners` (P7.13). */
  private async carriedRead(file: Uint8Array, options: ReadCarriedOptions): Promise<{ report: CarriedFileReport; authors: AuthorDidEvidence[] }> {
    const source = this.options.authors;
    // A configured list and this store's retained evidence make no request (P7.13).
    const given = async (did: string): Promise<AuthorDidEvidence[]> => {
      const listed = Array.isArray(source) ? source.find((a) => a.did === did) : undefined;
      const kept = await this.store.getAuthorEvidence(did);
      return [...(listed ? [{ ...listed, source: listed.source ?? ("supplied" as const) }] : []), ...(kept ? [{ ...kept, source: "retained" as const }] : [])];
    };
    const choose = async (candidates: AuthorDidEvidence[]) => newestEvidence(await Promise.all(candidates.map((c) => this.held(c))))?.chosen;
    const text = carriedLogText(file, options.hint);
    const authors: AuthorDidEvidence[] = [];
    for (const did of text ? signerDidsOf(text) : []) {
      const chosen = await choose(await given(did));
      if (chosen) authors.push(chosen);
    }
    const used = [...authors];
    // Only on the caller's opt-in is the configured source asked (P7.13, P8.5).
    const resolveSigners =
      options.resolveSigners === true && typeof source === "function"
        ? async (did: string) => {
            const fetched = await source(did);
            const chosen = fetched ? await choose([this.obtained(fetched, "fetched")]) : undefined;
            if (chosen) used.push(chosen);
            return chosen;
          }
        : undefined;
    const report = await readCarriedFile(file, {
      ...(options.hint !== undefined ? { hint: options.hint } : {}),
      authors,
      ...(resolveSigners ? { resolveSigners } : {}),
      ...(options.bitcoin ? { bitcoin: options.bitcoin } : {}),
      ...(text ? await this.comparisons(text) : {}),
      now: this.clock(),
    });
    // Asked for, even when nothing was resolvable: the report says the caller opted in.
    if (options.resolveSigners === true) report.signers.requested = true;
    return { report, authors: used };
  }

  /**
   * Read a carried file (P7.12-P7.14): the carrier removed exactly, checked
   * against the last entry's media type, the remaining bytes against its
   * descriptor, and the log verified. No DID is resolved unless
   * `resolveSigners` is true; until signer histories are had the proofs are
   * unchecked and nothing is verified (P7.13). A carried file is never an
   * evidence package and makes no claim to be complete (P7.11).
   */
  async readCarried(file: Uint8Array, options?: ReadCarriedOptions): Promise<CarriedFileReport> {
    options = optionsObject(options, ["resolveSigners", "bitcoin", "hint"], "readCarried options");
    return (await this.carriedRead(file, options)).report;
  }

  /**
   * Import a carried file's log and version (P7.14, P7.5): only a log that
   * verifies to its last entry. It never replaces newer local history
   * (`kept-newer-local`), and a different branch is kept beside the local one
   * and reported as a conflict. The version's bytes are kept when they are
   * that version. Importing signs nothing (P7.16). Importing is not an
   * opt-in to resolve: an offline import stays offline, and later reads of
   * an Original it first stored make no resolver request unless the caller
   * opts in again (`get(did, { resolveSigners: true })`; P7.13).
   */
  async importCarried(file: Uint8Array, options?: ImportCarriedOptions): Promise<ImportResult> {
    options = optionsObject(options, ["resolveSigners", "bitcoin", "original", "hint"], "importCarried options");
    const { report: c, authors } = await this.carriedRead(file, options);
    const r = c.report;
    // As for a package (P7.5): the log verifies to its own last entry. A fork with local history
    // leaves it unverified as a whole, and is kept as a branch below, never dropped.
    const verifies = r !== null && r.original !== null && r.history.status === "valid" && r.authorBinding.status === "valid" && r.identityEvidence.status === "complete" && r.head === c.checkpoint;
    if (!verifies || c.anchoring.status === "bitcoin-unread") {
      sdkError("invalid-evidence", "IMPORT_REJECTED", "the carried log does not verify to its last entry", { carried: c });
    }
    if (options.original !== undefined && r.original !== options.original) {
      sdkError("invalid-evidence", "IMPORT_REJECTED", `the carried log is for ${r.original}, not ${options.original}`, { carried: c });
    }
    const log = carriedLogText(file, options.hint);
    if (log === undefined) sdkError("invalid-evidence", "IMPORT_REJECTED", "the file has no carried log", { carried: c });
    // The log is imported on its own result; the bytes only when they are its version (P7.12).
    const bytes: Record<string, Uint8Array> = c.verified.version && c.descriptor && c.version ? { [c.descriptor.digest]: c.version } : {};
    const evidence = authors.filter((a) => a.log !== undefined).map(({ did, log: l, witness }) => ({ did, log: l, ...(witness !== undefined ? { witness } : {}) }));
    return this.storeImport({ log, authors: evidence, bytes }, r, "fetched", { resolveSigners: options.resolveSigners === true });
  }
}

