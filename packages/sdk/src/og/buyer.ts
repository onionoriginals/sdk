import {
  btcoDid, buyerTransferResult, isOgHash, isOutputOutpoint, parseBtco, verifyOriginalForBuyer,
  type BuyerTransferResult, type BuyerVerificationOptions, type EvidenceInput, type EvidenceSet, type Report,
} from "@originals/vh/og";
import type { ChainBackend, OrdExplorer } from "./chain.js";
import { matchExpectedPurchaseOutput, readSatEvidence, type AttributedSatOutput, type ExpectedPurchaseOutputMatch } from "./evidence.js";

export interface BuyerCheck {
  report: Report | null;
  defaultPassed: boolean;
  publicationHistory: BuyerTransferResult;
  purchaseOutput: ExpectedPurchaseOutputMatch | { result: "unavailable"; reason: "publication-report-unavailable" | "selected-anchor-differs" };
  signerWarnings: string[];
}

/** Read and check only the explicitly selected sats, on the one supplied index. Never writes or signs. */
export async function checkBuyer(input: {
  original: string;
  sat: string;
  expectedOutpoint: string;
  extraSats?: readonly string[];
  signerHistories?: readonly Extract<EvidenceInput, { kind: "signer-history" }>[];
  chain: ChainBackend;
  ord: OrdExplorer;
  /** @internal Local lower work cap for test and resource-constrained callers. */
  verificationOptions?: BuyerVerificationOptions;
}): Promise<BuyerCheck> {
  const chosen = parseBtco(input.sat);
  if (!chosen || btcoDid(chosen.network, chosen.sat) !== input.sat) throw new Error("a canonical expected did:btco sat is required");
  if (!input.original.startsWith("did:og:") || !isOgHash(input.original.slice(7))) {
    throw new Error("a canonical expected did:og identifier is required");
  }
  if (!isOutputOutpoint(input.expectedOutpoint)) throw new Error("a canonical expected output (txid:vout) is required");

  const sats = [...new Set([input.sat, ...(input.extraSats ?? [])])];
  const readsToMake = sats.map((did) => {
    const parsed = parseBtco(did);
    if (!parsed || parsed.network !== chosen.network || btcoDid(parsed.network, parsed.sat) !== did) throw new Error("every supplied sat must be canonical and on the expected network");
    return { did, sat: parsed.sat };
  });

  let evidence: EvidenceSet | undefined;
  const observations = new Map<string, AttributedSatOutput | null | undefined>();
  for (const { did, sat } of readsToMake) {
    const r = await readSatEvidence({ original: input.original, network: chosen.network, sat, chain: input.chain, ord: input.ord });
    if (evidence) {
      if (!evidence.tip || !r.evidence.tip || evidence.tip.height !== r.evidence.tip.height || evidence.tip.hash !== r.evidence.tip.hash) {
        throw new Error("the index tip changed between sat reads; retry with a single tip");
      }
      evidence.inputs.push(...r.evidence.inputs);
    } else {
      // Retain the index evidence as supplied, and never synthesize a holder from the expected output.
      evidence = { ...r.evidence, inputs: [...r.evidence.inputs] };
    }
    observations.set(did, r.holderObservation);
  }
  if (!evidence) throw new Error("no sat was read");
  evidence.inputs.push(...(input.signerHistories ?? []));
  const verification = await verifyOriginalForBuyer(evidence, input.verificationOptions);
  if (verification.status === "unavailable") {
    return {
      report: null, defaultPassed: verification.defaultPassed,
      publicationHistory: { status: "unavailable", reason: verification.reason },
      purchaseOutput: { result: "unavailable", reason: "publication-report-unavailable" },
      signerWarnings: [],
    };
  }

  const report = verification.report;
  const signerWarnings = report.diagnostics.filter((d) => d.code === "signer-sat-with-holder").map((d) => d.item.id);
  const actual = report.bitcoin;
  const reportTip = report.evidence.tip;
  const purchaseOutput: BuyerCheck["purchaseOutput"] =
    !actual || !reportTip || !actual.holder.outpoint ? { result: "unavailable", reason: "no-attributed-output" } :
      actual.sat !== input.sat || report.original !== input.original ? { result: "unavailable", reason: "selected-anchor-differs" } :
        actual.holder.outpoint !== input.expectedOutpoint ? { result: "does-not-match", reason: "different-output" } :
          matchExpectedPurchaseOutput(observations.get(input.sat), {
            sat: actual.sat, tip: reportTip, outpoint: input.expectedOutpoint,
          });
  return { report, defaultPassed: verification.defaultPassed, publicationHistory: buyerTransferResult(report), purchaseOutput, signerWarnings };
}
