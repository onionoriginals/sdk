/**
 * The verification report (P7.17–P7.23, P14.25), as data. Every member and
 * label here is PROVISIONAL (21 November 2026) with P14.25.
 */
import { resourceDigest } from "./log.js";
import type { BitcoinNetwork } from "./state.js";

// ---------------------------------------------------------------------------
// Evidence set (P7.17)

export interface Tip {
  height: number;
  hash: string;
}

/** One inscription as an index reported it at the evidence set's tip (P9.31). */
export interface InscriptionRead {
  id: string;
  /** The sat the index reports it on, in decimal. */
  sat: string;
  height: number;
  txIndex: number;
  inscriptionIndex: number;
  /** 0 while unconfirmed (P9.5). */
  confirmations: number;
  /** The ord envelope, from OP_FALSE OP_IF to OP_ENDIF (P14.12). Empty when `unread`. */
  envelope: Uint8Array;
  /**
   * The index lists the inscription but the verifier did not read its envelope or
   * metadata. On a did:btco signer's sat the DID's history ends before it (P5.13);
   * on an anchoring sat it is missing evidence (P9.17).
   */
  unread?: boolean;
  /** The metaprotocol the index reports, when it reports one; checked against the envelope. */
  metaprotocol?: string | null;
  /** The content type the index reports, when it reports one; checked against the envelope. */
  contentType?: string | null;
}

/** The current output reported by a sat index, not evidence of spending authority. */
export interface SatReadHolder {
  address: string | null;
  outpoint: string;
}

/** Canonical Bitcoin txid:vout; a vout names a uint32 transaction output index. */
export function isOutputOutpoint(value: unknown): value is string {
  if (typeof value !== "string") return false;
  const match = /^([0-9a-f]{64}):(0|[1-9][0-9]{0,9})$/.exec(value);
  return match?.[0] === value && match[1] !== "0".repeat(64) && Number(match[2]) <= 0xffffffff;
}

/** Everything one index read for one sat at the tip (P9.31). */
export interface SatRead {
  /** The did:btco DID of the sat. */
  sat: string;
  /** Which index made the read (P9.11). */
  index: string;
  /** True when this is the sat's complete inscription list at the tip (P9.35). */
  complete: boolean;
  inscriptions: InscriptionRead[];
  /** An explicit read tip, when known. Without it the caller supplies the evidence set’s tip context. */
  tip?: Tip;
  /** Output observed at the read tip; null means no output was observed. */
  holder?: SatReadHolder | null;
}

export type EvidenceInput = (
  | { kind: "log"; source: string; bytes: Uint8Array }
  | { kind: "package"; source: string; bytes: Uint8Array }
  | { kind: "signer-history"; source: string; bytes: Uint8Array; did?: string; witness?: Uint8Array }
  | { kind: "resource"; source: string; bytes: Uint8Array }
  /** One inscription's envelope; `source` is `index:<inscription id>`. The sat reads carry the placement. */
  | { kind: "inscription"; source: string; bytes: Uint8Array }
  /** A raw transaction's bytes, as a block explorer serves them (prior-format fixture). */
  | { kind: "transaction"; source: string; bytes: Uint8Array }
  /** An index read of one sat at the tip, as JSON `{network, sat, tip, inscriptions, holder?}` (P9.31). */
  | { kind: "sat-read"; source: string; bytes: Uint8Array }
) & {
  /** The digest the evidence set states for the input; bytes that do not match it make the input unusable (P7.17). */
  digest?: string;
};

/** Metadata about a signer history in the evidence set: where and when it was obtained (P7.8). */
export interface SignerHistoryNote {
  did: string;
  /** The source of the input that holds it, or `package` for a history inside a supplied package. */
  source: string;
  obtained?: string;
}

export interface EvidenceSet {
  original: string;
  /** A target checkpoint named by the caller (P3.2), or null. */
  checkpoint?: string | null;
  inputs: EvidenceInput[];
  signerHistories?: SignerHistoryNote[];
  network?: BitcoinNetwork | null;
  tip?: Tip | null;
  depth?: number | null;
  /** The sats the index read (P9.18): the anchoring sat and each did:btco signer's. */
  sats?: SatRead[];
  /** An index of Originals inscriptions the verifier trusts, and the block through which it lists every one (P9.16). */
  originalsIndex?: { name: string; through: number } | null;
}

// ---------------------------------------------------------------------------
// Report (P14.25)

export type Outcome = "verified" | "incomplete" | "invalid" | "unsupported";
export interface Axes {
  outcome: Outcome;
  binding: "bound" | "unbound";
  history: "valid" | "limit-exceeded" | "invalid";
  identity: "complete" | "incomplete" | "failed";
  authority: "current" | "historical";
  state: "current" | "valid-as-of" | "historical-checkpoint" | "conflict" | "none";
  lifecycle: "active" | "deactivated";
  availability: "complete" | "partial" | "none";
  offline: "self-contained" | "needs-external";
  bitcoin: "not-anchored" | "anchored" | "undetermined" | "missing-evidence" | "not-read";
}

export type EntryAuthority = "current-key" | "key-removed-since" | "did-deactivated-since";
export type Ordering = "claimed" | "existed-by-block" | "chain-ordered";

export type EntryLabel =
  | { versionId: string; status: "accepted"; authority: EntryAuthority; endorsed: boolean; ordering: Ordering; block?: number }
  | { versionId: string; status: "rejected"; rule: string }
  | { versionId: string; status: "unchecked" | "unverifiable" | "waiting" | "ignored" | "conflicting" };

export interface SignerLabel {
  did: string;
  role: "author" | "editor";
  latestVersionId: string;
  source: string;
  obtained?: string | null;
  freshness: "established" | "not-established";
}

// ---------------------------------------------------------------------------
// Diagnostics and change records (P14.25, originals-spec 0c859c0)

/** P14.25's closed list of diagnostic codes, in report order. */
export const DIAGNOSTIC_CODES = [
  "target-missing", "resource-missing", "resource-mismatch", "signer-history-missing", "signer-version-missing",
  "proof-unchecked", "entry-rejected", "anchoring-sat-not-read", "signer-sat-not-read",
  "inscription-unverifiable", "publication-waiting", "input-unusable", "insufficient-depth", "signer-sat-with-holder",
] as const;
export type DiagnosticCode = (typeof DIAGNOSTIC_CODES)[number];

/** The codes that make `offline` `needs-external` (P7.21). */
export const DEPENDENCY_CODES: ReadonlySet<DiagnosticCode> = new Set(["resource-missing", "resource-mismatch", "signer-history-missing", "signer-version-missing", "anchoring-sat-not-read", "signer-sat-not-read"]);

export interface Diagnostic {
  code: DiagnosticCode;
  /**
   * The rule P14.25 fixes for the code: target-missing P3.2, the resource codes P7.4,
   * signer-history-missing P5.6, signer-version-missing P7.8, proof-unchecked P7.19, entry-rejected the
   * failing rule, anchoring-sat-not-read P7.14 (not read at all), P9.17 (read, not in full) or P9.10 (the
   * indexes disagree), signer-sat-not-read P9.35, inscription-unverifiable P9.15, publication-waiting
   * P9.36, input-unusable P7.17, insufficient-depth P7.22, signer-sat-with-holder P5.13.
   */
  rule: string;
  item: { kind: "resource" | "signer" | "entry" | "sat" | "inscription" | "input"; id: string; versionId?: string };
  /** Text for people; not compared (P14.25). */
  reason: string;
}

const cmp = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);

/** One diagnostic per code and item, ordered by code, then item id and versionId in code-point order (P14.25). */
export function sortDiagnostics(ds: Diagnostic[]): Diagnostic[] {
  const seen = new Set<string>();
  const unique = ds.filter((d) => {
    const k = `${d.code}\u0000${d.item.id}\u0000${d.item.versionId ?? ""}`;
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  });
  return unique.sort((a, b) => DIAGNOSTIC_CODES.indexOf(a.code) - DIAGNOSTIC_CODES.indexOf(b.code) || cmp(a.item.id, b.item.id) || cmp(a.item.versionId ?? "", b.item.versionId ?? ""));
}

/** P7.21: `offline` is derived from the diagnostics, never declared. */
export const offlineFrom = (ds: readonly Diagnostic[]): "self-contained" | "needs-external" => (ds.some((d) => DEPENDENCY_CODES.has(d.code)) ? "needs-external" : "self-contained");

/** P14.25: two reports are the same when their JCS forms are equal, ignoring each diagnostic's reason. */
export function sameReport(a: Report, b: Report): boolean {
  const strip = (r: Report) => JSON.stringify(canonical({ ...r, diagnostics: (r.diagnostics ?? []).map(({ reason: _r, ...d }) => d) }));
  return strip(a) === strip(b);
}

function canonical(v: unknown): unknown {
  if (Array.isArray(v)) return v.map(canonical);
  if (v && typeof v === "object") return Object.fromEntries(Object.keys(v).sort().map((k) => [k, canonical((v as Record<string, unknown>)[k])]));
  return v;
}

export interface ReportInput {
  kind: string;
  source: string;
  digest: string;
}

export type MissingAnchorEvidence =
  | { kind: "signer"; id: string; versionId?: string }
  | { kind: "sat"; id: string };

export interface UndecidedEarlierAnchor {
  inscription: string;
  sat: string;
  missing: MissingAnchorEvidence[];
}

export interface Report {
  type: "OriginalsVerificationReport";
  profile: string;
  original: string | null;
  checkpoint: string | null;
  evidence: { inputs: ReportInput[]; network: BitcoinNetwork | null; tip: Tip | null; depth: number | null };
  axes: Axes | { outcome: "unsupported" };
  entries: EntryLabel[];
  signers: SignerLabel[];
  diagnostics: Diagnostic[];
  bitcoin?: {
    sat: string;
    holder: { address: string | null; outpoint: string | null; uniqueness: "provisional" | { "established-through": number } };
    conflictingAnchors: Array<{ sat: string; inscription: string }>;
    undecidedEarlierAnchors: UndecidedEarlierAnchor[];
    unverifiable: Array<{ inscription: string; did: string; versionId: string }>;
    waiting: Array<{ inscription: string; waitsOn: string }>;
  };
  /** Set only on a writer's local-copy check (P9.18), which is never a report for anyone else; P14.25 has no such member. */
  reason?: string;
}

/** P14.25: a report's `evidence.inputs`, each `{kind, source, digest}` with the input's bytes in P14.7's encoding. */
export function reportInputs(evidence: EvidenceSet): ReportInput[] {
  return evidence.inputs.map((i) => ({ kind: i.kind, source: i.source, digest: resourceDigest(i.bytes) }));
}

/** P7.18: the outcome follows from the other axes. */
export function outcomeOf(a: Omit<Axes, "outcome">): Outcome {
  if (a.history === "invalid" || a.binding === "unbound" || a.identity === "failed") return "invalid";
  if (a.identity === "incomplete" || a.bitcoin === "missing-evidence" || a.bitcoin === "undetermined") return "incomplete";
  return "verified";
}

/** P7.22: the default acceptance check. */
export function defaultCheck(report: Report): boolean {
  return defaultCheckAxes(report.axes);
}

function defaultCheckAxes(axes: Report["axes"]): boolean {
  const a = axes as Axes;
  return a.outcome === "verified" && a.history === "valid" && a.authority === "current" && (a.state === "current" || a.state === "valid-as-of");
}

/**
 * P7.22: the transfer check, for a buyer or recipient of the anchoring sat: the default check,
 * anchored, nothing unverifiable or waiting, no conflicting anchor, and no `insufficient-depth`
 * diagnostic (every publication the head depends on has the transfer depth, P14.13). It is a
 * check on the Original's publication history only, never on the transaction that last moved the
 * sat: the holder follows the adapter's confirmation policy (P9.11, P9.5), and an application that
 * needs that transfer settled checks its depth separately (originals-spec 227bd2c, T7-074).
 */
export function transferCheck(report: Report): boolean {
  const a = report.axes as Axes;
  return defaultCheck(report) && a.bitcoin === "anchored" && !!report.bitcoin &&
    report.bitcoin.unverifiable.length === 0 && report.bitcoin.waiting.length === 0 && report.bitcoin.conflictingAnchors.length === 0 &&
    Array.isArray(report.bitcoin.undecidedEarlierAnchors) && report.bitcoin.undecidedEarlierAnchors.length === 0 &&
    !report.diagnostics.some((d) => d.code === "insufficient-depth");
}

/** SDK-layer result, not a member of the P14.25 report. */
export type BuyerTransferResult =
  | { status: "passes" | "fails" }
  | { status: "unavailable"; reason: "reverify-report" | "classification-budget-exhausted" };

export function buyerTransferResult(report: Report): BuyerTransferResult {
  if (report.bitcoin && !Array.isArray(report.bitcoin.undecidedEarlierAnchors)) {
    return { status: "unavailable", reason: "reverify-report" };
  }
  return { status: transferCheck(report) ? "passes" : "fails" };
}

/** Purchase API wrapper. The unavailable branch contains no partial report or P14.25 fields. */
export type BuyerVerificationResult =
  | { status: "available"; report: Report; defaultPassed: boolean }
  | { status: "unavailable"; reason: "classification-budget-exhausted"; defaultPassed: boolean };

export function verifiedBuyerReport(report: Report): BuyerVerificationResult {
  return { status: "available", report, defaultPassed: defaultCheck(report) };
}

export function unavailableBuyerReport(axes: Report["axes"]): BuyerVerificationResult {
  return { status: "unavailable", reason: "classification-budget-exhausted", defaultPassed: defaultCheckAxes(axes) };
}

/** Report-only callers fail explicitly rather than getting partial data with a conforming type. */
export class BuyerVerificationUnavailableError extends Error {
  constructor(readonly result: Extract<BuyerVerificationResult, { status: "unavailable" }>) {
    super("Buyer evidence classification did not complete; use the explicit unavailable result.");
    this.name = "BuyerVerificationUnavailableError";
  }
}

export function requireVerificationReport(result: BuyerVerificationResult): Report {
  if (result.status === "unavailable") throw new BuyerVerificationUnavailableError(result);
  return result.report;
}

const AXIS_VALUES: Record<keyof Axes, readonly string[]> = {
  outcome: ["verified", "incomplete", "invalid", "unsupported"],
  binding: ["bound", "unbound"],
  history: ["valid", "limit-exceeded", "invalid"],
  identity: ["complete", "incomplete", "failed"],
  authority: ["current", "historical"],
  state: ["current", "valid-as-of", "historical-checkpoint", "conflict", "none"],
  lifecycle: ["active", "deactivated"],
  availability: ["complete", "partial", "none"],
  offline: ["self-contained", "needs-external"],
  bitcoin: ["not-anchored", "anchored", "undetermined", "missing-evidence", "not-read"],
};

/** P7.18, P7.23 (T7-048): every applicable axis present, each from its closed list. */
export function checkAxes(axes: Record<string, unknown>): string[] {
  const problems: string[] = [];
  if (axes.outcome === "unsupported") return Object.keys(axes).length === 1 ? [] : ["an unsupported report carries the outcome only (P14.25)"];
  for (const [axis, values] of Object.entries(AXIS_VALUES)) {
    if (!(axis in axes)) problems.push(`axis ${axis} is missing`);
    else if (!values.includes(axes[axis] as string)) problems.push(`axis ${axis} has value ${JSON.stringify(axes[axis])} outside its list`);
  }
  for (const k of Object.keys(axes)) if (!(k in AXIS_VALUES)) problems.push(`${k} is not an axis`);
  return problems;
}
