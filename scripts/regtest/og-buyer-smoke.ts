/** Ordinary one-anchor buyer smoke. Disposable loopback Core/ord only. */
import { strict as assert } from "node:assert";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { btcoDid } from "@originals/vh/og";
import { loadState, stepAuthor, stepBroadcast, stepFund, stepPrepare, type Ctx } from "../../packages/sdk/src/og/anchor.js";
import { CoreRpcBackend, OrdExplorer } from "../../packages/sdk/src/og/chain.js";
import { generateKeyFile } from "../../packages/sdk/src/og/keys.js";
import { startRegtest } from "./environment.js";

const stateDir = await mkdtemp(join(tmpdir(), "originals-buyer-smoke-"));
try {
  const env = await startRegtest({ indexAddresses: false });
  try {
    const chain = new CoreRpcBackend(env.rpcUrl, env.rpcAuth);
    const ord = new OrdExplorer(env.ordUrl);
    assert.equal(new URL(env.rpcUrl).hostname, "127.0.0.1");
    assert.equal(new URL(env.ordUrl).hostname, "127.0.0.1");
    const keyFile = join(stateDir, "ephemeral-keys.json");
    generateKeyFile(keyFile);
    const ctx: Ctx = {
      stateDir, keyFile, network: "regtest", chain, ord, pollMs: 50, timeoutMs: 15_000,
      io: { say() {}, confirm: async () => true, sleep: (ms) => Bun.sleep(ms) },
      fetchAuthorLog: async () => loadState(stateDir, "regtest").author?.log ?? null,
    };
    const file = join(stateDir, "ordinary.md");
    await writeFile(file, "# Ordinary buyer smoke\n");
    await stepAuthor(ctx, { name: "buyer-smoke", domain: "example.invalid" });
    const holder = await env.rpc<string>("getnewaddress", ["", "bech32m"], "originals-regtest");
    const prepared = await stepPrepare(ctx, { file, holder, mediaType: "text/markdown", body: "full" });
    assert(prepared.reveal);
    await env.fund(prepared.reveal.fundingAddress, Number(prepared.reveal.fundingAmount) / 1e8);
    const funded = await stepFund(ctx, { yes: true });
    assert(funded.funding && funded.author && funded.original);
    const result = await stepBroadcast(ctx);
    assert(result.signed);
    await env.mine(6);
    const expected = `${result.signed.txids.at(-1)}:0`;
    const cli = fileURLToPath(new URL("../../packages/sdk/dist/og/cli.js", import.meta.url));
    const run = async (outpoint: string) => {
      const child = Bun.spawn([
        "node", cli, "buyer", "--sat", btcoDid("regtest", funded.funding!.sat),
        "--original", funded.original!.genesis.state.id as string,
        "--expected-outpoint", outpoint, "--signer-logs", join(stateDir, "did.jsonl"), "--json",
        "--rpc-url", env.rpcUrl, "--rpc-auth", env.rpcAuth, "--ord", env.ordUrl,
      ], { stdout: "pipe", stderr: "pipe" });
      const [code, stdout, stderr] = await Promise.all([
        child.exited, new Response(child.stdout).text(), new Response(child.stderr).text(),
      ]);
      assert.equal(stderr, "");
      return { code, result: JSON.parse(stdout) };
    };
    const { code, result: matched } = await run(expected);
    assert.equal(code, 0);
    assert.equal(matched.publicationHistory.status, "passes");
    assert.equal(matched.purchaseOutput.result, "matches");
    assert.equal(matched.report.bitcoin.holder.outpoint, expected);
    assert.deepEqual(matched.signerWarnings, []);
    const { code: mismatchCode, result: mismatch } = await run(`${funded.funding.txid}:${funded.funding.vout}`);
    assert.equal(mismatchCode, 1);
    assert.equal(mismatch.publicationHistory.status, "passes");
    assert.equal(mismatch.purchaseOutput.result, "does-not-match");
    console.log("Ordinary buyer smoke PASS: publication history and exact current output are distinct.");
    console.log(JSON.stringify({ versions: env.versions, height: matched.report.evidence.tip.height, history: matched.publicationHistory, expected: matched.purchaseOutput, oldFunding: mismatch.purchaseOutput }, null, 2));
  } finally {
    await env.stop();
    await rm(env.dataDir, { recursive: true, force: true });
  }
} finally {
  await rm(stateDir, { recursive: true, force: true });
}
