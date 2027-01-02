/**
 * Originals on a website: part 7.
 */
import { OriginalsError } from "../errors.js";
import { safeFetch, type SafeFetchOptions } from "../fetch/index.js";
import { didWebvhLogUrl } from "../webvh/index.js";
import { FILES_NAME, folderOf, IDENTITY_NAME, judgeFolder, LOG_NAME, nothing, WITNESS_NAME, type BundleReport, type FolderContents, type FolderEvidence } from "./bundle.js";
import { openLog, readLog, textOf } from "./entries.js";
import { addressesIn, readWebsiteHistory, type IdentityEvidence, type IdentityHistory } from "./identity.js";
import { caught, LIMITS } from "./rules.js";

/** The most files that one visit asks for, and the longest that it takes. What is left then counts as missing. */
const MOST_FETCHES = 20_000;
const VISIT_MS = 5 * 60 * 1000;

/** 7.1: the folder of the Original whose `web` address this is, beside that address's own log. */
export function folderUrl(web: string): string {
  return `${didWebvhLogUrl(web).slice(0, -LOG_NAME.length)}originals/`;
}

export interface ServedFile {
  body: Uint8Array;
  headers: Record<string, string>;
}

/**
 * What a website serves for an Original, by its name in the folder, with the
 * headers that 7.4 asks for: the signed media type, no guessing of another,
 * and a sandbox, so that nothing in a file can act as the site.
 */
export function servedFolder(contents: FolderContents): Map<string, ServedFile> {
  const types = new Map(openLog(contents.log).map(({ state: { resource } }) => [resource.digest, resource.mediaType]));
  return new Map(
    [...folderOf(contents)].map(([name, body]) => {
      const signed = name.startsWith(FILES_NAME) ? types.get(name.slice(FILES_NAME.length)) : undefined;
      const mediaType = signed ?? (name.endsWith(".json") ? "application/json" : "application/jsonl");
      return [name, { body, headers: { "Content-Type": mediaType, "X-Content-Type-Options": "nosniff", "Content-Security-Policy": "sandbox" } }];
    }),
  );
}

export interface VisitReport extends BundleReport {
  /**
   * 7.5: the author's own website gave a history that holds the version the
   * entry names. When this is false, say "website not confirmed" and do not
   * show the website as the author's.
   */
  confirmed: boolean;
}

export interface VisitOptions extends Pick<SafeFetchOptions, "resolve" | "transport" | "signal"> {
  /** 7.3: false when the person has turned fetching off, because fetching tells a website who is checking. */
  fetch?: boolean;
  now?: () => Date;
  /** The longest that the whole visit takes, in milliseconds: five minutes when left out. */
  timeoutMs?: number;
}

/**
 * Fetch the folder at `address` and check what it holds. Every fetch goes
 * through `safeFetch`, which keeps to 7.3. What could not be fetched counts
 * as missing.
 */
export async function visitOriginal({ address, ...evidence }: FolderEvidence & { address: string }, options: VisitOptions = {}): Promise<VisitReport> {
  const off = (reason: string): VisitReport => ({ ...nothing(evidence, reason), confirmed: false });
  if (options.fetch === false) return off("fetching is turned off (7.3)");
  const { resolve, transport, signal, now = () => new Date(), timeoutMs = VISIT_MS } = options;
  const deadline = Date.now() + timeoutMs;
  let left: number = LIMITS.bundleBytes;
  let fetches = 0;
  const get = async (url: string): Promise<Uint8Array | undefined> => {
    const time = deadline - Date.now();
    if (left <= 0 || time <= 0 || fetches++ >= MOST_FETCHES) return undefined;
    try {
      const { bytes } = await safeFetch(url, { resolve, transport, signal, maxBytes: Math.min(LIMITS.fetchedBytes, left), timeoutMs: Math.min(LIMITS.fetchMs, time) });
      left -= bytes.length;
      return bytes;
    } catch (error) {
      if (!(error instanceof OriginalsError)) throw error;
      // What came before the refusal counts too.
      const { bytesRead } = (error.details ?? {}) as { bytesRead?: unknown };
      if (typeof bytesRead === "number") left -= bytesRead;
      return undefined;
    }
  };
  /** A website identity's log, with its witness file when it says that it has witnesses. */
  const getIdentity = async (logUrl: string, witnessUrl: string): Promise<IdentityEvidence | undefined> => {
    const log = await get(logUrl);
    if (!log) return undefined;
    const witness = new TextDecoder().decode(log).includes('"witness"') ? await get(witnessUrl) : undefined;
    return witness ? { log, witness } : { log };
  };

  const home = address.endsWith("/") ? address : `${address}/`;
  const log = await get(home + LOG_NAME);
  if (!log) return off("no log could be fetched");
  const folder = new Map([[LOG_NAME, log]]);
  const identities = [...(evidence.identities ?? [])];
  /** What the author's own website gave, for the address that the log names. */
  let own: { did: string; history: IdentityHistory } | undefined;
  const did = authorIn(log);
  if (did?.startsWith("did:webvh:")) {
    const there = await getIdentity(home + IDENTITY_NAME, home + WITNESS_NAME);
    if (there) folder.set(IDENTITY_NAME, there.log);
    if (there?.witness) folder.set(WITNESS_NAME, there.witness);
    const ownUrl = ownLog(did);
    const held = ownUrl && (await getIdentity(ownUrl, ownUrl.replace(/did\.jsonl$/, "did-witness.json")));
    if (held) {
      const history = await readWebsiteHistory(held);
      if (addressesIn(history).includes(did)) {
        identities.push({ ...held, from: ownUrl, readAt: now().toISOString() });
        own = { did, history };
      }
    }
  }
  const { report, about } = await judgeFolder(folder, { ...evidence, identities }, { from: home + IDENTITY_NAME, readAt: now().toISOString() }, (digest) => get(home + FILES_NAME + digest));
  // The entries that the result is about are what counts here: on Bitcoin they can differ from the log that was fetched.
  const author = about.at(-1)?.state?.author;
  const confirmed = own !== undefined && (report.result === "verified" || report.result === "incomplete") && author?.did === own.did && own.history.some((v) => v.versionId === author.versionId);
  return { ...report, confirmed };
}

/** The author that a log names, before it is checked. */
function authorIn(log: Uint8Array): string | undefined {
  try {
    const first = readLog(textOf(log)).entries[0] as { state?: { author?: { did?: unknown } } } | null;
    const did = first?.state?.author?.did;
    return typeof did === "string" ? did : undefined;
  } catch (error) {
    caught(error);
    return undefined;
  }
}

function ownLog(did: string): string | undefined {
  try {
    return didWebvhLogUrl(did);
  } catch (error) {
    caught(error);
    return undefined;
  }
}
