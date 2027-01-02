/**
 * How to check an Original: part 9. `checkOriginal` works from the evidence it
 * is given and fetches nothing, so the same evidence gives the same result.
 */
import type { JsonObject, JsonValue } from "../json/index.js";
import { chainOrder, World, type BitcoinEvidence, type Claim } from "./bitcoin.js";
import { carrierForm, splitFile, type SplitFile } from "./carried.js";
import { checkEntries, digestOf, isEnd, namedSats, parseSat, readLog, textOf, type Network, type OriginalEntry, type OriginalState, type RawLog } from "./entries.js";
import { longestHistories, notInUse, readWebsiteHistory, type IdentityEvidence, type IdentityHistory, type SignedBy } from "./identity.js";
import { caught, LIMITS } from "./rules.js";

export interface Evidence {
  /** The log to judge. */
  log?: Uint8Array;
  /** Or a file that may carry one. */
  file?: Uint8Array;
  /** Other copies of the log that the reader holds. */
  copies?: readonly Uint8Array[];
  /** Histories of website identities that the reader holds. */
  identities?: readonly HeldIdentity[];
  /** Other files to compare with the log. */
  files?: readonly Uint8Array[];
  /** What was read from Bitcoin, or null when nothing was. */
  bitcoin: BitcoinEvidence | null;
  /** The sat that is for sale, for a buyer's check (9.4). */
  sale?: string | null;
}

/** An identity's log, with where it came from and when, which the report repeats (9.3). */
export interface HeldIdentity extends IdentityEvidence {
  from?: string;
  readAt?: string;
}

export type Result = "verified" | "incomplete" | "invalid" | "unsupported";

export type WarningCode =
  /** 5.3: two branches. */
  | "branches"
  /** 5.3, 6.3: another copy is not `verified`, or is not a log of this Original. */
  | "copy-not-used"
  /** Part 9, step 2: the copy has an entry that has not counted on Bitcoin. */
  | "copy-not-counted"
  /** Part 9, steps 2 and 3: the copy has a fault that does not decide the result. */
  | "copy-fault"
  /** 4.5: two histories of the author's identity disagree. */
  | "histories-disagree"
  /** 8.4: a newer version of the identity has removed a key. Always first. */
  | "key-removed"
  /** 8.5: an earlier claim cannot be checked yet. */
  | "claim-unchecked"
  /** 8.5: through which block other claims were looked for. */
  | "searched"
  | "not-searched"
  /** 8.11: the named sat belongs to another Original. */
  | "sat-taken"
  /** The Original counted on another sat than the one this copy names. */
  | "other-sat"
  | "sat-unread"
  /** 8.6: reading a named sat stopped early. */
  | "sat-stopped"
  | "test-network"
  | "ended"
  | "not-on-bitcoin";

export interface Warning {
  code: WarningCode;
  message: string;
}

/**
 * How a file compares with the log that the result is about (6.2).
 * `not-proven` is no match: say so first, and never show the bytes as a version.
 */
export type FileStatus = "latest" | "older" | "no-match" | "not-proven";

export interface FileReport {
  /** Whether the file ends in a log block. Without one there is nothing to check, and that does not make it fake (6.4). */
  log: boolean;
  status: FileStatus | null;
  /** The newest entry that names the file, when it matches. */
  version: string | null;
  /** The signed media type to show it as, when it matches. */
  mediaType: string | null;
  /** The only bytes to show: those before the log block. */
  shown: Uint8Array;
}

export interface BitcoinReport {
  network: Network;
  sat: string;
  /** The block that was read up to: say "latest as of" it. */
  block: number;
  index: string;
  /** Of the last inscription that counted. */
  confirmations: number;
  holder: string | null;
}

export interface Report {
  /** Null when a file has no log block. */
  result: Result | null;
  reason: string;
  /** The entry that the result applies to. */
  version: string | null;
  /** What that entry says, when the result is `verified` or it counted on Bitcoin. Show its text as plain text. */
  state: OriginalState | null;
  author: { did: string; kind: "website" | "bitcoin" } | null;
  /** The newest version of the author's identity that was used. A key may have been removed since (9.3). */
  identity: { version: string | null; from?: string; readAt?: string };
  /** In the order to show them. */
  warnings: Warning[];
  file: FileReport | null;
  /** One for each of `files`. */
  files: FileStatus[];
  /** Null when nothing counted on Bitcoin. The result is then only for the copy that was given (9.3). */
  bitcoin: BitcoinReport | null;
  /** Whether the buyer's check passed, or null without a sale. */
  buyer: boolean | null;
}

/** A report with the log it is about, for other checks in this module. */
export interface Judged {
  report: Report;
  /** The entries a file is compared with. Empty when there are none. */
  about: readonly OriginalEntry[];
}

interface HeldHistory extends HeldIdentity {
  history: IdentityHistory;
}

export async function checkOriginal(evidence: Evidence): Promise<Report> {
  return (await judgeOriginal(evidence)).report;
}

/** Read the identity histories once. */
export async function holdIdentities(identities: readonly HeldIdentity[]): Promise<HeldHistory[]> {
  return Promise.all(identities.map(async (held) => ({ ...held, history: await readWebsiteHistory(held) })));
}

export async function judgeOriginal(evidence: Evidence): Promise<Judged> {
  const split = evidence.file ? splitFile(evidence.file) : undefined;
  if (split && split.log === undefined) {
    const file: FileReport = { log: false, status: null, version: null, mediaType: null, shown: split.file };
    return { report: { ...blank(evidence), reason: "no log that can be read was found in this file (6.4)", file }, about: [] };
  }
  const held = await holdIdentities(evidence.identities ?? []);
  const judge = new Judge(new World(evidence.bitcoin, held.map((h) => h.history)), held, evidence);
  const judged = judge.run(() => split?.log ?? textOf(evidence.log ?? new Uint8Array()));
  const { report, about } = judged;
  if (split) report.file = { log: true, ...compareSplit(judged, split), shown: split.file };
  report.files = (evidence.files ?? []).map((file) => compareFile(judged, file).status);
  return { report, about };
}

const blank = (evidence: Evidence): Report => ({
  result: null,
  reason: "",
  version: null,
  state: null,
  author: null,
  identity: { version: null },
  warnings: [],
  file: null,
  files: [],
  bitcoin: null,
  buyer: evidence.sale === undefined || evidence.sale === null ? null : false,
});

interface Match {
  status: FileStatus;
  version: string | null;
  mediaType: string | null;
}
const NO_MATCH: Match = { status: "no-match", version: null, mediaType: null };

/** Where each digest stands in a log, so that many files can be compared with a long one. */
const places = new WeakMap<readonly OriginalEntry[], Map<string, number[]>>();
function placesOf(about: readonly OriginalEntry[], digest: string): number[] {
  let found = places.get(about);
  if (!found) {
    places.set(about, (found = new Map<string, number[]>()));
    for (const [i, { state: { resource } }] of about.entries()) {
      const list = found.get(resource.digest);
      if (list) list.push(i);
      else found.set(resource.digest, [i]);
    }
  }
  return found.get(digest) ?? [];
}

/** 6.2: compare a file with the log a result is about. If it ends in a log block, that is taken off first. `digest` is the file's, if it is known. */
export const compareFile = (judged: Judged, file: Uint8Array, digest?: string): Match => compareSplit(judged, splitFile(file), digest);

function compareSplit({ report, about }: Judged, { file, form }: SplitFile, known?: string): Match {
  const digest = form === undefined && known !== undefined ? known : digestOf(file);
  const index = placesOf(about, digest)
    .filter((i) => {
      const { size, mediaType } = about[i].state.resource;
      return size === file.length && (form === undefined || carrierForm(mediaType) === form);
    })
    .pop();
  // What is left can end in another log block, and then it matches nothing.
  if (index === undefined || (form !== undefined && splitFile(file).log !== undefined)) return NO_MATCH;
  if (report.result !== "verified" && !report.bitcoin) return { status: "not-proven", version: null, mediaType: null };
  const { versionId, state } = about[index];
  const last = about[about.length - 1].state.resource;
  // 5.1: an entry that keeps the file adds no version of it.
  const latest = index === about.length - 1 || (form === undefined && last.digest === digest && last.size === file.length);
  return { status: latest ? "latest" : "older", version: versionId, mediaType: state.resource.mediaType };
}

/** One copy, checked alone against everything but Bitcoin (part 9, step 4). */
interface CheckedCopy {
  raw: RawLog;
  result: "verified" | "incomplete" | "invalid";
  reason: string;
  entries: OriginalEntry[];
  signedBy?: SignedBy;
  /** Step 3: a sat it names that could not be read, or where reading stopped early. */
  gap?: string;
}

const firstBtc = (entry: JsonValue | undefined): string | undefined => namedSats([entry ?? null])[0];
const networkOf = (sat: string): Network => parseSat(sat)!.network;

class Judge {
  private readonly warnings: Warning[] = [];

  constructor(
    private readonly world: World,
    private readonly held: readonly HeldHistory[],
    private readonly evidence: Evidence,
  ) {}

  private warn(code: WarningCode, message: string): void {
    if (!this.warnings.some((w) => w.code === code && w.message === message)) this.warnings.push({ code, message });
  }

  private done(result: Result, reason: string, about: readonly OriginalEntry[] = [], more: Partial<Report> = {}): Judged {
    return { report: { ...blank(this.evidence), result, reason, warnings: this.warnings, ...more }, about };
  }

  /** The author and the identity version used, for any log that names one. */
  private who(entry: OriginalEntry | undefined): Pick<Report, "author" | "identity"> {
    const did: unknown = (entry as { state?: { author?: { did?: unknown } } } | undefined)?.state?.author?.did;
    if (typeof did !== "string" || !/^did:(?:btco|webvh):/.test(did)) return { author: null, identity: { version: null } };
    const histories = this.world.histories(did) ?? [];
    const last = (h: IdentityHistory) => h.at(-1)?.versionId ?? "";
    // Of two that are as long, always the same one, in whatever order they were given.
    const [newest] = [...histories].sort((a, b) => b.length - a.length || (last(a) < last(b) ? -1 : 1));
    const kind = did.startsWith("did:btco:") ? "bitcoin" : "website";
    const identity: Report["identity"] = { version: newest?.at(-1)?.versionId ?? null };
    const source = this.held.find((h) => h.history === newest);
    const from = kind === "bitcoin" ? this.world.bitcoin?.index : source?.from;
    if (from !== undefined) identity.from = from;
    if (source?.readAt !== undefined) identity.readAt = source.readAt;
    return { author: { did, kind }, identity };
  }

  /** 4.5: two histories that disagree. */
  private disagree(did: unknown): boolean {
    if (typeof did !== "string" || !did.startsWith("did:webvh:")) return false;
    const apart = longestHistories(this.world.histories(did) ?? []).length > 1;
    if (apart) this.warn("histories-disagree", "two histories of the author's identity disagree (4.5)");
    return apart;
  }

  run(given: () => string): Judged {
    // Step 1.
    let raw: RawLog;
    try {
      raw = readLog(given());
    } catch (error) {
      return this.done("invalid", caught(error).message);
    }
    if (!raw.supported) return this.done("unsupported", "the log uses a method that this reader does not know");

    // Step 2.
    const named = namedSats(raw.entries);
    const claims = this.world.allClaims();
    const winner = this.winner(raw.id, named, claims);
    const searchPassed = this.otherClaims(raw, named, claims, winner);
    if (winner) return this.onBitcoin(winner, raw, named, searchPassed);
    return this.offBitcoin(raw, named);
  }

  /** 8.5 and 8.9: the claim that counted first. A test never competes with a sat on the main network. */
  private winner(id: string, named: readonly string[], claims: readonly Claim[]): Claim | undefined {
    const mine = claims.filter((c) => c.log[0]?.state.id === id);
    const networks = new Set(mine.map((c) => networkOf(c.sat)));
    const network = networks.has("main") ? "main" : [...named].reverse().map(networkOf).find((n) => networks.has(n));
    const pool = network ? mine.filter((c) => networkOf(c.sat) === network) : mine;
    return pool.sort((a, b) => chainOrder(a.counted[0], b.counted[0]))[0];
  }

  /** 8.5 and 8.11: what stands in the way of saying that no other sat claims this Original. */
  private otherClaims(raw: RawLog, named: readonly string[], claims: readonly Claim[], winner: Claim | undefined): boolean {
    const { world } = this;
    const blocked = new Set<string>();
    for (const sat of named.filter((s) => world.isUnread(s))) {
      blocked.add(sat);
      this.warn("sat-unread", `the named sat ${sat} could not be read`);
    }
    for (const { sat, log, stopped } of claims) {
      const unchecked = sat === winner?.sat ? undefined : world.uncheckedClaim(sat, raw.id);
      if (unchecked && (!winner || (networkOf(sat) === networkOf(winner.sat) && chainOrder(unchecked, winner.counted[0]) < 0))) {
        blocked.add(sat);
        this.warn("claim-unchecked", `an earlier claim on ${sat} cannot be checked yet: ${stopped!.why}`);
      }
      if (named.includes(sat) && log.length > 0 && log[0].state.id !== raw.id) this.warn("sat-taken", `${sat} already belongs to another Original, so its number cannot be this one's OG number (8.11)`);
    }
    // 8.1: when the first entry names the sat, no other can ever count.
    if (firstBtc(winner ? (winner.log[0] as unknown as JsonObject) : raw.entries[0]) !== undefined) return true;
    const { bitcoin } = world;
    if (bitcoin?.searched) this.warn("searched", `looked for other claims through block ${bitcoin.tip}`);
    else this.warn("not-searched", "did not look for other claims");
    for (const sat of world.unreadSats.filter((s) => !blocked.has(s))) {
      blocked.add(sat);
      this.warn("sat-unread", `the sat ${sat} could not be read, so a claim there cannot be ruled out`);
    }
    return bitcoin?.searched === true && blocked.size === 0;
  }

  private onBitcoin(claim: Claim, raw: RawLog, named: readonly string[], searchPassed: boolean): Judged {
    const { world } = this;
    const { tip, index, holders } = world.bitcoin!;
    const { log, sat, counted, stopped } = claim;
    const last = log[log.length - 1];
    const { did } = last.state.author;
    const known = new Set(log.map((e) => e.versionId));
    const extra = raw.entries.map((e) => (e as { versionId?: unknown } | null)?.versionId).filter((v) => typeof v !== "string" || !known.has(v));
    if (extra.length > 0) this.warn("copy-not-counted", `the copy has entries that have not counted on Bitcoin: ${extra.map((v) => (typeof v === "string" ? v : "one without a versionId")).join(", ")}`);
    try {
      world.author(checkEntries(raw.entries));
    } catch (error) {
      const { gap, message } = caught(error);
      if (!gap) this.warn("copy-fault", `the copy has a fault: ${message}`);
    }
    if (named.length > 0 && !named.includes(sat)) this.warn("other-sat", `the Original counted on ${sat}, not on ${named[named.length - 1]}`);
    if (networkOf(sat) !== "main") this.warn("test-network", "this is a test, on a test network");
    if (isEnd(last)) this.warn("ended", "the Original was ended");
    this.disagree(did);
    const newest = did.startsWith("did:btco:") ? [world.bitcoinIdentity(did)] : claim.signedBy!.histories;
    const removed = notInUse({ ...claim.signedBy!, histories: newest });
    // 9.4: before any other warning.
    if (removed) this.warnings.unshift({ code: "key-removed", message: `in a newer version of the author's identity: ${removed}` });

    const depth = (at: number) => tip - at + 1;
    const buyer = this.evidence.sale === sat && !stopped && searchPassed && counted.every((i) => depth(i.block) >= LIMITS.buyerConfirmations);
    return this.done(stopped ? "incomplete" : "verified", stopped ? stopped.why : `counted on Bitcoin, latest as of block ${tip}`, log, {
      version: last.versionId,
      state: last.state,
      ...this.who(last),
      bitcoin: { network: networkOf(sat), sat, block: tip, index, confirmations: depth(counted[counted.length - 1].block), holder: holders[sat] ?? null },
      buyer: blank(this.evidence).buyer === null ? null : buyer,
    });
  }

  /** Steps 3 and 4 for one copy alone. */
  private checkCopy(raw: RawLog): CheckedCopy {
    const { world } = this;
    const gap = namedSats(raw.entries)
      .map((sat) => {
        if (world.isUnread(sat)) return `the sat ${sat} could not be read`;
        const { stopped } = world.claim(sat);
        return stopped && `reading ${sat} stopped early: ${stopped.why}`;
      })
      .find((why) => why !== undefined);
    const copy: CheckedCopy = { raw, result: "invalid", reason: "", entries: raw.entries as unknown as OriginalEntry[], gap };
    try {
      copy.entries = checkEntries(raw.entries);
      copy.result = "incomplete";
      copy.signedBy = world.author(copy.entries);
    } catch (error) {
      const { gap: lacks, message } = caught(error);
      copy.result = lacks ? "incomplete" : "invalid";
      copy.reason = message;
      if (copy.result === "invalid") return copy;
    }
    const why = this.disagree(copy.entries[0].state.author.did) ? "two histories of the author's identity disagree (4.5)" : copy.signedBy ? notInUse(copy.signedBy) : copy.reason;
    return { ...copy, result: why ? "incomplete" : "verified", reason: why ?? "not on Bitcoin, so this is for the copy given only: a newer entry may exist (9.3)" };
  }

  private offBitcoin(raw: RawLog, named: readonly string[]): Judged {
    if (named.length > 0) this.warn("not-on-bitcoin", "not on Bitcoin yet");
    const given = this.checkCopy(raw);
    const others = this.otherCopies(raw.id);
    const all = [given, ...others.map((o) => o.copy)];
    const good = all.filter((c) => c.result === "verified");
    const about = (copy: CheckedCopy): Partial<Report> => ({ version: copy.entries[copy.entries.length - 1].versionId, ...this.who(copy.entries[0]) });

    // Step 3.
    const stuck = good.find((c) => c.gap !== undefined);
    if (given.gap !== undefined) this.warn(named.some((s) => this.world.isUnread(s)) ? "sat-unread" : "sat-stopped", given.gap);
    if (stuck || (good.length === 0 && given.gap !== undefined)) {
      if (given.result === "invalid") this.warn("copy-fault", `the copy has a fault: ${given.reason}`);
      return this.done("incomplete", (stuck ?? given).gap!, readable(given), this.who(given.entries[0]));
    }

    // Step 4, with 6.3 for the copies that are not verified.
    for (const { copy, name } of others) if (copy.result !== "verified") this.warn("copy-not-used", `${name} is ${copy.result} and was not used: ${copy.reason}`);
    if (good.length === 0) {
      if (given.result === "invalid") return this.done("invalid", given.reason, readable(given), this.who(given.entries[0]));
      if (isEnd(given.entries[given.entries.length - 1])) this.warn("ended", "the Original was ended");
      return this.done("incomplete", given.reason, given.entries, about(given));
    }
    if (given.result !== "verified") this.warn("copy-not-used", `the copy given is ${given.result} and was not used: ${given.reason}`);
    const longest = good.reduce((a, b) => (b.entries.length > a.entries.length ? b : a));
    const apart = good.filter((c) => c.entries.some((e, i) => e.versionId !== longest.entries[i].versionId));
    if (apart.length > 0) {
      const ends = [...new Set([longest, ...apart].map((c) => c.entries[c.entries.length - 1].versionId))].sort();
      this.warn("branches", `two branches, ending in ${ends.join(" and ")}`);
      return this.done("incomplete", "two branches (5.3)", [], this.who(given.entries[0]));
    }
    const last = longest.entries[longest.entries.length - 1];
    if (isEnd(last)) this.warn("ended", "the Original was ended");
    return this.done("verified", longest.reason, longest.entries, { ...about(longest), state: last.state });
  }

  /** 6.3: the other copies of this log that pass step 1, checked alone. */
  private otherCopies(id: string): { name: string; copy: CheckedCopy }[] {
    const kept: { name: string; copy: CheckedCopy }[] = [];
    for (const [i, bytes] of (this.evidence.copies ?? []).entries()) {
      const name = `copy ${i + 1}`;
      try {
        const raw = readLog(textOf(bytes));
        if (!raw.supported) this.warn("copy-not-used", `${name} uses a method that this reader does not know`);
        else if (raw.id !== id) this.warn("copy-not-used", `${name} is the log of another Original`);
        else {
          for (const sat of namedSats(raw.entries).filter((s) => this.world.isUnread(s))) this.warn("sat-unread", `the sat ${sat}, which ${name} names, could not be read`);
          kept.push({ name, copy: this.checkCopy(raw) });
        }
      } catch (error) {
        this.warn("copy-not-used", `${name} cannot be read as a log: ${caught(error).message}`);
      }
    }
    return kept;
  }
}

/** The entries of a faulty copy that a file can still be compared with, to say "not proven". */
function readable({ entries }: CheckedCopy): OriginalEntry[] {
  return entries.every((e) => typeof (e as { state?: { resource?: { size?: unknown } } } | null)?.state?.resource?.size === "number") ? entries : [];
}
