/**
 * Preparing the inscriptions that put a log on its sat: 8.2, 8.10 and 12.1.
 * Nothing is sent to Bitcoin here, and nothing is paid.
 */
import type { JsonObject } from "../json/index.js";
import { World, type BitcoinEvidence, type Inscription } from "./bitcoin.js";
import { splitFile, type Tell } from "./carried.js";
import { joined, writeCbor } from "./cbor.js";
import { judgeOriginal, type HeldIdentity, type Warning } from "./check.js";
import { digestOf, openLog, type OriginalEntry } from "./entries.js";
import { LIMITS, reject } from "./rules.js";
import type { Wallet } from "./write.js";

export interface InscribeRequest {
  log: Uint8Array;
  identities: readonly HeldIdentity[];
  /** The file that the last entry names, to put on Bitcoin with it, or null to leave it out. */
  file?: Uint8Array | null;
  bitcoin: BitcoinEvidence | null;
  wallet: Wallet;
}

/** One inscription to make. Make it on `sat`, with these fields and no others. */
export interface PlannedInscription {
  sat: string;
  /** Tag 7. */
  metaprotocol: "og";
  /** Tag 1, only with a body. */
  contentType: string | null;
  /** Tag 5: each of these as a push of its own, in this order. */
  metadata: Uint8Array[];
  body: Uint8Array | null;
}

export interface InscriptionPlan {
  /** In the order to make them. Each has to be confirmed before, or be earlier in the block than, the next. */
  inscriptions: PlannedInscription[];
  /** What the author has to be told before anything is sent (8.10). */
  tells: Tell[];
  /** The bytes of metadata and bodies together, to work out the cost from at the day's fee. */
  bytes: number;
  /** What a reader will warn of once they are made. */
  warnings: Warning[];
}

/**
 * Plan the inscriptions for the entries that have not counted yet. Before a
 * plan is given back, it is added to what was read from Bitcoin and checked
 * like anyone else's, so a plan that would not count is refused.
 */
export async function planInscriptions({ log, identities, file, bitcoin, wallet }: InscribeRequest): Promise<InscriptionPlan> {
  const entries = openLog(log);
  const last = entries[entries.length - 1];
  const { btc: sat, resource, author } = last.state;
  if (sat === undefined) return reject("8.1", "NO_SAT", "the log names no sat");
  if (!wallet.outputs.some((output) => output.includes(sat))) reject("8.2", "NOT_IN_WALLET", "the wallet does not hold the sat that the log names");
  const world = new World(bitcoin, []);
  if (!bitcoin || world.isUnread(sat)) return reject("8.3", "SAT_UNREAD", "the sat could not be read, so what has counted on it is not known");
  if (file) {
    if (splitFile(file).log !== undefined) reject("6.1", "LOG_BLOCK", "the file still has a log block on it");
    if (file.length !== resource.size || digestOf(file) !== resource.digest) reject("12.1", "BODY", "the last entry names another file");
  }

  // What has counted is worked out with the identities, since an entry counts only when its author is known.
  const counted = (await judgeOriginal({ log, identities, bitcoin })).report;
  const before = counted.bitcoin?.sat === sat ? entries.findIndex((e) => e.versionId === counted.version) + 1 : 0;
  if (counted.bitcoin && counted.bitcoin.sat !== sat) reject("8.5", "OTHER_SAT", `the Original has already counted on ${counted.bitcoin.sat}`);
  if (counted.bitcoin && before === 0) reject("8.3", "NOT_CARRYING_ON", "the log does not carry on from what has counted on the sat");
  const left = entries.slice(before);
  if (left.length === 0) reject("8.3", "NOTHING_LEFT", "every entry has counted already");

  const inscriptions = inParts(left, sat, file?.length ?? 0).map((part, i, all): PlannedInscription => {
    const body = file && i === all.length - 1 ? file : null;
    const metadata = writeCbor({ entries: part as unknown as JsonObject[] });
    const pushes = Array.from({ length: Math.ceil(metadata.length / LIMITS.pushBytes) }, (_, k) => metadata.subarray(k * LIMITS.pushBytes, (k + 1) * LIMITS.pushBytes));
    return { sat, metaprotocol: "og", contentType: body ? resource.mediaType : null, metadata: pushes, body };
  });

  const block = bitcoin.tip + 1;
  const made = inscriptions.map((i, tx): Inscription => ({ ...i, metadata: joined(i.metadata), block, tx, index: 0, others: [] }));
  const { report } = await judgeOriginal({ log, identities, bitcoin: { ...bitcoin, tip: block, inscriptions: [...bitcoin.inscriptions, ...made] } });
  if (report.result !== "verified" || report.bitcoin?.sat !== sat || report.version !== last.versionId) reject("8.3", "WOULD_NOT_COUNT", `these inscriptions would not count: ${report.reason}`);

  const together = wallet.outputs.some((output) => output.includes(sat) && output.includes(author.did));
  return {
    inscriptions,
    tells: ["cost", "public-for-good", ...(together ? (["same-output"] as const) : [])],
    bytes: made.reduce((n, i) => n + i.metadata!.length + (i.body?.length ?? 0), 0),
    warnings: report.warnings,
  };
}

/**
 * Split the entries so that each part fits in one inscription and ends with
 * an entry that names the sat (8.3). It works from the last part back, with
 * the file in that one, and leaves the entries before the sat was named
 * together in the first.
 */
function inParts(entries: readonly OriginalEntry[], sat: string, fileBytes: number): OriginalEntry[][] {
  const sizes = entries.map((entry) => writeCbor(entry as unknown as JsonObject).length);
  /** The map, its one name and the list around the entries take at most 14 bytes. */
  const around = 14;
  const parts: OriginalEntry[][] = [];
  let room = LIMITS.inscriptionBytes - around - fileBytes;
  for (let end = entries.length; end > 0; room = LIMITS.inscriptionBytes - around) {
    let start = end;
    let size = 0;
    while (start > 0 && size + sizes[start - 1] <= room) size += sizes[--start];
    // The entry before this part ends the part before it, so it has to name the sat.
    while (start > 0 && start < end && entries[start - 1].state.btc !== sat) start++;
    if (start >= end) {
      if (fileBytes > 0 && parts.length === 0) reject("part 10", "FILE_TOO_LARGE", "the file does not fit in an inscription beside its entry");
      reject("part 10", "NAMED_TOO_LATE", "the entries up to the one that first names the sat do not fit in one inscription");
    }
    parts.unshift(entries.slice(start, end));
    end = start;
  }
  return parts;
}
