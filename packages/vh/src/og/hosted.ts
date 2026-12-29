/**
 * Hosting a did:og (P6.7, P7.20, P3.6, P9.7, P14.11): a shared host's atomic
 * save, the did:webvh alias check in both directions, and the files and
 * headers a host serves under the alias.
 */
import { OriginalsError } from "../errors.js";
import { isJsonObject, parseJsonLines, type JsonValue } from "../json/index.js";
import { verifyLog } from "../log/index.js";
import { didWebvh, didWebvhLogUrl, parseDidWebvh } from "../webvh/index.js";
import { checkChainLink, parseLogFile, resourceDigest, type OgEntry } from "./log.js";
import { buildPackage, type MissingItem } from "./package.js";
import type { EvidenceSet, Report } from "./report.js";
import { OG_LIMITS, OgRuleError } from "./rules.js";
import { verifySignerLog } from "./signers.js";
import { identityKey, stateOf } from "./state.js";
import { verifyOriginal } from "./verify.js";

// ---------------------------------------------------------------------------
// Shared-host saves (P6.7)

/** A submission (section 14, "Shared-host saves"): `entry` is the exact line. The spec needs no particular transport; this is its guide. */
export interface Submission {
  original: string;
  entry: string;
  /** New resource bytes the entry introduces. */
  resources: Array<{ digest: string; bytes: Uint8Array }>;
  /** Signer DID logs the host may need to check the entry. */
  identities: Array<{ did: string; log: string }>;
}

export type SaveResponse =
  | { result: "accepted"; checkpoint: string; head: string }
  | { result: "already-accepted"; checkpoint: string; head: string }
  | { result: "stale-parent"; head: string }
  /**
   * P6.7: a submission whose parent is the head but which does not verify, with the rule it fails (T6-029).
   * One that verifies but has only historical authority is refused under P6.7 itself, and `reason` is then
   * exactly `key-removed-since` or `did-deactivated-since` (T6-031, T6-033).
   */
  | { result: "rejected"; rule: string; reason: string };

/**
 * What a host keeps for each Original. Writes must be durable before they resolve (P6.2). One `SharedHost`
 * owns a store: the head and the signer logs are compared and written under its lock, in one process.
 */
export interface HostStore {
  /** The accepted log, exactly as stored (signed lines, never re-serialised). */
  readLog(original: string): Promise<string | undefined>;
  /** Append one line durably, after the head was compared (the caller holds the Original's lock). */
  appendLine(original: string, line: string): Promise<void>;
  /** Create the log with its genesis line. */
  createLog(original: string, line: string): Promise<void>;
  putResource(original: string, digest: string, bytes: Uint8Array): Promise<void>;
  getResource(original: string, digest: string): Promise<Uint8Array | undefined>;
  /**
   * The log this host verified and relies on for one signer of one Original (P6.7). `signer` is the signer's
   * identity (P5.14). Only `SharedHost` writes it, and nothing a submission names may reach it another way.
   */
  putSignerLog(original: string, signer: string, log: string): Promise<void>;
  getSignerLog(original: string, signer: string): Promise<string | undefined>;
  /**
   * A signer log by its DID, for the whole host. Versions before `putSignerLog` kept what submissions supplied
   * here, unchecked, so it is verified again and used only for an Original that holds no log for that signer.
   */
  putIdentity(did: string, log: string): Promise<void>;
  getIdentity(did: string): Promise<string | undefined>;
}

/** An in-memory store, for tests and for a host that keeps its own durability. */
export function memoryHostStore(): HostStore & { logs: Map<string, string> } {
  const logs = new Map<string, string>();
  const resources = new Map<string, Uint8Array>();
  const identities = new Map<string, string>();
  const signers = new Map<string, string>();
  return {
    logs,
    readLog: (o) => Promise.resolve(logs.get(o)),
    appendLine: (o, l) => (logs.set(o, (logs.get(o) ?? "") + l), Promise.resolve()),
    createLog: (o, l) => (logs.set(o, l), Promise.resolve()),
    putResource: (o, d, b) => (resources.set(`${o} ${d}`, b), Promise.resolve()),
    getResource: (o, d) => Promise.resolve(resources.get(`${o} ${d}`)),
    putSignerLog: (o, i, l) => (signers.set(JSON.stringify([o, i]), l), Promise.resolve()),
    getSignerLog: (o, i) => Promise.resolve(signers.get(JSON.stringify([o, i]))),
    putIdentity: (d, l) => (identities.set(d, l), Promise.resolve()),
    getIdentity: (d) => Promise.resolve(identities.get(d)),
  };
}

const enc = new TextEncoder();

/** Proofs one entry of a signer's log may carry. One is enough to verify it; this bounds the work anyone can ask for. PROVISIONAL. */
const SIGNER_LOG_PROOFS = 8;

/**
 * A shared host (P6.7). Per Original, one step at a time: a byte-identical
 * resubmission returns its checkpoint and the head; otherwise the entry is
 * accepted only if its parent is the head and it verifies against that head
 * (history, signer binding and grants; freshness is not required), and it is
 * stored durably before the head moves. An entry whose key its signer has since
 * removed, or whose signer or author DID has since been deactivated, is refused.
 * A host never re-signs, rebases or changes a submission, and never publishes a
 * refused one.
 */
export class SharedHost {
  private readonly locks = new Map<string, Promise<unknown>>();
  constructor(private readonly store: HostStore) {}

  submit(s: Submission): Promise<SaveResponse> {
    const prior = this.locks.get(s.original) ?? Promise.resolve();
    const run = prior.then(() => this.step(s), () => this.step(s));
    this.locks.set(s.original, run.catch(() => undefined));
    return run;
  }

  private async step(s: Submission): Promise<SaveResponse> {
    if (!s.entry.endsWith("\n") || s.entry.indexOf("\n") !== s.entry.length - 1) return { result: "rejected", rule: "P14.2", reason: "a submission is exactly one log line" };
    const parsed = parseLogFile(s.entry);
    if (parsed.failure) return { result: "rejected", rule: ruleOf(parsed.failure.error), reason: parsed.failure.error.message };
    const entry = parsed.values[0] as OgEntry;
    const log = (await this.store.readLog(s.original)) ?? "";
    const lines = log ? log.slice(0, -1).split("\n") : [];
    const entries = lines.map((l) => JSON.parse(l) as OgEntry);
    const headId = entries.length ? entries[entries.length - 1].versionId : null;

    // Byte-identical retry (P6.7, P6.4): its checkpoint and the current head, no append.
    const known = lines.indexOf(s.entry.slice(0, -1));
    if (known >= 0) return { result: "already-accepted", checkpoint: entries[known].versionId, head: headId! };

    // The parent is the predecessor named by the entry's hash (P14.29), so recompute against the head.
    const isGenesis = typeof entry.versionId === "string" && entry.versionId.startsWith("1-");
    if (isGenesis && entries.length) return { result: "stale-parent", head: headId! };
    if (!isGenesis && !entries.length) return { result: "rejected", rule: "P6.7", reason: "the host holds no log for this Original" };

    const candidate = [...entries, entry];
    // A parent that is not the head: the entry does not chain onto the head, whatever else it is.
    if (!isGenesis && !chainsOnto(entries, entry)) return { result: "stale-parent", head: headId! };

    // What needs no signer log comes first, so that an entry outside its grant costs no work on one.
    const alone = (await this.check(s, log + s.entry, [])).entries?.find((e) => e.versionId === entry.versionId);
    if (!alone || alone.status === "rejected") return { result: "rejected", rule: alone?.rule ?? "P5.6", reason: alone ? "the entry is rejected" : "the entry does not verify against the head" };

    // P6.7: the newest verified log of each signer, from what this Original holds and what is supplied.
    const supplied = suppliedLogs(s);
    const evidence: SignerEvidence[] = [];
    for (const [signer, dids] of signersOf(candidate)) {
      const held = await this.store.getSignerLog(s.original, signer);
      const offered: string[] = [];
      if (held === undefined) for (const did of dids) offered.push((await this.store.getIdentity(did)) ?? "");
      offered.push(supplied.get(signer) ?? "");
      evidence.push({ signer, dids, held, ...(await newestLog(signer, held, offered)) });
    }
    const { answer, verified } = await this.judge(s, entry, entries, log, evidence);

    // Durable before answering (P6.7, P6.2): the signer logs the answer relies on, for a refusal too, then resource bytes, then the line.
    if (verified) for (const e of evidence) if (e.log !== undefined && e.log !== e.held) await this.store.putSignerLog(s.original, e.signer, e.log);
    if (answer.result !== "accepted") return answer;
    for (const r of s.resources) await this.store.putResource(s.original, r.digest, r.bytes);
    if (isGenesis) await this.store.createLog(s.original, s.entry);
    else await this.store.appendLine(s.original, s.entry);
    return answer;
  }

  /** The answer to an entry that chains onto the head, given the signers' logs. `verified` is set when the entry's proof and grant verify against them. */
  private async judge(s: Submission, entry: OgEntry, entries: OgEntry[], log: string, evidence: SignerEvidence[]): Promise<{ answer: SaveResponse; verified: boolean }> {
    const refuse = (rule: string, reason: string, verified: boolean) => ({ answer: { result: "rejected" as const, rule, reason }, verified });
    const report = await this.check(s, log + s.entry, evidence);
    const labels = new Map((report.entries ?? []).map((e) => [e.versionId, e]));
    const label = labels.get(entry.versionId);
    if (!label || label.status !== "accepted") {
      return refuse(label && "rule" in label ? label.rule : "P5.6", label ? `the entry is ${label.status}` : "the entry does not verify against the head", false);
    }
    // P5.6, P6.7: it verifies against the head only if the history before it does, the author's log included.
    if (entries.some((e) => labels.get(e.versionId)?.status !== "accepted")) return refuse("P5.6", "the history before the entry does not verify with the signer logs the host has", false);
    // P6.7, P7.9: a new entry must have current authority. Historical authority is for entries accepted before it was lost.
    if (label.authority !== "current-key") return refuse("P6.7", label.authority, true);
    // P14.13: only the versions up to the limit were checked, so a later key removal could go unseen.
    if (evidence.some((e) => e.overLimit)) return refuse("P14.13", "a signer's log is over the version limit", true);
    // P7.20: an entry extending one that is neither current-key nor endorsed is accepted only if it is a current-key author entry.
    const headId = entries.length ? entries[entries.length - 1].versionId : "";
    const isHistorical = (e: EntryLabel | undefined) => e?.status === "accepted" && e.authority !== "current-key";
    if ("editor" in entry.state && isHistorical(labels.get(headId))) {
      // Its own endorsement by this entry does not count yet: judge it before the entry.
      const before = (await this.check(s, log, evidence)).entries?.find((e) => e.versionId === headId);
      if (before?.status === "accepted" && isHistorical(before) && !before.endorsed) {
        return refuse("P7.20", "only a current-key author entry may extend an entry that is neither current-key nor endorsed", true);
      }
    }
    for (const r of s.resources) {
      if (resourceDigest(r.bytes) !== r.digest) return refuse("P4.3", `resource bytes do not match ${r.digest}`, true);
    }
    return { answer: { result: "accepted", checkpoint: entry.versionId, head: entry.versionId }, verified: true };
  }

  /** Verify `text`, the stored lines byte for byte and any candidate line, against the signers' logs. */
  private check(s: Submission, text: string, evidence: SignerEvidence[]): Promise<Report> {
    const inputs: EvidenceSet["inputs"] = [{ kind: "log", source: "host", bytes: enc.encode(text) }];
    for (const { dids, log } of evidence) if (log !== undefined) for (const did of dids) inputs.push({ kind: "signer-history", source: `host:${did}`, bytes: enc.encode(log), did });
    return verifyOriginal({ original: s.original, inputs });
  }
}

type EntryLabel = NonNullable<Report["entries"]>[number];

/** The log used for one signer in one decision, and whether it was cut at P14.13's version limit. */
interface NewestLog {
  log: string | undefined;
  overLimit: boolean;
}

/** One signer in one decision: its identity (P5.14), the DIDs that name it, the log held, and the log used, which is the one held unless a newer one was offered. */
interface SignerEvidence extends NewestLog {
  signer: string;
  dids: Set<string>;
  held: string | undefined;
}

/** The signers of a log's entries, by identity (P5.14: a did:webvh that moved is still the same signer), with the DIDs that name each. */
function signersOf(entries: OgEntry[]): Map<string, Set<string>> {
  const signers = new Map<string, Set<string>>();
  for (const e of entries) for (const k of ["author", "editor"] as const) {
    const r = isJsonObject(e.state) ? e.state[k] : undefined;
    if (!isJsonObject(r) || typeof r.did !== "string") continue;
    const identity = identityKey(r.did);
    signers.set(identity, (signers.get(identity) ?? new Set()).add(r.did));
  }
  return signers;
}

const linesIn = (log: string) => log.split("\n").length - (log.endsWith("\n") ? 1 : 0);

/** The log with the most entries that a submission supplies for each signer. Only one is verified, to bound the work. The body may come from anyone, so its shape is not trusted. */
function suppliedLogs(s: Submission): Map<string, string> {
  const most = new Map<string, { log: string; lines: number }>();
  for (const i of Array.isArray(s.identities) ? (s.identities as unknown[]) : []) {
    const { did, log } = (typeof i === "object" && i !== null ? i : {}) as { did?: unknown; log?: unknown };
    if (typeof did !== "string" || typeof log !== "string") continue;
    const signer = identityKey(did);
    const lines = linesIn(log);
    const best = most.get(signer);
    if (!best || lines > best.lines || (lines === best.lines && log.length < best.log.length)) most.set(signer, { log, lines });
  }
  return new Map([...most].map(([signer, { log }]) => [signer, log]));
}

/** The version IDs of a log that verifies from its genesis as this signer's own (P5.8, P5.14); undefined for any other. */
async function verifiedVersions(signer: string, log: string): Promise<string[] | undefined> {
  if (log.length > OG_LIMITS.logFileBytes) return undefined;
  try {
    const lines = parseJsonLines(log);
    if (lines.some((l) => isJsonObject(l) && Array.isArray(l.proof) && l.proof.length > SIGNER_LOG_PROOFS)) return undefined;
    const ids = lines.map((l) => (isJsonObject(l) && isJsonObject(l.state) ? l.state.id : undefined));
    const did = ids.find((id): id is string => typeof id === "string" && identityKey(id) === signer);
    if (did === undefined) return undefined;
    const h = await verifySignerLog(did, lines);
    return h.failure || h.versions.length === 0 ? undefined : h.versions.map((v) => v.versionId);
  } catch (error) {
    if (error instanceof OriginalsError) return undefined;
    throw error;
  }
}

/**
 * P6.7: the log a host relies on for a signer. An offered log takes the place of the one held only if it verifies
 * from its genesis and extends it, or is the first to verify; an older or divergent one never does. A held log that
 * does not verify is no evidence (P5.8) and holds no place. Of two logs with the same versions the shorter text is
 * kept, so that a copy padded with repeated proofs or spaces does not stay. A log over P14.13's version limit is cut
 * there, since its first versions verify on their own.
 */
async function newestLog(signer: string, held: string | undefined, offered: string[]): Promise<NewestLog> {
  const others = offered.filter((log) => log !== "" && log !== held);
  let best: NewestLog = { log: held, overLimit: false };
  if (!others.length) return best;
  let base = held === undefined ? undefined : await verifiedVersions(signer, held);
  for (const whole of others) {
    const overLimit = linesIn(whole) > OG_LIMITS.signerVersions;
    const log = overLimit ? `${whole.split("\n", OG_LIMITS.signerVersions).join("\n")}\n` : whole;
    const next = await verifiedVersions(signer, log);
    if (!next || base?.some((id, i) => next[i] !== id)) continue;
    const newer = !base || next.length > base.length;
    if (newer || log.length < best.log!.length) best = { log, overLimit };
    else if (overLimit) best = { ...best, overLimit };
    base = next;
  }
  return best;
}

function chainsOnto(entries: OgEntry[], entry: OgEntry): boolean {
  try {
    checkChainLink(entry, entries.length, entries[entries.length - 1], entries[0].parameters.scid as string);
    return true;
  } catch (error) {
    if (error instanceof OgRuleError && (error.rule === "P14.29" || error.rule === "P14.27")) return false;
    return true; // another failure: let the verifier report it
  }
}

const ruleOf = (e: OriginalsError) => (e.details as { rule?: string } | undefined)?.rule ?? "P14.2";

// ---------------------------------------------------------------------------
// The did:webvh alias (P3.6, P14.11)

export interface AliasCheck {
  alias: string;
  /** The alias log verifies under did:webvh and its latest DID document lists the did:og (P3.6). */
  pointsToOriginal: boolean;
  /** The Original's state at the checkpoint lists the alias (P3.6). */
  listedByOriginal: boolean;
  /** Both directions: only then is it the Original's alias. */
  confirmed: boolean;
  reason?: string;
}

/** P3.6: a did:webvh is an alias only if its document points to the did:og and the asset state lists it. */
export async function checkAlias(aliasLog: string, original: string, checkpointEntry: OgEntry | undefined): Promise<AliasCheck> {
  let entries: JsonValue[];
  try {
    entries = parseJsonLines(aliasLog);
  } catch (error) {
    return { alias: "", pointsToOriginal: false, listedByOriginal: false, confirmed: false, reason: (error as Error).message };
  }
  const verified = await verifyLog(entries, { specialisation: didWebvh, now: 8_640_000_000_000_000 });
  const last = verified.entries[verified.entries.length - 1];
  const alias = typeof last?.entry.state.id === "string" ? last.entry.state.id : "";
  const aka = last?.entry.state.alsoKnownAs;
  const pointsToOriginal = !verified.failure && Array.isArray(aka) && aka.includes(original);
  const listedByOriginal = !!checkpointEntry && stateOf(checkpointEntry).asset.aliases.includes(alias);
  return {
    alias, pointsToOriginal, listedByOriginal, confirmed: pointsToOriginal && listedByOriginal,
    reason: verified.failure ? verified.failure.error.message : !pointsToOriginal ? "the alias's DID document does not list the did:og" : !listedByOriginal ? "the Original's state does not list the alias" : undefined,
  };
}

// ---------------------------------------------------------------------------
// The hosted layout (P14.11) and response headers (P9.7)

/** Media types whose content is active and is served isolated (P9.7). PROVISIONAL list. */
const ACTIVE = new Set(["text/html", "application/xhtml+xml", "image/svg+xml", "application/xml", "text/xml", "text/javascript", "application/javascript"]);
export const isActiveContent = (mediaType: string) => ACTIVE.has(mediaType.toLowerCase());

/** The headers a resource is served with: its signed media type, never sniffed; active content sandboxed (P9.7). */
export function resourceHeaders(mediaType: string): Record<string, string> {
  const h: Record<string, string> = { "Content-Type": mediaType, "X-Content-Type-Options": "nosniff" };
  if (isActiveContent(mediaType)) h["Content-Security-Policy"] = "sandbox; default-src 'none'; style-src 'unsafe-inline'; img-src data:";
  return h;
}

export interface HostedLayout {
  alias: string;
  aliasLog: string;
  packageRoot: string;
  resources: Array<{ url: string; headers: Record<string, string> }>;
}

/** Where a host serves an Original under its alias (P14.11): the alias's did.jsonl, and the package unpacked under `originals/`. */
export function hostedLayout(alias: string, versions: Array<{ digest: string; mediaType: string }>): HostedLayout {
  parseDidWebvh(alias);
  const aliasLog = didWebvhLogUrl(alias);
  const base = aliasLog.slice(0, -"did.jsonl".length);
  return {
    alias,
    aliasLog,
    packageRoot: `${base}originals/`,
    resources: versions.map((v) => ({ url: `${base}originals/resources/${v.digest}`, headers: resourceHeaders(v.mediaType) })),
  };
}

/**
 * The files a host serves under an alias (P14.11): the alias's `did.jsonl`
 * and, under `originals/`, the evidence package unpacked.
 */
export function hostedFiles(input: {
  aliasLog: Uint8Array;
  original: string;
  assetLog: Uint8Array;
  signers: Array<{ did: string; log: Uint8Array }>;
  resources: Record<string, Uint8Array>;
  missing?: MissingItem[];
}): Record<string, Uint8Array> {
  const parsed = parseLogFile(input.assetLog);
  const pkg = buildPackage({
    original: input.original, assetLog: input.assetLog, versionIds: (parsed.values as OgEntry[]).map((e) => e.versionId),
    signers: input.signers, resources: input.resources, missing: input.missing ?? [],
  });
  const files: Record<string, Uint8Array> = { "did.jsonl": input.aliasLog };
  for (const [name, bytes] of Object.entries(pkg.files)) files[`originals/${name}`] = bytes;
  return files;
}
