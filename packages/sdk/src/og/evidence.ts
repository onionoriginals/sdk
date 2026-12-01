/**
 * Reading an anchored Original back from Bitcoin (P9.18, P9.31): the
 * anchoring sat's inscriptions as an ord 0.29.x explorer reports them, each
 * envelope from its reveal transaction, its position in chain order and its
 * confirmations, and the holder, all at one tip. No copy of the log and no
 * resource bytes. The inscriptions carry no signer history (D22): a did:webvh
 * author's log is resolved from its URL and added with `withResolvedSigner`.
 */
import { btcoDid, envelopesInWitness, isOutputOutpoint, parseBtco, parseTransaction, type BitcoinNetwork, type EvidenceSet, type InscriptionRead, type SatReadHolder, type Tip } from "@originals/vh/og";
import type { ChainBackend, OrdExplorer } from "./chain.js";

type Observation = Readonly<{ sat: string; network: BitcoinNetwork; tip: Readonly<Tip>; outpoint: string }>;

const observationToken = Symbol("trusted Ord output observation");
/** In-process receipt from the trusted same-tip Ord read. It is not portable proof. */
class CurrentOutputObservation {
  readonly #value: Observation;
  constructor(token: typeof observationToken, value: Observation) {
    if (token !== observationToken) throw new TypeError("Current-output observations come from readSatEvidence.");
    this.#value = Object.freeze({ ...value, tip: Object.freeze({ ...value.tip }) });
  }

  static read(value: unknown): Observation | null {
    if (typeof value !== "object" || value === null || !(#value in value)) return null;
    return (value as CurrentOutputObservation).#value;
  }
}

export type AttributedSatOutput = CurrentOutputObservation;
const sameTip = (a: Readonly<Tip>, b: Readonly<Tip>) => a.height === b.height && a.hash === b.hash;

export type ExpectedPurchaseOutputMatch =
  | { result: "matches" }
  | { result: "does-not-match"; reason: "different-output" }
  | { result: "unavailable"; reason: "invalid-expected-output" | "no-attributed-output" | "different-sat" | "different-tip" };

/** Independent output gate. A match is not a history verdict, claim of authority or proof of settlement. */
export function matchExpectedPurchaseOutput(
  read: AttributedSatOutput | null | undefined,
  expected: { sat: string; tip: Readonly<Tip>; outpoint: string },
): ExpectedPurchaseOutputMatch {
  if (!isOutputOutpoint(expected.outpoint)) return { result: "unavailable", reason: "invalid-expected-output" };
  const actual = CurrentOutputObservation.read(read);
  if (!actual) return { result: "unavailable", reason: "no-attributed-output" };
  if (actual.sat !== expected.sat) return { result: "unavailable", reason: "different-sat" };
  if (!sameTip(actual.tip, expected.tip)) return { result: "unavailable", reason: "different-tip" };
  return actual.outpoint === expected.outpoint
    ? { result: "matches" }
    : { result: "does-not-match", reason: "different-output" };
}

/** Placement warning only: the caller decides which admitted signers to ask about. */
export function knownSignerSatSharesHolderOutput(
  anchorRead: AttributedSatOutput | null | undefined,
  signerDid: string,
  signerRead: AttributedSatOutput | null | undefined,
): boolean {
  const a = CurrentOutputObservation.read(anchorRead);
  const b = CurrentOutputObservation.read(signerRead);
  const signer = parseBtco(signerDid);
  return !!a && !!b && !!signer && signer.network === a.network && b.network === a.network &&
    b.sat === signerDid && a.sat !== b.sat && sameTip(a.tip, b.tip) && a.outpoint === b.outpoint;
}

export interface SatReadBack {
  evidence: EvidenceSet;
  ordVersion: string;
  /** Set by readSatEvidence after attributing this sat to a current output; never parsed from a Report. */
  holderObservation?: AttributedSatOutput | null;
  inscriptions: Array<InscriptionRead & { metaprotocol: string | null; contentType: string | null }>;
}

interface CurrentSatpoint {
  outpoint: string;
  offset: bigint;
}

function currentSatpoint(value: unknown): CurrentSatpoint | null {
  if (typeof value !== "string") return null;
  const [txid, vout, offset, ...rest] = value.split(":");
  const outpoint = `${txid}:${vout}`;
  const offsetMatch = /^(?:0|[1-9][0-9]{0,15})$/.exec(offset ?? "");
  if (rest.length || !isOutputOutpoint(outpoint) || !offsetMatch || offsetMatch[0] !== offset) return null;
  const n = BigInt(offset);
  return n <= BigInt(Number.MAX_SAFE_INTEGER) ? { outpoint, offset: n } : null;
}

/** ord reports ordered, half-open sat ranges. Read an offset through their concatenation. */
function outputSatAt(ranges: unknown, offset: bigint): bigint | null {
  if (!Array.isArray(ranges)) return null;
  let located: bigint | null = null;
  for (const pair of ranges) {
    if (!Array.isArray(pair) || pair.length !== 2 || !Number.isSafeInteger(pair[0]) || !Number.isSafeInteger(pair[1]) ||
        pair[0] < 0 || pair[1] <= pair[0]) return null;
    const start = BigInt(pair[0]);
    const length = BigInt(pair[1]) - start;
    if (located !== null) continue;
    if (offset < length) located = start + offset;
    else offset -= length;
  }
  return located;
}

/** Read the P9.18 evidence set for an Original anchored on `sat`. Throws if the tip moves during the read (P9.31). */
export async function readSatEvidence(input: { original: string; network: BitcoinNetwork; sat: bigint; ord: OrdExplorer; chain: ChainBackend; depth?: number }): Promise<SatReadBack> {
  const { ord, chain } = input;
  const ordVersion = await ord.version();
  const height = await ord.height();
  const hash = await ord.blockhash(height);
  const ids = await input.ord.satInscriptions(input.sat);
  const reads: SatReadBack["inscriptions"] = [];
  let candidate: CurrentSatpoint | null = null;
  let unattributable = false;
  const blockCache = new Map<number, string[]>();
  for (const id of ids) {
    const info = await ord.inscription(id);
    if (info.id !== id || (info.sat != null && (!Number.isSafeInteger(info.sat) || BigInt(info.sat) !== input.sat))) {
      throw new Error("ord returned an inscription inconsistent with the requested identity or sat; read again (P9.31)");
    }
    const [txid, n] = id.split("i");
    const tx = parseTransaction(await chain.txHex(txid));
    const envelopes = tx.inputs.flatMap((i) => envelopesInWitness(i.witness));
    const envelope = envelopes[Number(n)];
    if (!envelope) throw new Error(`no envelope ${n} in ${txid}`);
    if (!blockCache.has(info.height)) blockCache.set(info.height, await chain.blockTxids(info.height));
    const txIndex = blockCache.get(info.height)!.indexOf(txid);
    if (txIndex < 0) throw new Error(`${txid} is not in block ${info.height}`);
    reads.push({
      id, sat: String(info.sat ?? ""), height: info.height, txIndex, inscriptionIndex: Number(n), confirmations: height - info.height + 1,
      envelope, metaprotocol: info.metaprotocol ?? null, contentType: info.content_type ?? null,
    });
    const satpoint = currentSatpoint(info.satpoint);
    if (!satpoint || info.sat == null || (candidate &&
      (candidate.outpoint !== satpoint.outpoint || candidate.offset !== satpoint.offset))) unattributable = true;
    else candidate ??= satpoint;
  }
  // An observed inscription's location or a decodable address alone does not establish the sat-output association.
  let holder: SatReadHolder | null = null;
  if (candidate && !unattributable) {
    const output = await ord.output(candidate.outpoint).catch(() => null);
    const outputInscriptions = output && Array.isArray(output.inscriptions) ? new Set(output.inscriptions) : null;
    // ord 0.29.x Output JSON echoes outpoint, spent status, inscription IDs and sat ranges.
    if (output?.outpoint === candidate.outpoint && output.spent === false &&
        outputInscriptions && ids.every((id) => outputInscriptions.has(id)) &&
        outputSatAt(output.sat_ranges, candidate.offset) === input.sat) {
      holder = { outpoint: candidate.outpoint, address: typeof output?.address === "string" ? output.address : null };
    }
  }
  if ((await ord.height()) !== height || (await ord.blockhash(height)) !== hash) {
    throw new Error("the explorer's tip moved during the read; read again (P9.31)");
  }
  const tip = { height, hash };
  // The index read as the sat-read evidence input P14.25 defines, with the envelopes as inscription inputs.
  const satRead = {
    network: input.network,
    sat: Number(input.sat),
    tip,
    complete: true,
    holder,
    inscriptions: reads.map((r) => ({ id: r.id, height: r.height, txIndex: r.txIndex, inscriptionIndex: r.inscriptionIndex, confirmations: tip.height - r.height + 1 })),
  };
  const evidence: EvidenceSet = {
    original: input.original,
    checkpoint: null,
    inputs: [
      { kind: "sat-read" as const, source: `ord:${ord.base}/sat/${input.sat}`, bytes: new TextEncoder().encode(JSON.stringify(satRead)) },
      ...reads.map((r) => ({ kind: "inscription" as const, source: `index:${r.id}`, bytes: r.envelope })),
    ],
    network: input.network,
    tip,
    depth: input.depth ?? 1,
  };
  const holderObservation = holder ? new CurrentOutputObservation(observationToken, {
    sat: btcoDid(input.network, input.sat), network: input.network, tip, outpoint: holder.outpoint,
  }) : null;
  const readBack: SatReadBack = { evidence, ordVersion, inscriptions: reads };
  Object.defineProperty(readBack, "holderObservation", { value: holderObservation });
  return readBack;
}

/**
 * The evidence set with a did:vh / did:webvh signer's log, as resolved from its URL, supplied as a signer
 * history with its source and obtained time (D22; P7.8, P7.17). The verifier checks each inscribed entry
 * at the version it names in this log.
 */
export function withResolvedSigner(evidence: EvidenceSet, signer: { did: string; url: string; log: string; obtained: string }): EvidenceSet {
  const source = signer.url; // the URL resolution fetched, as the spec's vectors name it (D22)
  return {
    ...evidence,
    inputs: [...evidence.inputs, { kind: "signer-history", source, did: signer.did, bytes: new TextEncoder().encode(signer.log) }],
    signerHistories: [...(evidence.signerHistories ?? []), { did: signer.did, source, obtained: signer.obtained }],
  };
}
