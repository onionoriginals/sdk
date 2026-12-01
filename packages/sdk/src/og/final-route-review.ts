/** Writer-only P5.13 route checks for the stock one-input/one-output commit/reveal chain. */
import { createHash } from "node:crypto";
import { checkStateShape, envelopesInWitness, parseBtco, parseTransaction, type BitcoinNetwork, type OgEntry, type OgState } from "@originals/vh/og";
import { checkAddress, fundingAddress, hex } from "./inscribe.js";
import type { ChainBackend, OrdExplorer } from "./chain.js";

type Outpoint = { txid: string; vout: number };
interface Route {
  network: BitcoinNetwork;
  signed: { hex: string[]; txids: string[]; postage: string };
  funding: Outpoint & { amount: string; sat: string };
  reveal: { fundingAddress: string; holder: string; secretHex: string };
  entries: readonly OgEntry[];
  expectedEnvelopes?: readonly Uint8Array[];
}
interface Prepared {
  fingerprint: string;
  funding: string;
  final: string;
  amount: bigint;
  retained: bigint;
  sat: bigint;
  signers: Array<{ did: string; sat: bigint }>;
}

const outpoint = (o: Outpoint) => `${o.txid}:${o.vout}`;
const digest = (x: unknown) => createHash("sha256").update(JSON.stringify(x)).digest("hex");
const outputScript = (x: Uint8Array) => hex.encode(x);

/** Fixed author, current grants, and authorized editor signers of entries carried by this plan. */
export function admittedRouteSigners(states: readonly OgState[]): string[] {
  const tip = states[states.length - 1];
  if (!tip || states.some((state) => state.author.did !== tip.author.did)) {
    throw new Error("route author identity is not consistent");
  }
  const signers = new Set([tip.author.did, ...(tip.asset.editors ?? []).map(({ did }) => did)]);
  for (const [i, { editor }] of states.entries()) {
    if (!editor) continue;
    if (!states[i - 1]?.asset.editors?.some(({ did }) => did === editor.did)) {
      throw new Error("route editor signer is not granted by its predecessor");
    }
    signers.add(editor.did);
  }
  return [...signers].sort();
}

/** Check exact bytes, shape, amount and destination before using an output projection. */
export function prepareFinalRoute(r: Route): Prepared {
  const funding = outpoint(r.funding);
  const amount = BigInt(r.funding.amount);
  const sat = BigInt(r.funding.sat);
  const derived = fundingAddress(hex.decode(r.reveal.secretHex), r.network);
  if (derived.address !== r.reveal.fundingAddress) throw new Error("funding address does not match the plan");
  const admitted = admittedRouteSigners(r.entries.map(checkStateShape));
  const signers = admitted.flatMap((did) => {
    if (!did.startsWith("did:btco:")) return [];
    const signer = parseBtco(did);
    if (!signer) throw new Error("invalid route signer DID");
    if (signer.network !== r.network) return [];
    if (signer.sat === sat) throw new Error("anchor cannot use a signer DID's sat");
    return [{ did, sat: signer.sat }];
  });
  if (r.signed.hex.length < 2 || r.signed.hex.length !== r.signed.txids.length
    || (r.expectedEnvelopes && r.signed.hex.length !== r.expectedEnvelopes.length + 1)) throw new Error("incomplete route transaction list");
  let prev = funding;
  let retained = amount;
  let lastScript: Uint8Array | undefined;
  for (let i = 0; i < r.signed.hex.length; i++) {
    const tx = parseTransaction(r.signed.hex[i]);
    if (tx.txid !== r.signed.txids[i] || tx.inputs.length !== 1 || tx.outputs.length !== 1
      || outpoint(tx.inputs[0]) !== prev || tx.outputs[0].value <= 0n || tx.outputs[0].value > retained) {
      throw new Error("cannot verify immutable commit/reveal route");
    }
    const carried = envelopesInWitness(tx.inputs[0].witness);
    if (i > 0 && (carried.length !== 1 || (r.expectedEnvelopes && hex.encode(carried[0]) !== hex.encode(r.expectedEnvelopes[i - 1])))) {
      throw new Error("final route does not carry the approved publication bytes");
    }
    prev = `${tx.txid}:0`;
    retained = tx.outputs[0].value;
    lastScript = tx.outputs[0].script;
  }
  if (retained !== BigInt(r.signed.postage) || !lastScript
    || outputScript(lastScript) !== outputScript(checkAddress(r.reveal.holder, r.network))) {
    throw new Error("immutable final output does not match the holder");
  }
  return {
    funding, final: prev, amount, retained, sat, signers,
    fingerprint: digest(["originals-final-route-v1", r.network, funding, amount.toString(), sat.toString(),
      r.signed.hex, admitted, r.entries]),
  };
}

type Range = readonly [bigint, bigint];
/** Ord's ordered half-open ranges. Reject incomplete or inconsistent output representations. */
function checkedRanges(raw: unknown, name: string, amount: bigint, sat: bigint): Range[] {
  const o = raw as { outpoint?: string; spent?: boolean; indexed?: boolean; value?: number; sat_ranges?: unknown };
  if (o?.outpoint !== name || o.spent !== false || o.indexed !== true || !Number.isSafeInteger(o.value)
    || BigInt(o.value!) !== amount || !Array.isArray(o.sat_ranges) || !o.sat_ranges.length) throw new Error("incomplete or spent ord output");
  const ranges: Range[] = o.sat_ranges.map((range: unknown) => {
    if (!Array.isArray(range) || range.length !== 2 || range.some((x) => !Number.isSafeInteger(x))
      || range[0] < 0 || range[1] <= range[0] || range[1] > 2_100_000_000_000_000) throw new Error("invalid sat range");
    return [BigInt(range[0]), BigInt(range[1])];
  });
  const sorted = [...ranges].sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0);
  if (sorted.some(([a], i) => i > 0 && sorted[i - 1][1] > a)
    || ranges[0][0] !== sat || ranges.reduce((n, [a, b]) => n + b - a, 0n) !== amount) {
    throw new Error("sat ranges do not account for the funding output");
  }
  return ranges;
}

/** First-write preflight. A failed read throws, rather than appearing clear. */
export async function readFinalRoute(r: Route, p: Prepared, chain: ChainBackend, ord: OrdExplorer) {
  const before = await chain.tip();
  const indexed = async () => await ord.height() === before.height && await ord.blockhash(before.height) === before.hash;
  if (!await indexed()) throw new Error("Bitcoin and ord do not agree on the tip");
  const u = (await chain.utxos(r.reveal.fundingAddress)).find((x) => outpoint(x) === p.funding);
  if (!u || u.value !== p.amount || u.confirmations < 1) throw new Error("funding output is not currently confirmed and unspent");
  const ranges = checkedRanges(await ord.output(p.funding), p.funding, p.amount, p.sat);
  if (!await indexed()) throw new Error("ord tip changed during route check");
  if (!await chain.isOutpointUnspent?.(r.funding.txid, r.funding.vout)) throw new Error("exact funding spend status unavailable or already spent");
  const after = await chain.tip();
  if (after.height !== before.height || after.hash !== before.hash) throw new Error("Bitcoin tip changed during route check");

  // With one input and one output per transaction, each output retains a prefix
  // of the preceding output's ranges; there is no arbitrary routing assumption.
  const warnings = p.signers.flatMap(({ did, sat }) => {
    let offset = 0n;
    for (const [start, end] of ranges) {
      if (sat >= start && sat < end) return [{ did, final: offset + sat - start < p.retained }];
      offset += end - start;
    }
    return [];
  });
  return { warnings, fingerprint: digest([p.fingerprint, ranges.map(([a, b]) => [String(a), String(b)]), warnings]) };
}

/** Persist this result only on success. A generic write consent is deliberately not accepted. */
export async function approveFinalRoute(input: {
  read(): Promise<Awaited<ReturnType<typeof readFinalRoute>>>;
  finalOutpoint: string;
  previous?: string;
  say(line: string): void;
  confirmWarning?(question: string): Promise<boolean>;
}): Promise<string> {
  const checked = await input.read();
  if (checked.warnings.length && input.previous !== checked.fingerprint) {
    const warning = checked.warnings.map(({ did, final }) =>
      `${did} shares the funding output${final ? " and would share the final holder output" : ""}`).join("; ");
    input.say(`Warning: ${warning}. Whoever receives a shared final output also receives control of that DID.`);
    if (!(await input.confirmWarning?.(`Confirm this exact routing to ${input.finalOutpoint} despite the warning?`))) {
      throw new Error("stopped before broadcast: routing warning was not confirmed");
    }
    const refreshed = await input.read();
    if (refreshed.fingerprint !== checked.fingerprint) throw new Error("routing changed after confirmation; run broadcast again to review the new route");
  }
  return checked.fingerprint;
}
