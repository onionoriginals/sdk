import { isOutputOutpoint, type Diagnostic, type Tip, type UndecidedEarlierAnchor } from "./report.js";

type Position = { height: number; txIndex: number; inscriptionIndex: number };
type Candidate = UndecidedEarlierAnchor & { final: Position; first: Position };

export function comparePosition(a: Position, b: Position): number {
  return a.height - b.height || a.txIndex - b.txIndex || a.inscriptionIndex - b.inscriptionIndex;
}

const byText = (a: string, b: string): number => a < b ? -1 : a > b ? 1 : 0;

/** Project already classified evidence; never select or change the accepted anchor. */
export function earlierAnchorReports(candidates: Candidate[], anchor: { sat: string; final: Position }): UndecidedEarlierAnchor[] {
  return candidates
    .filter((c) => c.sat !== anchor.sat && comparePosition(c.final, anchor.final) < 0)
    .sort((a, b) => comparePosition(a.first, b.first) || byText(a.sat, b.sat) || byText(a.inscription, b.inscription))
    .map(({ sat, inscription, missing }) => ({ sat, inscription, missing }));
}

/** Local prototype ceilings on additional classification, not protocol limits. */
export const BUYER_REPORT_VISIT_LIMIT = 256;
export const BUYER_REPORT_MISSING_ITEM_LIMIT = 4096;

/** Local working budget. Test seams and callers can lower, never increase, the cap. */
export function buyerReportVisitBudget(limit: number | undefined): BuyerClassificationBudget {
  if (limit === undefined) return new BuyerClassificationBudget();
  if (!Number.isSafeInteger(limit) || limit < 0) throw new RangeError("Buyer classification visit limit must be a non-negative safe integer.");
  return new BuyerClassificationBudget(Math.min(limit, BUYER_REPORT_VISIT_LIMIT));
}

type Classification<Item> =
  | { state: "excluded" }
  | { state: "other"; missing: readonly Item[] }
  | { state: "same"; missing: readonly Item[] };

type Classified<Pub, Item> = { pub: Pub; lacking: readonly Item[] };

export class BuyerClassificationBudget {
  constructor(
    private visits = BUYER_REPORT_VISIT_LIMIT,
    private items = BUYER_REPORT_MISSING_ITEM_LIMIT,
  ) {}

  visit(): boolean {
    if (this.visits === 0) return false;
    --this.visits;
    return true;
  }

  emit(itemCount: number): boolean {
    if (itemCount > this.items) return false;
    this.items -= itemCount;
    return true;
  }
}

/** Classify only supplied rows after the fixed first-decision result. Null means not a complete projection. */
export function continueBuyerClassification<Pub, Item>(
  first: Classified<Pub, Item>,
  pendingOther: readonly Item[],
  later: Iterable<Pub>,
  classify: (pub: Pub) => Classification<Item>,
  budget: BuyerClassificationBudget,
): Classified<Pub, Item>[] | null {
  if (!budget.visit() || !budget.emit(first.lacking.length)) return null;
  const rows = [first];
  let blocker = pendingOther;
  for (const pub of later) {
    if (!budget.visit()) return null;
    const result = classify(pub);
    if (result.state === "excluded") continue;
    if (result.state === "other") {
      if (result.missing.length === 0) break;
      if (blocker.length === 0) blocker = result.missing;
      continue;
    }
    if (blocker.length === 0 && result.missing.length === 0) continue;
    if (!budget.emit(blocker.length + result.missing.length)) return null;
    rows.push({ pub, lacking: [...blocker, ...result.missing] });
  }
  return rows;
}

export interface AdmittedSatOutput {
  outpoint: string | null;
  tip: Tip | null;
}

/** A placement warning between admitted reads only. No history verdict or authority follows from it. */
export function signerSatWithHolderWarnings(
  holder: AdmittedSatOutput, signers: ReadonlyMap<string, AdmittedSatOutput>,
): Diagnostic[] {
  if (!holder.tip || !isOutputOutpoint(holder.outpoint)) return [];
  const tip = holder.tip;
  return [...signers].flatMap(([did, observed]) => observed.tip &&
    observed.tip.height === tip.height && observed.tip.hash === tip.hash && observed.outpoint === holder.outpoint
    ? [{ code: "signer-sat-with-holder", rule: "P5.13", item: { kind: "sat", id: did },
      reason: "The did:btco signer sat shares the output that holds the anchoring sat." }]
    : []);
}
