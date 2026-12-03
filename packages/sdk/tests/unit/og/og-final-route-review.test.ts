import { expect, test } from "bun:test";
import type { Grant, OgState } from "@originals/vh/og";
import type { ChainBackend, OrdExplorer } from "../../../src/og/chain.js";
import { admittedRouteSigners, approveFinalRoute, readFinalRoute } from "../../../src/og/final-route-review.js";

const a = { warnings: [{ did: "did:btco:reg:5001", final: true }], fingerprint: "mock-route-a" };
const b = { warnings: [{ did: "did:btco:reg:5002", final: false }], fingerprint: "mock-route-b" };
const finalOutpoint = `${"ab".repeat(32)}:0`;


const say = () => {};

test("known warning is explicit, names the DID, and cannot proceed without affirmative confirmation", async () => {
  const lines: string[] = [];
  const input = { read: async () => a, finalOutpoint, say: (s: string) => lines.push(s) };
  await expect(approveFinalRoute(input)).rejects.toThrow(/not confirmed/);
  expect(lines[0]).toContain("did:btco:reg:5001");
  expect(lines[0]).toContain("would share the final holder output");
  await expect(approveFinalRoute({ ...input, confirmWarning: async (q) => {
    expect(q).toContain(finalOutpoint);
    return false;
  } })).rejects.toThrow(/not confirmed/);
});

test("confirmed matching route is reusable; a changed route must be confirmed and rechecked", async () => {
  let prompts = 0;
  const opts = { finalOutpoint, say, confirmWarning: async () => { prompts++; return true; } };
  expect(await approveFinalRoute({ ...opts, read: async () => a })).toBe(a.fingerprint);
  expect(await approveFinalRoute({ ...opts, read: async () => a, previous: a.fingerprint })).toBe(a.fingerprint);
  expect(prompts).toBe(1);
  expect(await approveFinalRoute({ ...opts, read: async () => b, previous: a.fingerprint })).toBe(b.fingerprint);
  expect(prompts).toBe(2);
  const observations = [a, b];
  await expect(approveFinalRoute({ ...opts, read: async () => observations.shift()! })).rejects.toThrow(/routing changed/);
});

test("a failed observation after approval stays failed", async () => {
  let reads = 0;
  await expect(approveFinalRoute({
    finalOutpoint, say, confirmWarning: async () => true,
    read: async () => { if (++reads === 1) return a; throw new Error("routing evidence unavailable"); },
  })).rejects.toThrow(/unavailable/);
});

test("checked ordered ranges distinguish final co-residency from input-only co-residency", async () => {
  const txid = "ab".repeat(32);
  const fundingOutpoint = `${txid}:0`;
  const route = {
    funding: { txid, vout: 0, amount: "8", sat: "100" },
    reveal: { fundingAddress: "unused-fixture" },
  } as Parameters<typeof readFinalRoute>[0];
  const signer = (sat: number) => {
    const did = `did:btco:reg:${sat}`;
    return { did, versionId: "mock-version", verificationMethod: `${did}#key` };
  };
  const grant = (sat: number): Grant => ({ did: signer(sat).did, name: true, metadata: false, resource: false });
  const original: OgState = {
    id: "did:og:fixture", operation: "create", author: signer(500),
    asset: { name: "Fixture", status: "active", network: "regtest", aliases: [], editors: [grant(201), grant(203)],
      resource: { mediaType: "text/plain", size: 2, digest: "fixture" } },
    transitions: [],
  };
  const admitted = admittedRouteSigners([
    original,
    { ...original, operation: "update", editor: signer(201) },
    { ...original, operation: "update", asset: { ...original.asset, editors: [grant(202)] } },
  ]);
  expect(admitted).toEqual([signer(201).did, signer(202).did, signer(500).did]);
  expect(() => admittedRouteSigners([original, { ...original, operation: "update", editor: signer(204) }])).toThrow(/not granted/);
  const plan = {
    funding: fundingOutpoint, final: finalOutpoint, fingerprint: "mock-immutable-plan",
    amount: 8n, sat: 100n, retained: 5n,
    signers: admitted.map((did) => ({ did, sat: BigInt(did.split(":").at(-1)!) })),
  };
  const chain = {
    tip: async () => ({ height: 30, hash: "tip" }),
    utxos: async () => [{ txid, vout: 0, value: 8n, confirmations: 3 }],
    isOutpointUnspent: async () => true,
  } as unknown as ChainBackend;
  const ord = {
    height: async () => 30, blockhash: async () => "tip",
    output: async () => ({ outpoint: fundingOutpoint, indexed: true, spent: false, value: 8, sat_ranges: [[100, 103], [200, 205]] }),
  } as unknown as OrdExplorer;
  const observed = await readFinalRoute(route, plan, chain, ord);
  expect(observed.warnings).toEqual([
    { did: "did:btco:reg:201", final: true },
    { did: "did:btco:reg:202", final: false },
  ]);
  const shown: string[] = [];
  await expect(approveFinalRoute({ read: async () => observed, finalOutpoint, say: (s) => shown.push(s) })).rejects.toThrow(/not confirmed/);
  expect(shown[0]).toContain(signer(201).did);
  expect(shown[0]).toContain(signer(202).did);
  expect(shown[0]).not.toContain(signer(203).did);
});
