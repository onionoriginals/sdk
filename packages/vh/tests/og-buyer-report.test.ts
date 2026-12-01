import { describe, expect, test } from "bun:test";
import { BuyerClassificationBudget, continueBuyerClassification, earlierAnchorReports, signerSatWithHolderWarnings } from "../src/og/buyer-classification.js";
import { buyerTransferResult, defaultCheck, isOutputOutpoint, mergeSat, OG_METHOD, requireVerificationReport, unavailableBuyerReport, verifiedBuyerReport, presentationWarnings, transferCheck, type Report, type SatRead } from "../src/og/index.js";

function buyerReport(): Report {
  return {
    type: "OriginalsVerificationReport",
    profile: OG_METHOD,
    original: "did:og:sample",
    checkpoint: "sample-checkpoint",
    evidence: { inputs: [], network: "regtest", tip: null, depth: 6 },
    axes: {
      outcome: "verified", binding: "bound", history: "valid", identity: "complete",
      authority: "current", state: "current", availability: "complete",
      offline: "self-contained", bitcoin: "anchored",
    },
    entries: [],
    signers: [],
    diagnostics: [],
    bitcoin: {
      sat: "did:btco:reg:1",
      holder: { address: null, outpoint: null, uniqueness: "provisional" },
      conflictingAnchors: [],
      undecidedEarlierAnchors: [],
      unverifiable: [],
      waiting: [],
    },
  };
}

describe("buyer report acceptance policy (D24)", () => {
  test("fully classified reports with no undecided earlier anchors pass both checks", () => {
    const report = buyerReport();
    expect(defaultCheck(report)).toBe(true);
    expect(transferCheck(report)).toBe(true);
    expect(presentationWarnings(report)).toEqual([]);
  });

  for (const row of [
    { conformance: "T9-145(a)", missing: { kind: "signer", id: "did:webvh:sample", versionId: "sample-version" },
      presentation: { did: "did:webvh:sample", missing: "version", versionId: "sample-version" } },
    { conformance: "T9-145(b)", missing: { kind: "sat", id: "did:btco:reg:3" },
      presentation: { did: "did:btco:reg:3", missing: "sat" } },
  ] as const) {
    test(`${row.conformance}, T9-153, T9-155: classified earlier evidence survives JSON and blocks transfer only`, () => {
      const report = buyerReport();
      const at = (height: number) => ({ height, txIndex: 0, inscriptionIndex: 0 });
      const earlier = { sat: "did:btco:reg:2", inscription: "sample-publication", missing: [row.missing] };
      report.bitcoin!.undecidedEarlierAnchors = earlierAnchorReports(
        [{ ...earlier, first: at(10), final: at(11) }],
        { sat: "did:btco:reg:1", final: at(20) },
      );
      const decoded = JSON.parse(JSON.stringify(report)) as Report;
      expect(decoded.bitcoin).toMatchObject({
        sat: "did:btco:reg:1", holder: { uniqueness: "provisional" },
        conflictingAnchors: [], undecidedEarlierAnchors: [earlier], unverifiable: [],
      });
      expect(decoded.checkpoint).toBe("sample-checkpoint");
      expect(decoded.axes).toMatchObject({ outcome: "verified", bitcoin: "anchored", state: "current" });
      expect(defaultCheck(decoded)).toBe(true);
      expect(transferCheck(decoded)).toBe(false);
      expect(decoded.diagnostics.some((diagnostic) => diagnostic.item.id === earlier.inscription)).toBe(false);
      expect(presentationWarnings(decoded)).toEqual([expect.objectContaining({
        code: "earlier-claim-unchecked", rule: "P9.16", sat: earlier.sat,
        inscription: earlier.inscription, missing: [row.presentation],
        message: expect.stringContaining("The transfer check fails while it remains unchecked."),
      })]);
      expect(JSON.stringify(decoded)).not.toContain("earlier-claim-unchecked");
    });
  }

  test("an older report omitting classification is not sufficient for the new transfer policy", () => {
    const report = buyerReport();
    const { undecidedEarlierAnchors: _absent, ...legacy } = report.bitcoin!;
    const decoded = JSON.parse(JSON.stringify({ ...report, bitcoin: legacy })) as Report;
    expect(defaultCheck(decoded)).toBe(true);
    expect(transferCheck(decoded)).toBe(false);
    expect(buyerTransferResult(decoded)).toEqual({ status: "unavailable", reason: "reverify-report" });
  });
});

test("report projection keeps all independently classified earlier entries from a sat in first-position order", () => {
  const at = (height: number) => ({ height, txIndex: 0, inscriptionIndex: 0 });
  const row = (sat: string, inscription: string, first: number, final = first) => ({
    sat, inscription, first: at(first), final: at(final), missing: [],
  });
  const anchor = { sat: "home", final: at(20) };
  const supplied = [
    row("away", "second", 15),
    row("away", "first", 10, 17),
    row("home", "excluded-on-anchor-sat", 9),
    row("away", "after-cutoff", 24),
    row("other", "same-coordinate", 15),
  ];
  const result = earlierAnchorReports(supplied, anchor);
  expect(result.map(({ inscription }) => inscription)).toEqual(["first", "second", "same-coordinate"]);
  expect(earlierAnchorReports([...supplied].reverse(), anchor)).toEqual(result);
  expect(Object.keys(result[0]).sort()).toEqual(["inscription", "missing", "sat"]);
});

test("normalized continuation gathers missing evidence and stops at a decisive row", () => {
  const visits: string[] = [];
  const rows = continueBuyerClassification({ pub: "first", lacking: ["request-one"] }, [],
    ["irrelevant", "request-other", "second", "decisive", "not-visited"],
    (pub) => {
      visits.push(pub);
      if (pub === "request-other") return { state: "other", missing: ["request-two"] };
      if (pub === "second") return { state: "same", missing: ["request-three"] };
      if (pub === "decisive") return { state: "other", missing: [] };
      return { state: "excluded" };
    }, new BuyerClassificationBudget(5, 3));
  expect(visits).toEqual(["irrelevant", "request-other", "second", "decisive"]);
  expect(rows).toEqual([
    { pub: "first", lacking: ["request-one"] },
    { pub: "second", lacking: ["request-two", "request-three"] },
  ]);
});

test("shared classification budget does not emit a false complete report", () => {
  const budget = new BuyerClassificationBudget(3, 2);
  const classify = () => ({ state: "same" as const, missing: ["request"] });
  expect(continueBuyerClassification({ pub: "first", lacking: ["one"] }, [],
    [], classify, budget)).toHaveLength(1);
  expect(continueBuyerClassification({ pub: "next", lacking: ["two"] }, [],
    ["additional"], classify, budget)).toBeNull();
  const report = buyerReport();
  const unavailable = unavailableBuyerReport(report.axes);
  expect(unavailable).toEqual({ status: "unavailable", reason: "classification-budget-exhausted", defaultPassed: true });
  expect(structuredClone(unavailable)).toEqual(unavailable);
  expect(JSON.parse(JSON.stringify(unavailable))).toEqual(unavailable);
  expect("report" in unavailable).toBe(false);
  expect(() => requireVerificationReport(unavailable)).toThrow("Buyer evidence classification did not complete");
  expect(requireVerificationReport(verifiedBuyerReport(report))).toEqual(report);
});

test("visit exhaustion does not call the classification callback", () => {
  const budget = new BuyerClassificationBudget(1, 2);
  let calls = 0;
  expect(continueBuyerClassification({ pub: "first", lacking: ["one"] }, [],
    ["additional"], () => { ++calls; return { state: "excluded" }; }, budget)).toBeNull();
  expect(calls).toBe(0);
});

test("same-tip reads preserve a known outpoint with no address", () => {
  const outpoint = `${"a".repeat(64)}:5`;
  const read: SatRead = { sat: "did:btco:reg:1", index: "index-one", complete: true, inscriptions: [], holder: { address: null, outpoint } };
  expect(mergeSat(read.sat, [read, { ...read, index: "index-two" }], 1)).toMatchObject({
    disputed: false,
    holder: { address: null, outpoint },
  });
  expect(mergeSat(read.sat, [{ ...read, holder: null }], 1)).toMatchObject({
    disputed: false,
    holder: { address: null, outpoint: null },
  });
  expect(mergeSat(read.sat, [
    read, { ...read, index: "index-two", holder: { address: null, outpoint: `${"b".repeat(64)}:5` } },
  ], 1).disputed).toBe(true);
  const tipOne = { height: 20, hash: "a".repeat(64) };
  const otherHash = { height: 20, hash: "b".repeat(64) };
  expect(mergeSat(read.sat, [{ ...read, tip: tipOne }, { ...read, tip: otherHash }], 1).disputed).toBe(true);
  expect(mergeSat(read.sat, [{ ...read, tip: tipOne }, read], 1).disputed).toBe(false);
});

test("the current holder format rejects sentinel and noncanonical output text", () => {
  const txid = "a".repeat(64);
  expect(isOutputOutpoint(`${txid}:0`)).toBe(true);
  expect(isOutputOutpoint(`${txid}:4294967295`)).toBe(true);
  for (const notOutput of [
    `${"0".repeat(64)}:0`, `${"0".repeat(64)}:4294967295`,
    `${txid}:00`, `${txid}:4294967296`, `${txid}:0\n`, `${txid.toUpperCase()}:0`,
  ]) expect(isOutputOutpoint(notOutput)).toBe(false);
});

test("known current-output signer warnings carry the wire code without changing either verdict", () => {
  const report = buyerReport();
  const tip = { height: 40, hash: "a".repeat(64) };
  const holder = { outpoint: `${"a".repeat(64)}:4`, tip };
  const known = "did:btco:reg:12";
  const stale = { ...tip, hash: "b".repeat(64) };
  const findings = signerSatWithHolderWarnings(holder, new Map([
    [known, holder],
    ["did:btco:reg:13", { outpoint: holder.outpoint, tip: stale }],
    ["did:btco:reg:14", { outpoint: null, tip }],
    ["did:btco:reg:15", { outpoint: `${"a".repeat(64)}:5`, tip }],
  ]));
  expect(findings).toEqual([expect.objectContaining({
    code: "signer-sat-with-holder", rule: "P5.13", item: { kind: "sat", id: known },
  })]);
  report.diagnostics.push(...findings);
  expect(defaultCheck(report)).toBe(true);
  expect(transferCheck(report)).toBe(true);
});
