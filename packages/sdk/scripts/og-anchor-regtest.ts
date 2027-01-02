// End-to-end regtest run of the did:og anchoring command (plan 051): Bitcoin Core and ord
// 0.29.x on regtest in a temporary directory, a local HTTP server standing in for the
// author DID's host, and the command's own steps: author, prepare, fund, broadcast, verify.
// The inscriptions carry no signer history (D22): verify resolves the author's did.jsonl from
// that host and supplies it to the verifier as the resolved signer history.
// Run: bun packages/sdk/scripts/og-anchor-regtest.ts [--image | --large | --print] [--keep]
// --print: the Print mainnet runbook's path (docs/release/print-mainnet-runbook.md), end to end: author --adopt of
// a DID already published, prepare at the live rate (no --fee-rate) under --max-fee-rate, fund with exactly what
// prepare asks, broadcast, verify; then its Recovery section: anchor sweep after a funded-then-aborted run, after a
// short payment, and after funding with a sat that already carries an Original (refused by fund, P9.34).
// Regtest only; nothing outside the temporary directory is written except the run record.
import assert from 'node:assert/strict';
import { OrdExplorer } from '../src/og/chain.js';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { generateKeyFile, readKeyFile } from '../src/og/keys.js';
import { createAuthorDid } from '../src/og/author-did.js';
import { FeeRateTooHighError, loadState, saveState, stepAdoptAuthor, stepAuthor, stepBroadcast, stepFund, stepPrepare, stepSweep, stepVerify, type Ctx } from '../src/og/anchor.js';
import { freePort, sleep, startRegtest } from './og-regtest-harness.js';

const image = process.argv.includes('--image');
// --large: a 348,000-byte version inscribed in full, so the publication is in parts on one sat (P9.32).
const large = process.argv.includes('--large');
const keep = process.argv.includes('--keep');
const print = process.argv.includes('--print');
const log = (...a: unknown[]) => console.log('[og-regtest]', ...a);
let httpServer: ReturnType<typeof Bun.serve> | undefined;

async function main() {
  const rt = await startRegtest({ label: 'og-anchor-regtest', keep });
  const { tmp, core, ord, mine, ordSync } = rt;
  const w = rt.wallet;
  const bitcoindVersion = rt.versions.bitcoind, ordVersion = rt.versions.ord;
  log(bitcoindVersion, '/', ordVersion, '/', tmp);
  const httpPort = await freePort();
  try {
  // The author DID's host: serves whatever did.jsonl the test publishes, like originals.build would.
  const served = new Map<string, string>();
  httpServer = Bun.serve({ port: httpPort, hostname: '127.0.0.1', fetch: (req) => {
    const body = served.get(new URL(req.url).pathname);
    return body ? new Response(body, { headers: { 'content-type': 'application/jsonl', 'access-control-allow-origin': '*' } }) : new Response('not found', { status: 404 });
  } });

  const stateDir = join(tmp, 'state');
  const keyFile = join(tmp, 'author-keys.json');
  generateKeyFile(keyFile);
  const holder = await w<string>('getnewaddress', ['', 'bech32m']);
  let blocksAfterBroadcast = false;
  const ctx: Ctx = {
    stateDir, keyFile, network: 'regtest', chain: core, ord, pollMs: 200, timeoutMs: 120_000,
    io: {
      say: (l) => console.log('   ', l),
      confirm: async () => true,
      sleep: async (ms) => { if (blocksAfterBroadcast) { await mine(1); await ordSync(); } await sleep(ms); },
    },
    // did:webvh resolves over HTTPS; this host is local, so the same path is fetched over HTTP, with no redirects.
    fetchAuthorLog: async (url) => {
      const path = new URL(url).pathname;
      const r = await fetch(`http://127.0.0.1:${httpPort}${path}`, { redirect: 'error' });
      return r.ok ? r.text() : null;
    },
  };

  // 1. author: a new did:webvh at localhost:<port>:authors:regtest-author; publish it, then it resolves.
  // --print: the DID is published first (as Brian's is on originals.build), then adopted.
  const published = print ? await createAuthorDid(readKeyFile(keyFile).keys, { domain: `og-regtest.localhost:${httpPort}`, path: ['authors', 'print-author'] }) : undefined;
  if (published) served.set(new URL(published.url).pathname, published.log);
  const adopt = async (dir: string) => {
    const c = { ...ctx, stateDir: dir };
    await assert.rejects(stepAdoptAuthor(c, published!.url.replace('print-author', 'someone-else')), /not served/);
    return stepAdoptAuthor(c, published!.url);
  };
  const s0 = published ? await adopt(stateDir)
    : await stepAuthor({ ...ctx, io: { ...ctx.io, confirm: async () => { const s = loadState(stateDir, 'regtest'); served.set(new URL(s.author!.url).pathname, s.author!.log); return true; } } }, { name: 'regtest-author', domain: `og-regtest.localhost:${httpPort}` });
  log(published ? 'author adopted' : 'author', s0.author!.did, s0.author!.url);
  if (published) assert.equal(s0.author!.versionId, published.versionId);

  // 2. prepare: an Original from a file.
  const file = join(tmp, image ? 'harbor.png' : 'field-notes.md');
  let mediaType = 'text/markdown';
  if (image) {
    const { encode } = await import('@jsquash/png');
    const px = new Uint8ClampedArray(96 * 64 * 4).map((_, i) => (i % 4 === 3 ? 255 : (i * 7) % 256));
    writeFileSync(file, new Uint8Array(await encode({ data: px, width: 96, height: 64, colorSpace: 'srgb' } as ImageData)));
    mediaType = 'image/png';
  } else if (large) {
    let t = '# Field notes\n\n';
    for (let i = 1; t.length < 348_000; i++) t += `Observation ${String(i).padStart(5, '0')}: the tide was lower than the day before.\n`;
    writeFileSync(file, t.slice(0, 347_999) + '\n');
  } else writeFileSync(file, '# Field notes\n\nAnchored on regtest by the originals-og command.\n');
  const prepareOpts = { file, mediaType, name: image ? 'Harbor at dawn' : 'Field notes', body: image ? 'preview' : 'full' as const, holder };
  let s1;
  if (print) {
    // The live rate (Core: 2 sat/vB) above a cap of 1 stops prepare with nothing saved; within a cap of 10 it is locked in.
    await assert.rejects(stepPrepare({ ...ctx, maxFeeRate: 1 }, prepareOpts), FeeRateTooHighError);
    assert.equal(loadState(stateDir, 'regtest').reveal, undefined);
    ctx.maxFeeRate = 10;
    s1 = await stepPrepare(ctx, prepareOpts);
    assert.equal(s1.reveal!.feeRate, 2);
    log('--max-fee-rate: prepare stopped above a cap of 1, then locked in the live rate 2 under a cap of 10');
  } else s1 = await stepPrepare(ctx, { ...prepareOpts, feeRate: 2 });

  // 3. fund: the owner's wallet sends the exact amount; one confirmation.
  const amount = Number(BigInt(s1.reveal!.fundingAmount)) / 1e8;
  const fundTxid = await w<string>('sendtoaddress', [s1.reveal!.fundingAddress, amount]);
  log('funded', fundTxid, `${s1.reveal!.fundingAmount} sats`);
  await mine(1); await ordSync();
  await stepFund(ctx, { yes: true });

  // This ordinary funding output is real to disposable regtest. Simulate only
  // an unavailable ord response and prove no commit is submitted to Core.
  const withoutRanges = new OrdExplorer(ord.base, (async (url, init) => {
    const response = await fetch(url, init);
    if (!response.ok || !String(url).includes('/output/')) return response;
    const output = await response.json();
    return Response.json({ ...output, sat_ranges: null });
  }) as typeof fetch);
  await assert.rejects(stepBroadcast({ ...ctx, ord: withoutRanges }), /routing evidence unavailable/);
  const blocked = loadState(stateDir, 'regtest');
  assert.equal(blocked.routeApproval, undefined);
  assert.equal(blocked.broadcast, undefined);
  assert.equal(await core.txConfirmations(blocked.signed!.txids[0]), null);
  log('T5-063: incomplete routing stopped before the first commit');


  // 4. broadcast; 5. verify (each wait mines a block on regtest).
  await stepBroadcast(ctx);
  blocksAfterBroadcast = true;
  const run = await stepVerify(ctx, { out: join(tmp, 'last-run.json') });
  const recovery = print && run.passed ? await recover() : undefined;
  const record = { gate: 'originals-og anchor on regtest (plan 051)', date: new Date().toISOString().slice(0, 10), bitcoind: bitcoindVersion, ordBinaryVersion: ordVersion, image, large, print, ...(recovery ? { recovery } : {}), ...run };
  const out = process.env.OG_REGTEST_RECEIPT ?? join(import.meta.dir, `og-anchor-regtest.last-run${image ? '.image' : large ? '.large' : print ? '.print' : ''}.json`);
  writeFileSync(out, JSON.stringify(record, null, 2) + '\n');
  log(run.passed ? 'PASS' : 'FAIL', 'wrote', out);
  if (!run.passed) { console.error(JSON.stringify(run.report, null, 2)); process.exitCode = 1; }

  // The runbook's Recovery section: each case in its own state directory, swept to a fresh wallet address.
  async function recover() {
    blocksAfterBroadcast = false;
    const results: Record<string, unknown> = {};
    const fresh = async (name: string) => {
      const dir = join(tmp, `recover-${name}`);
      await adopt(dir);
      const c: Ctx = { ...ctx, stateDir: dir, timeoutMs: 3_000 };
      const s = await stepPrepare(c, prepareOpts);
      return { c, s, want: BigInt(s.reveal!.fundingAmount) };
    };
    const sweepTo = async (c: Ctx, name: string) => {
      const dest = await w<string>('getnewaddress', ['', 'bech32m']);
      const preview = await stepSweep(c, { to: dest });
      assert.equal(preview.sent, false);
      assert.equal(await core.txConfirmations(preview.txid), null); // a preview sends nothing
      const sent = await stepSweep(c, { to: dest, send: true });
      assert.equal(sent.txid, preview.txid);
      await mine(1); await ordSync();
      const got = await core.utxos(dest);
      assert.equal(got.length, 1);
      assert.equal(got[0].value, sent.amount);
      assert.deepEqual(await core.utxos(loadState(c.stateDir, 'regtest').reveal!.fundingAddress), []);
      await assert.rejects(stepSweep(c, { to: dest }), /already swept/);
      await assert.rejects(stepFund({ ...c, io: { ...c.io, confirm: async () => true } }, { yes: true }), /was swept/);
      log(`recovery ${name}: swept ${sent.amount} sats (fee ${sent.fee}) to ${dest} in ${sent.txid}`);
      return { dest, txid: sent.txid, amount: String(sent.amount), fee: String(sent.fee), outpoint: `${got[0].txid}:${got[0].vout}` };
    };

    // 1. Funded, fund ran (the anchoring entry is signed), then aborted before broadcast.
    {
      const { c, s, want } = await fresh('aborted');
      await w('sendtoaddress', [s.reveal!.fundingAddress, Number(want) / 1e8]);
      await mine(1); await ordSync();
      await stepFund(c, { yes: true });
      results.aborted = await sweepTo(c, 'funded-then-aborted');
    }
    // 2. A short payment: fund keeps waiting for the full amount and times out; the short output is swept.
    {
      const { c, s, want } = await fresh('short');
      await w('sendtoaddress', [s.reveal!.fundingAddress, Number(want - 1000n) / 1e8]);
      await mine(1); await ordSync();
      await assert.rejects(stepFund(c, { yes: true }), /timed out waiting for the funding output/);
      assert.equal(loadState(c.stateDir, 'regtest').funding, undefined);
      results.short = await sweepTo(c, 'short payment');
    }
    // 3. The funding output's first sat already carries an Original (the one just inscribed): fund refuses it
    //    (P9.34); the sweep returns it, still the first sat of the swept output.
    {
      const { c, s, want } = await fresh('taken-sat');
      const final = loadState(stateDir, 'regtest');
      const held = (await core.utxos(holder))[0];
      const takenSat = BigInt(final.funding!.sat);
      assert.equal(await ord.firstSat(`${held.txid}:${held.vout}`), takenSat);
      const big = (await w<Array<{ txid: string; vout: number; amount: number }>>('listunspent', [1])).find((u) => u.amount >= 1)!;
      const change = await w<string>('getnewaddress', ['', 'bech32m']);
      const inSats = held.value + BigInt(Math.round(big.amount * 1e8));
      const psbt = await w<string>('createpsbt', [[{ txid: held.txid, vout: held.vout }, { txid: big.txid, vout: big.vout }],
        [{ [s.reveal!.fundingAddress]: Number(want) / 1e8 }, { [change]: Number(inSats - want - 5000n) / 1e8 }]]);
      const signed = await w<{ psbt: string; complete: boolean }>('walletprocesspsbt', [psbt]);
      const fin = await core.rpc<{ hex: string; complete: boolean }>('finalizepsbt', [signed.psbt]);
      assert.ok(fin.complete);
      await core.rpc('sendrawtransaction', [fin.hex]);
      await mine(1); await ordSync();
      await assert.rejects(stepFund(c, { yes: true }), /already carries an Originals inscription/);
      assert.equal(loadState(c.stateDir, 'regtest').funding, undefined);
      const swept = await sweepTo(c, 'taken sat');
      assert.equal(await ord.firstSat(swept.outpoint), takenSat);
      results.takenSat = { ...swept, sat: String(takenSat) };
    }
    // Never once a commit was sent: the main run's state refuses a sweep.
    await assert.rejects(stepSweep(ctx, { to: holder }), /a commit from this state was sent/);
    log('recovery: a sweep is refused once a commit was sent');
    // The same state as a 3b backup would restore it: no local record of the commit. The chain check refuses.
    const restored = join(tmp, 'restored-3b');
    mkdirSync(restored, { mode: 0o700 });
    const early = loadState(stateDir, 'regtest');
    delete early.signed; delete early.broadcast; delete early.routeApproval;
    saveState(restored, early);
    await assert.rejects(stepSweep({ ...ctx, stateDir: restored }, { to: holder, send: true }), /do not sweep: .*already spent.*Finish with broadcast, or ask/);
    log('recovery: a state restored without the commit record is refused by the chain check (M2)');
    return results;
  }
  } finally {
    httpServer?.stop(true);
    rt.cleanup();
  }
}

main().catch((e) => { console.error('[og-regtest] FAIL', e?.stack ?? e); process.exitCode = 1; });
