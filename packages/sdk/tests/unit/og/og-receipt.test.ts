// The anchoring command's receipt (last-run.json): the holder is the one observed at the verified
// tip (P9.11), kept apart from the reveal destination, and the transfer check depends only on the
// publications' depth (P7.22, T7-074). Driven through stepVerify with stub chain and ord backends.
import { describe, expect, test } from 'bun:test';
import { randomBytes } from 'node:crypto';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import * as btc from '@scure/btc-signer';
import { schnorr } from '@noble/curves/secp256k1.js';
import { parseTransaction } from '@originals/vh/og';
import { generateKeyFile } from '../../../src/og/keys.js';
import { createAuthorDid } from '../../../src/og/author-did.js';
import { anchoringPublication, createAnchoringEntry, createGenesis, type AuthorRef } from '../../../src/og/original.js';
import { fundingAddress, hex, scureNetwork, signChain, sweepTx } from '../../../src/og/inscribe.js';
import { FeeRateTooHighError, authorWarnings, loadState, saveState, stepBroadcast, stepFund, stepPrepare, stepSweep, stepVerify, type AnchorState, type Ctx } from '../../../src/og/anchor.js';
import { knownSignerSatSharesHolderOutput, matchExpectedPurchaseOutput, readSatEvidence } from '../../../src/og/evidence.js';
import { args, buyerCommand, confirmations, describeBuyerCheck, main } from '../../../src/og/cli.js';
import { PassThrough } from 'node:stream';
import { checkBuyer } from '../../../src/og/buyer.js';
import type { ChainBackend, OrdExplorer } from '../../../src/og/chain.js';

const addr = (fill: number, network: 'regtest' | 'mainnet' = 'regtest') => btc.p2tr(schnorr.getPublicKey(new Uint8Array(32).fill(fill)), undefined, scureNetwork(network)).address!;

describe('anchoring receipt (P9.11, T7-074)', () => {
  /** An anchored Original read back through stub backends; `served` is what the author's URL returns. */
  async function receipt(dir: string, served: (log: string) => string | null, ordHeight: () => number = () => 309, observedAddress = true, ordHash: () => string = () => 'f'.repeat(64), satRanges: Array<[number, number]> | null = [[20, 22], [5000, 5002]], sat = 5000n) {
      const keyFile = join(dir, 'keys.json');
      const keys = generateKeyFile(keyFile);
      const a = await createAuthorDid(keys, { path: ['authors', 'receipt'], now: new Date('2026-11-22T00:00:00Z') });
      const author: AuthorRef = { did: a.did, verificationMethod: a.verificationMethod, versionId: a.versionId, log: a.log, signer: keys.assertion };
      const bytes = new TextEncoder().encode('# Receipt\n');
      const file = join(dir, 'notes.md');
      await Bun.write(file, bytes);
      const genesis = await createGenesis({ name: 'Receipt', bytes, mediaType: 'text/markdown', network: 'regtest', author });
      const anchoring = await createAnchoringEntry(genesis, { sat, network: 'regtest', body: 'full', author });
      const parts = anchoringPublication([genesis, anchoring], bytes);
      const revealDestination = addr(2);
      const observedHolder = observedAddress ? addr(3) : null;
      const holderOutpoint = `${'cd'.repeat(32)}:0`;
      const secret = new Uint8Array(32).fill(9);
      const signed = signChain({ secret, network: 'regtest', envelopes: parts.map((p) => p.envelope), holder: revealDestination, feeRate: 2, funding: { txid: 'ab'.repeat(32), vout: 0, amount: 100_000n } });
      const state: AnchorState = {
        version: 1, network: 'regtest',
        author: { did: a.did, url: a.url, log: a.log, verificationMethod: a.verificationMethod, versionId: a.versionId, resolved: true },
        original: { file, name: 'Receipt', mediaType: 'text/markdown', digest: genesis.state.transitions[0].to, size: bytes.length, body: 'full', previewMessage: '', genesis },
        reveal: { secretHex: '09'.repeat(32), fundingAddress: 'unused', fundingAmount: '100000', holder: revealDestination, feeRate: 2, postage: '1000', estimatedParts: parts.length, estimatedFees: [] },
        funding: { txid: 'ab'.repeat(32), vout: 0, amount: '100000', sat: sat.toString() },
        anchoringEntry: anchoring,
        signed: { hex: signed.hex, txids: signed.txids, postage: signed.postage.toString(), fees: signed.fees.map(String), parts: parts.length },
      };
      saveState(dir, state);

      // The reveal was mined at height 300; the tip is 309, so the publication is 10 deep. The sat has since
      // moved to B by a transaction with one confirmation, which the explorer reports as its output (P9.11).
      const revealTxid = signed.txids.at(-1)!;
      const hexById = new Map(signed.txids.map((t, k) => [t, signed.hex[k]]));
      const chain: ChainBackend = {
        name: 'stub-chain', utxos: async () => [], broadcast: async () => '', feeRate: async () => 2,
        txHex: async (txid) => hexById.get(txid)!,
        txConfirmations: async () => 10,
        tip: async () => ({ height: 309, hash: 'f'.repeat(64) }),
        blockTxids: async () => ['00'.repeat(32), ...signed.txids.slice(1)],
      };
      const ids = signed.txids.slice(1).map((t) => `${t}i0`);
      const ord = {
        base: 'stub-ord', version: async () => '0.29.1', height: async () => ordHeight(), blockhash: async () => ordHash(),
        satInscriptions: async () => ids,
        inscription: async (id: string) => ({ id, height: 300, sat: Number(sat), satpoint: `${holderOutpoint}:${2n + sat - 5000n}`, metaprotocol: 'og', content_type: id.startsWith(revealTxid) ? 'text/markdown' : null }),
        output: async () => ({ address: observedHolder, outpoint: holderOutpoint, spent: false, inscriptions: ids, sat_ranges: satRanges }),
        firstSat: async () => sat,
      } as unknown as OrdExplorer;
      const said: string[] = [];
      const ctx: Ctx = {
        stateDir: dir, keyFile, network: 'regtest', chain, ord, pollMs: 1, timeoutMs: 5_000,
        io: { say: (l) => said.push(l), confirm: async () => true, sleep: async () => {} },
        fetchAuthorLog: async () => served(a.log),
      };
      const run = await stepVerify(ctx, { out: join(dir, 'last-run.json') });
      return { run, said, a, signed, revealTxid, revealDestination, observedHolder, holderOutpoint, ctx };
  }

  test('reveal destination A, observed holder B: the run passes and records the two roles distinctly', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'og-receipt-'));
    try {
      const { run, said, a, signed, revealTxid, revealDestination, observedHolder, holderOutpoint } = await receipt(dir, (log) => log);
      // D22: the author's log comes from its URL, supplied as the resolved signer history.
      expect(run.report!.signers).toEqual([expect.objectContaining({ did: a.did, role: 'author', source: a.url, obtained: run.publicHost.obtained, freshness: 'not-established' })]);
      expect(run.publicHost).toMatchObject({ served: true, verifies: true, reachesNamedVersions: true });
      expect(run.warnings).toEqual([]);
      expect(parseTransaction(signed.hex.at(-1)!).txid).toBe(revealTxid);
      expect(run.report!.bitcoin?.holder).toMatchObject({ address: observedHolder, outpoint: holderOutpoint });
      expect(run.holderOutpoint).toBe(holderOutpoint);
      expect(run.holderOutpoint).not.toBe(`${revealTxid}:0`);
      expect(run.holder).toBe(observedHolder);
      expect(run.revealDestination).toBe(revealDestination);
      expect(run.holder).not.toBe(run.revealDestination);
      expect(run.transferCheck).toBe(true);
      expect(run.passed).toBe(true);
      const record = JSON.parse(readFileSync(join(dir, 'last-run.json'), 'utf8'));
      expect(record).toMatchObject({ holder: observedHolder, revealDestination, passed: true });
      expect(said.some((l) => l.includes(`holder at the tip ${observedHolder}`))).toBe(true);
      expect(said.some((l) => l.includes(`no longer at the reveal destination ${revealDestination}`))).toBe(true);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  test('known current output survives when the index has no decodable address', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'og-receipt-no-address-'));
    try {
      const { run, said, holderOutpoint } = await receipt(dir, (log) => log, () => 309, false);
      expect(run.report!.bitcoin?.holder).toMatchObject({ address: null, outpoint: holderOutpoint });
      expect(run).toMatchObject({ holder: null, holderOutpoint, defaultCheck: true, transferCheck: true, passed: true });
      expect(said.some((line) => line.includes(`address unavailable at ${holderOutpoint}`))).toBe(true);
      expect(said.some((line) => line.includes('no longer at the reveal destination'))).toBe(false);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  test('no attributed output when the index cannot establish the sat at the location', async () => {
    for (const ranges of [null, [[4997, 5000]] as Array<[number, number]>, [[5000, 5004]] as Array<[number, number]>]) {
      const dir = mkdtempSync(join(tmpdir(), 'og-receipt-unattributed-'));
      try {
        // Missing ranges, excluded half-open endpoint, and a range that contains the sat at a different offset.
        const { run, said } = await receipt(dir, (log) => log, () => 309, true, () => 'f'.repeat(64), ranges);
        expect(run.report!.bitcoin?.holder).toMatchObject({ address: null, outpoint: null });
        expect(run).toMatchObject({ holder: null, holderOutpoint: null, defaultCheck: true, transferCheck: true });
        expect(said.some((line) => line.includes('holder at the tip not observed'))).toBe(true);
        expect(said.some((line) => line.includes('no longer at the reveal destination'))).toBe(false);
      } finally {
        rmSync(dir, { recursive: true, force: true });
      }
    }
  });

  test('an output that is spent or lacks read identity is not a current holder', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'og-receipt-output-state-'));
    try {
      const { ctx } = await receipt(dir, (log) => log);
      for (const [label, update] of [
        ['spent', { spent: true }],
        ['other-output', { outpoint: `${'ef'.repeat(32)}:0` }],
        ['unlisted', { inscriptions: [] }],
      ] as const) {
        const ord = { ...ctx.ord, output: async (outpoint: string) => ({ ...await ctx.ord.output(outpoint), ...update }) } as OrdExplorer;
        const run = await stepVerify({ ...ctx, ord }, { out: join(dir, `${label}.json`) });
        expect(run.report!.bitcoin?.holder).toMatchObject({ address: null, outpoint: null });
        expect(run.holderOutpoint).toBeNull();
      }
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  test('index record for a different sat is not relabelled as the requested sat', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'og-receipt-sat-identity-'));
    try {
      const { ctx } = await receipt(dir, (log) => log);
      const state = loadState(dir, 'regtest');
      const ord = {
        ...ctx.ord,
        inscription: async (id: string) => ({ ...await ctx.ord.inscription(id), sat: 5001 }),
      } as OrdExplorer;
      await expect(readSatEvidence({
        original: state.original!.genesis.state.id as string, network: 'regtest', sat: 5000n,
        ord, chain: ctx.chain,
      })).rejects.toThrow('inconsistent with the requested identity or sat');
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  test('expected purchase output matches only the attributed observation for that sat and tip', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'og-receipt-expected-output-'));
    try {
      const { ctx, run, holderOutpoint, revealTxid } = await receipt(dir, (log) => log, () => 309, false);
      const read = await readSatEvidence({
        original: run.original, network: 'regtest', sat: 5000n, ord: ctx.ord, chain: ctx.chain,
      });
      const expected = { sat: run.anchoringAlias, tip: run.tip, outpoint: holderOutpoint };
      expect(matchExpectedPurchaseOutput(read.holderObservation, expected)).toEqual({ result: 'matches' });
      expect(matchExpectedPurchaseOutput(read.holderObservation, { ...expected, outpoint: `${revealTxid}:0` })).toEqual({ result: 'does-not-match', reason: 'different-output' });
      expect(matchExpectedPurchaseOutput(read.holderObservation, { ...expected, tip: { ...run.tip, height: run.tip.height + 1 } })).toEqual({ result: 'unavailable', reason: 'different-tip' });
      expect(matchExpectedPurchaseOutput(read.holderObservation, { ...expected, sat: 'did:btco:reg:5001' })).toEqual({ result: 'unavailable', reason: 'different-sat' });
      expect(matchExpectedPurchaseOutput(read.holderObservation, { ...expected, outpoint: 'not-an-outpoint' })).toEqual({ result: 'unavailable', reason: 'invalid-expected-output' });
      expect(Object.hasOwn(JSON.parse(JSON.stringify(read)), 'holderObservation')).toBe(false);
      expect(matchExpectedPurchaseOutput(structuredClone(read.holderObservation), expected)).toEqual({ result: 'unavailable', reason: 'no-attributed-output' });
      expect(matchExpectedPurchaseOutput(null, expected)).toEqual({ result: 'unavailable', reason: 'no-attributed-output' });
      expect(run.transferCheck).toBe(true);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  test('same-output signer predicate accepts only known independently attributed same-tip reads', async () => {
    const aDir = mkdtempSync(join(tmpdir(), 'og-receipt-anchor-observation-'));
    const bDir = mkdtempSync(join(tmpdir(), 'og-receipt-signer-observation-'));
    try {
      const a = await receipt(aDir, (log) => log);
      const b = await receipt(bDir, (log) => log, () => 309, true, () => 'f'.repeat(64), [[20, 22], [5000, 5002]], 5001n);
      const c = await readSatEvidence({ original: a.run.original, network: 'regtest', sat: 5000n, ord: a.ctx.ord, chain: a.ctx.chain });
      const d = await readSatEvidence({ original: b.run.original, network: 'regtest', sat: 5001n, ord: b.ctx.ord, chain: b.ctx.chain });
      expect(knownSignerSatSharesHolderOutput(c.holderObservation, b.run.anchoringAlias, d.holderObservation)).toBe(true);
      expect(knownSignerSatSharesHolderOutput(c.holderObservation, a.run.anchoringAlias, d.holderObservation)).toBe(false);
      expect(knownSignerSatSharesHolderOutput(c.holderObservation, a.run.anchoringAlias, c.holderObservation)).toBe(false);
      expect(knownSignerSatSharesHolderOutput(c.holderObservation, b.run.anchoringAlias, null)).toBe(false);
      const otherTip = { ...b.ctx.ord, blockhash: async () => 'e'.repeat(64) } as OrdExplorer;
      const stale = await readSatEvidence({ original: b.run.original, network: 'regtest', sat: 5001n, ord: otherTip, chain: b.ctx.chain });
      expect(knownSignerSatSharesHolderOutput(c.holderObservation, b.run.anchoringAlias, stale.holderObservation)).toBe(false);
      const elsewhere = `${'ee'.repeat(32)}:0`;
      const differentOutput = {
        ...b.ctx.ord,
        inscription: async (id: string) => ({ ...await b.ctx.ord.inscription(id), satpoint: `${elsewhere}:3` }),
        output: async () => ({ ...await b.ctx.ord.output(b.holderOutpoint), outpoint: elsewhere }),
      } as OrdExplorer;
      const separate = await readSatEvidence({ original: b.run.original, network: 'regtest', sat: 5001n, ord: differentOutput, chain: b.ctx.chain });
      expect(matchExpectedPurchaseOutput(separate.holderObservation, { sat: b.run.anchoringAlias, tip: b.run.tip, outpoint: elsewhere })).toEqual({ result: 'matches' });
      expect(knownSignerSatSharesHolderOutput(c.holderObservation, b.run.anchoringAlias, separate.holderObservation)).toBe(false);
    } finally {
      rmSync(aDir, { recursive: true, force: true });
      rmSync(bDir, { recursive: true, force: true });
    }
  });

  test('buyer command separates publication history from the exact expected purchase output', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'og-buyer-command-'));
    try {
      const { ctx, run, a, holderOutpoint, revealTxid } = await receipt(dir, (log) => log);
      const suppliedLog = join(dir, 'seller-supplied.jsonl');
      writeFileSync(suppliedLog, a.log);
      const flags = new Map<string, string | true>([
        ['original', run.original], ['sat', run.anchoringAlias], ['expected-outpoint', holderOutpoint],
        ['signer-logs', suppliedLog], ['json', true],
      ]);
      const lines: string[] = [];
      const backend = () => ({ chain: ctx.chain, ord: ctx.ord });
      expect(await buyerCommand(flags, (line) => lines.push(line), backend)).toBe(0);
      expect(JSON.parse(lines[0])).toMatchObject({
        publicationHistory: { status: 'passes' }, purchaseOutput: { result: 'matches' },
        report: { evidence: { tip: run.tip }, bitcoin: { holder: { outpoint: holderOutpoint } } }, signerWarnings: [],
      });
      flags.set('expected-outpoint', `${revealTxid}:0`);
      expect(await buyerCommand(flags, (line) => lines.push(line), backend)).toBe(1);
      expect(JSON.parse(lines[1])).toMatchObject({
        publicationHistory: { status: 'passes' }, purchaseOutput: { result: 'does-not-match' },
      });
      const unavailable = await checkBuyer({
        original: run.original, sat: run.anchoringAlias, expectedOutpoint: holderOutpoint, ...backend(),
        signerHistories: [{ kind: 'signer-history', source: 'seller-supplied', bytes: new TextEncoder().encode(a.log) }],
        verificationOptions: { classificationVisits: 0 },
      });
      expect(unavailable).toMatchObject({
        report: null, defaultPassed: true, publicationHistory: { status: 'unavailable', reason: 'classification-budget-exhausted' },
        purchaseOutput: { result: 'unavailable' },
      });
      expect(describeBuyerCheck(unavailable)).toContain('No purchase report was produced');
      expect(describeBuyerCheck({
        ...JSON.parse(lines[0]), signerWarnings: ['did:btco:reg:5001'],
      })).toContain('signer did:btco:reg:5001 shares the holder output');
      expect(describeBuyerCheck(JSON.parse(lines[0]))).toContain(`Observed holder output: ${holderOutpoint}`);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  test('same-height tip hash movement retries without mixing holder evidence', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'og-receipt-tip-change-'));
    try {
      let observations = 0;
      const { run, said } = await receipt(dir, (log) => log, () => 309, true,
        () => (observations++ === 0 ? 'e'.repeat(64) : 'f'.repeat(64)));
      expect(observations).toBeGreaterThanOrEqual(4);
      expect(run.tip).toEqual({ height: 309, hash: 'f'.repeat(64) });
      expect(said.some((line) => line.includes('tip moved during the read'))).toBe(true);
      expect(run.passed).toBe(true);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  test('buyer budget unavailable keeps the ordinary default verdict without publishing a purchase report', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'og-receipt-budget-'));
    try {
      const { ctx } = await receipt(dir, (log) => log);
      const said: string[] = [];
      const out = join(dir, 'no-purchase-report.json');
      const unavailable = await stepVerify({
        ...ctx,
        buyerClassificationVisits: 0,
        io: { ...ctx.io, say: (line) => said.push(line) },
      }, { out });
      const expected = {
        defaultCheck: true, transferCheck: false, transferUnavailable: 'classification-budget-exhausted',
        report: null, passed: false,
      };
      expect(unavailable).toMatchObject(expected);
      expect(JSON.parse(readFileSync(out, 'utf8'))).toMatchObject(expected);
      expect(said.some((line) => line.includes('Transfer check unavailable') && line.includes('No purchase report was written'))).toBe(true);
      expect(said.some((line) => line.startsWith('Report: outcome'))).toBe(false);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  test('the explorer trails the chain backend: verify waits for the publication to be 6 deep at the explorer\'s own tip', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'og-receipt-'));
    try {
      // The chain backend already reports 10 confirmations, but the explorer's first read is at 304, where the
      // reveal (height 300) is only 5 deep; its second read is at 309.
      let calls = 0;
      const { run, said } = await receipt(dir, (log) => log, () => (calls++ < 2 ? 304 : 309));
      expect(calls).toBeGreaterThanOrEqual(4);
      expect(said.some((l) => l.includes('6 blocks deep'))).toBe(true);
      expect(run.tip.height).toBe(309);
      expect(run.transferCheck).toBe(true);
      expect(run.passed).toBe(true);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  test('D22: the author log not served: signer-history-missing, the anchor undetermined, the run not passed', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'og-receipt-'));
    try {
      const { run, a } = await receipt(dir, () => null);
      expect(run.report!.axes).toMatchObject({ outcome: 'incomplete', bitcoin: 'undetermined', identity: 'incomplete' });
      expect(run.report!.diagnostics).toContainEqual(expect.objectContaining({ code: 'signer-history-missing', item: { kind: 'signer', id: a.did } }));
      expect(run.report!.entries.some((e) => e.status === 'accepted')).toBe(false);
      expect(run.publicHost).toMatchObject({ served: false, verifies: false });
      expect(run.passed).toBe(false);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  test('T7-079: the author log kept from a good run is supplied when the host later withholds it', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'og-receipt-'));
    try {
      const { run, a, ctx } = await receipt(dir, (log) => log);
      expect(run.passed).toBe(true);
      expect(loadState(dir, 'regtest').author?.retained).toEqual({ log: a.log, source: `retained:${a.url}`, obtained: run.publicHost.obtained });
      const said: string[] = [];
      const again = await stepVerify({ ...ctx, io: { ...ctx.io, say: (l) => said.push(l) }, fetchAuthorLog: async () => null }, { out: join(dir, 'again.json') });
      // The kept copy is evidence: the anchor still verifies, and the report names it as the source.
      expect(again.report!.axes).toMatchObject({ outcome: 'verified', bitcoin: 'anchored', identity: 'complete' });
      expect(again.report!.signers).toEqual([expect.objectContaining({ did: a.did, source: `retained:${a.url}` })]);
      expect(again.warnings).toEqual([expect.stringContaining('the copy kept from')]);
      // The public host is still checked on its own: not served is not passed.
      expect(again.publicHost.served).toBe(false);
      expect(again.passed).toBe(false);
      expect(said.some((l) => l.startsWith('Warning (not part of the report): The author log is not served'))).toBe(true);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  test('D22: a served log that is not the author DID\'s is no evidence: never passed', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'og-receipt-'));
    try {
      const { run } = await receipt(dir, (log) => log.replace('"versionTime":"', '"versionTime":"1'));
      expect(run.report!.axes).toMatchObject({ outcome: 'incomplete', bitcoin: 'undetermined' });
      expect(run.publicHost).toMatchObject({ served: true, verifies: false });
      expect(run.passed).toBe(false);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe('author warnings beside the report (D22)', () => {
  const doc = (keys: string[]) => ({ id: 'did:webvh:x:a', verificationMethod: keys.map((k, i) => ({ id: `did:webvh:x:a#key-${i + 1}`, type: 'Multikey', controller: 'did:webvh:x:a', publicKeyMultibase: k })), assertionMethod: keys.map((_, i) => `did:webvh:x:a#key-${i + 1}`) });
  const v1 = { versionId: '1-a', document: doc(['zA']), deactivated: false };
  test('none while the newest version lists the key', () => {
    expect(authorWarnings({ ok: true, versions: [v1] }, 'did:webvh:x:a#key-1', '1-a')).toEqual([]);
  });
  test('a newer version that removes the key, or deactivates the DID, is a warning, never a failure', () => {
    expect(authorWarnings({ ok: true, versions: [v1, { versionId: '2-b', document: doc(['zB']), deactivated: false }] }, 'did:webvh:x:a#key-1', '1-a')).toEqual(['The latest resolved version of the author DID (2-b) no longer lists the key did:webvh:x:a#key-1. Inscribed entries are verified against the DID version each entry names.']);
    expect(authorWarnings({ ok: true, versions: [v1, { versionId: '2-b', document: doc(['zA']), deactivated: true }] }, 'did:webvh:x:a#key-1', '1-a')).toEqual(['The latest resolved version of the author DID (2-b) is deactivated. Inscribed entries are verified against the DID version each entry names.']);
  });
  test('a served log without the version the entries name: a clear message (the run does not pass on it)', () => {
    expect(authorWarnings({ ok: true, versions: [v1] }, 'did:webvh:x:a#key-1', '2-z')).toEqual(['The resolved author log does not contain the version the entries name (2-z). The report cannot verify the inscribed entries against it, so the run does not pass.']);
  });
  test('every message is sentences: a capital first letter and a final full stop', () => {
    const all = [
      ...authorWarnings({ ok: true, versions: [v1, { versionId: '2-b', document: doc(['zB']), deactivated: false }] }, 'did:webvh:x:a#key-1', '1-a'),
      ...authorWarnings({ ok: true, versions: [v1, { versionId: '2-b', document: doc(['zA']), deactivated: true }] }, 'did:webvh:x:a#key-1', '9-z'),
    ];
    expect(all.length).toBe(3);
    for (const m of all) expect(m).toMatch(/^[A-Z].*\.$/);
  });
});

describe('broadcast (P9.18, P9.6)', () => {
  async function signedState(network: 'regtest' | 'mainnet' = 'regtest') {
    const dir = mkdtempSync(join(tmpdir(), 'og-broadcast-'));
    const keyFile = join(dir, 'keys.json');
    const keys = generateKeyFile(keyFile);
    const a = await createAuthorDid(keys, { path: ['authors', 'broadcast'], now: new Date('2026-11-22T00:00:00Z') });
    const author: AuthorRef = { did: a.did, verificationMethod: a.verificationMethod, versionId: a.versionId, log: a.log, signer: keys.assertion };
    const bytes = new TextEncoder().encode('# Broadcast\n');
    const file = join(dir, 'notes.md');
    await Bun.write(file, bytes);
    const genesis = await createGenesis({ name: 'Broadcast', bytes, mediaType: 'text/markdown', network, author });
    const anchoring = await createAnchoringEntry(genesis, { sat: 5000n, network, body: 'full', author });
    const fundingKey = randomBytes(32);
    saveState(dir, {
      version: 1, network,
      author: { did: a.did, url: a.url, log: a.log, verificationMethod: a.verificationMethod, versionId: a.versionId, resolved: true },
      original: { file, name: 'Broadcast', mediaType: 'text/markdown', digest: genesis.state.transitions[0].to, size: bytes.length, body: 'full', previewMessage: '', genesis },
      reveal: { secretHex: hex.encode(fundingKey), fundingAddress: fundingAddress(fundingKey, network).address, fundingAmount: '100000', holder: addr(2, network), feeRate: 2, postage: '1000', estimatedParts: 1, estimatedFees: [] },
      funding: { txid: 'ab'.repeat(32), vout: 0, amount: '100000', sat: '5000' },
      anchoringEntry: anchoring,
    });
    return { dir, keyFile };
  }
  const chainWith = (seen: (txid: string) => number | null, sent: string[]): ChainBackend => ({
    name: 'stub', isOutpointUnspent: async () => true, utxos: async () => [{ txid: 'ab'.repeat(32), vout: 0, value: 100000n, confirmations: 1 }], feeRate: async () => 2, txHex: async () => '', tip: async () => ({ height: 1, hash: 'h' }), blockTxids: async () => [],
    txConfirmations: async (txid) => seen(txid),
    broadcast: async (hex) => { sent.push(hex); return parseTransaction(hex).txid; },
  });
  const ctxOf = (dir: string, keyFile: string, chain: ChainBackend, said: string[], network: 'regtest' | 'mainnet' = 'regtest'): Ctx => ({
    stateDir: dir, keyFile, network, chain, ord: {
      height: async () => 1, blockhash: async () => 'h',
      output: async (outpoint: string) => ({ outpoint, indexed: true, spent: false, value: 100000, sat_ranges: [[5000, 105000]] }),
    } as unknown as OrdExplorer, pollMs: 1, timeoutMs: 1_000,
    io: { say: (l) => said.push(l), confirm: async () => true, sleep: async () => {} },
  });

  test('T5-063: a missing or spent funding observation never attempts submission', async () => {
    const { dir, keyFile } = await signedState();
    try {
      const sent: string[] = [];
      const chain = chainWith(() => null, sent);
      await expect(stepBroadcast(ctxOf(dir, keyFile, { ...chain, isOutpointUnspent: async () => false }, []))).rejects.toThrow(/routing evidence unavailable/);
      expect(sent).toEqual([]);
      expect(loadState(dir, 'regtest').routeApproval).toBeUndefined();
      await stepBroadcast(ctxOf(dir, keyFile, chain, []));
      expect(sent).toHaveLength(2);
      expect(loadState(dir, 'regtest').routeApproval).toBeDefined();
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  test('T9-041, T9-111: pending only while the network is seen to hold a transaction; otherwise submitted, not observed', async () => {
    const { dir, keyFile } = await signedState();
    try {
      const sent: string[] = [];
      const said: string[] = [];
      // The backend never sees the transactions (rejected, evicted, or a provider without a mempool view).
      await stepBroadcast(ctxOf(dir, keyFile, chainWith(() => null, sent), said));
      expect(loadState(dir, 'regtest').broadcast!.map((b) => b.status)).toEqual(['submitted-not-observed', 'submitted-not-observed']);
      expect(said.filter((l) => /pending/.test(l))).toEqual([]);
      expect(said.filter((l) => /submitted, not observed/.test(l))).toHaveLength(2);
      // Once the mempool holds them, they are pending Bitcoin acceptance.
      const pending: string[] = [];
      await stepBroadcast(ctxOf(dir, keyFile, chainWith(() => 0, sent), pending));
      expect(loadState(dir, 'regtest').broadcast!.map((b) => b.status)).toEqual(['pending', 'pending']);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  test('an observed exact approved commit recovers the saved reveal without the source media', async () => {
    const { dir, keyFile } = await signedState();
    try {
      const sent: string[] = [];
      await stepBroadcast(ctxOf(dir, keyFile, chainWith(() => null, sent), []));
      const state = loadState(dir, 'regtest');
      const [commit, reveal] = state.signed!.txids;
      rmSync(state.original!.file);
      sent.length = 0;
      await expect(stepBroadcast(ctxOf(dir, keyFile, chainWith(() => null, sent), []))).rejects.toThrow();
      expect(sent).toEqual([]);
      await stepBroadcast(ctxOf(dir, keyFile, chainWith((txid) => txid === commit ? 1 : null, sent), []));
      expect(sent.map((tx) => parseTransaction(tx).txid)).toEqual([reveal]);
      expect(sent).toEqual([state.signed!.hex[1]]);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  test('if a previously observed commit disappears before resume, no saved bytes are submitted', async () => {
    const { dir, keyFile } = await signedState();
    try {
      const sent: string[] = [];
      await stepBroadcast(ctxOf(dir, keyFile, chainWith(() => null, sent), []));
      const state = loadState(dir, 'regtest');
      const [commit] = state.signed!.txids;
      rmSync(state.original!.file);
      sent.length = 0;
      let observations = 0;
      const transitioning = chainWith((txid) => txid === commit && observations++ === 0 ? 0 : null, sent);
      await expect(stepBroadcast(ctxOf(dir, keyFile, transitioning, []))).rejects.toThrow(/fresh routing check/);
      expect(sent).toEqual([]);
      expect(loadState(dir, 'regtest').signed).toEqual(state.signed);
      expect(loadState(dir, 'regtest').routeApproval).toEqual(state.routeApproval);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  test('P5.13: a commit an earlier version submitted without a route check is never continued', async () => {
    const { dir, keyFile } = await signedState();
    try {
      const sent: string[] = [];
      await stepBroadcast(ctxOf(dir, keyFile, chainWith(() => null, sent), []));
      const state = loadState(dir, 'regtest');
      const [commit] = state.signed!.txids;
      delete state.routeApproval; // as an earlier SDK version saved it
      saveState(dir, state);
      sent.length = 0;
      await expect(stepBroadcast(ctxOf(dir, keyFile, chainWith((txid) => txid === commit ? 1 : null, sent), [])))
        .rejects.toThrow(/earlier SDK version without a final-route check/);
      expect(sent).toEqual([]);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  /** Records every fetch, and fails it: a refusal must come before any network read. */
  async function withoutNetwork<T>(run: (calls: string[]) => Promise<T>): Promise<T> {
    const calls: string[] = [];
    const real = globalThis.fetch;
    globalThis.fetch = (async (url: unknown) => { calls.push(String(url)); throw new Error('network call in a test'); }) as unknown as typeof fetch;
    try { return await run(calls); } finally { globalThis.fetch = real; }
  }

  describe('M1: the fee cap cannot be lost to a typo, is required on mainnet, and covers the locked rate', () => {
    const capped = (dir: string, keyFile: string, chain: ChainBackend, max = 10): Ctx => ({ ...ctxOf(dir, keyFile, chain, []), maxFeeRate: max });

    test('M1a: --flag=value is refused, not read as an unknown flag that leaves no cap', async () => {
      expect(() => args(['anchor', 'fund', '--max-fee-rate=10'])).toThrow('write --max-fee-rate <value> (a space, not "=")');
      await withoutNetwork(async (calls) => {
        await expect(main(['anchor', 'fund', '--state', '/nonexistent', '--key', '/nonexistent', '--network', 'mainnet', '--max-fee-rate=10'])).rejects.toThrow('a space, not "="');
        expect(calls).toEqual([]);
      });
    });

    test('M1a: flag syntax errors omit the supplied value', () => {
      expect(() => args(['anchor', 'fund', '--rpc-auth=fixture-user:fixture-password'])).toThrow(
        /^write --rpc-auth <value> \(a space, not "="\)$/,
      );
    });

    test('M1a: an unknown flag is refused (e.g. --max-feerate), and the bare-word value rule is kept', async () => {
      expect(() => args(['anchor', 'fund', '--max-feerate', '10'])).toThrow('unknown flag --max-feerate');
      expect(() => args(['anchor', 'fund', '--sned'])).toThrow('unknown flag --sned');
      const ok = args(['anchor', 'sweep', '--to', 'bc1p', '--send', '--max-fee-rate', '10']);
      expect(ok.flags.get('send')).toBe(true);
      expect(ok.flags.get('max-fee-rate')).toBe('10');
      expect(args(['anchor', 'sweep', '--send', 'x']).flags.get('send')).toBe('x'); // a word after a flag is its value
    });

    test('M1b: on mainnet every anchor step needs --max-fee-rate (a positive number), refused before any network read', async () => {
      await withoutNetwork(async (calls) => {
        for (const step of ['author', 'prepare', 'fund', 'broadcast', 'sweep', 'verify']) {
          const base = ['anchor', step, '--state', '/nonexistent', '--key', '/nonexistent', '--network', 'mainnet'];
          await expect(main(base)).rejects.toThrow('--max-fee-rate <sat/vB> is required on mainnet');
          await expect(main([...base, '--max-fee-rate'])).rejects.toThrow('--max-fee-rate needs a positive number');
          await expect(main([...base, '--max-fee-rate', '0'])).rejects.toThrow('--max-fee-rate needs a positive number');
        }
        expect(calls).toEqual([]);
      });
    });

    test('M1c: fund refuses a locked rate above the cap even when the live rate is within it; nothing is signed', async () => {
      const { dir, keyFile } = await signedState();
      try {
        const s = loadState(dir, 'regtest');
        delete s.anchoringEntry;
        saveState(dir, { ...s, reveal: { ...s.reveal!, feeRate: 12 } });
        let reads = 0;
        const r = stepFund(capped(dir, keyFile, { ...chainWith(() => null, []), feeRate: async () => { reads++; return 3; } }));
        await expect(r).rejects.toBeInstanceOf(FeeRateTooHighError);
        await expect(r).rejects.toThrow('the locked fee rate is 12 sat/vB, above the limit of 10 sat/vB');
        expect(loadState(dir, 'regtest').anchoringEntry).toBeUndefined();
        expect(reads).toBe(0);
      } finally {
        rmSync(dir, { recursive: true, force: true });
      }
    });

    test('M1c: broadcast refuses a locked rate above the cap before the first send; nothing is signed or sent', async () => {
      const { dir, keyFile } = await signedState();
      try {
        const s = loadState(dir, 'regtest');
        saveState(dir, { ...s, reveal: { ...s.reveal!, feeRate: 12 } });
        const sent: string[] = [];
        const r = stepBroadcast(capped(dir, keyFile, { ...chainWith(() => null, sent), feeRate: async () => 3 }));
        await expect(r).rejects.toThrow('the locked fee rate is 12 sat/vB');
        expect(sent).toEqual([]);
        expect(loadState(dir, 'regtest').signed).toBeUndefined();
      } finally {
        rmSync(dir, { recursive: true, force: true });
      }
    });

    test('M1c: a resend after the commit was sent is not blocked by the locked-rate check (never strands a commit)', async () => {
      const { dir, keyFile } = await signedState();
      try {
        const first: string[] = [];
        await stepBroadcast(capped(dir, keyFile, { ...chainWith(() => null, first), feeRate: async () => 2 }));
        expect(first).toHaveLength(2);
        // Locked at 2; a cap of 1 would refuse a first send, but this is a resend of what was already sent.
        const again: string[] = [];
        await stepBroadcast(capped(dir, keyFile, { ...chainWith(() => null, again), feeRate: async () => 50 }, 1));
        expect(again).toEqual(first);
      } finally {
        rmSync(dir, { recursive: true, force: true });
      }
    });
  });

  describe('M2: sweep asks the chain, not the local state, whether the funding was spent', () => {
    const utxo = { txid: 'ab'.repeat(32), vout: 0, value: 100000n, confirmations: 1 };
    const sweepChain = (o: { unspent?: ChainBackend['isOutpointUnspent'] | null; spentCount?: ChainBackend['addressSpentCount'] | null; sent?: string[] }): ChainBackend => {
      const c: ChainBackend = { ...chainWith(() => null, o.sent ?? []), utxos: async () => [utxo], feeRate: async () => 2 };
      if (o.unspent === null) delete c.isOutpointUnspent; else if (o.unspent) c.isOutpointUnspent = o.unspent;
      if (o.spentCount === null) delete c.addressSpentCount; else c.addressSpentCount = o.spentCount ?? (async () => 0);
      return c;
    };
    const run = (dir: string, keyFile: string, chain: ChainBackend, send = false) => stepSweep({ ...ctxOf(dir, keyFile, chain, []), maxFeeRate: 10 }, { to: addr(3), send });

    test('M2: refused when an input outpoint is already spent', async () => {
      const { dir, keyFile } = await signedState();
      try {
        const sent: string[] = [];
        await expect(run(dir, keyFile, sweepChain({ unspent: async () => false, sent }), true)).rejects.toThrow(`do not sweep: ${utxo.txid}:0 is already spent. Finish with broadcast, or ask`);
        expect(sent).toEqual([]);
      } finally {
        rmSync(dir, { recursive: true, force: true });
      }
    });

    test('M2: refused when the funding address has spent outputs, with no local record of a commit (state restored from 3b)', async () => {
      const { dir, keyFile } = await signedState();
      try {
        const s = loadState(dir, 'regtest');
        expect(s.signed).toBeUndefined();
        expect(s.broadcast).toBeUndefined();
        const sent: string[] = [];
        await expect(run(dir, keyFile, sweepChain({ spentCount: async () => 1, sent }), true)).rejects.toThrow(`do not sweep: 1 output(s) were already spent from ${s.reveal!.fundingAddress}`);
        expect(sent).toEqual([]);
        expect(loadState(dir, 'regtest').swept).toBeUndefined();
      } finally {
        rmSync(dir, { recursive: true, force: true });
      }
    });

    test('M2: refused when the spend checks are unavailable or fail (fails closed)', async () => {
      const { dir, keyFile } = await signedState();
      try {
        await expect(run(dir, keyFile, sweepChain({ unspent: null }))).rejects.toThrow('cannot check what was spent');
        await expect(run(dir, keyFile, sweepChain({ spentCount: null }))).rejects.toThrow('cannot check what was spent');
        await expect(run(dir, keyFile, sweepChain({ unspent: async () => { throw new Error('HTTP 503'); } }))).rejects.toThrow('could not be checked (HTTP 503)');
        await expect(run(dir, keyFile, sweepChain({ spentCount: async () => { throw new Error('HTTP 503'); } }))).rejects.toThrow('could not be checked (HTTP 503)');
      } finally {
        rmSync(dir, { recursive: true, force: true });
      }
    });

    test('M2: allowed when both checks pass; checked again right before sending', async () => {
      const { dir, keyFile } = await signedState();
      try {
        const preview = await run(dir, keyFile, sweepChain({}));
        expect(preview.sent).toBe(false);
        // A spend that appears while the question is open stops the send.
        let checks = 0;
        const late: string[] = [];
        await expect(run(dir, keyFile, sweepChain({ spentCount: async () => (checks++ === 0 ? 0 : 1), sent: late }), true)).rejects.toThrow('already spent from');
        expect(late).toEqual([]);
        const sent: string[] = [];
        const done = await run(dir, keyFile, sweepChain({ sent }), true);
        expect(done.sent).toBe(true);
        expect(sent).toHaveLength(1);
        expect(loadState(dir, 'regtest').swept?.txid).toBe(done.txid);
      } finally {
        rmSync(dir, { recursive: true, force: true });
      }
    });

    test('M2: Esplora counts spends from chain_stats and mempool_stats, and fails on a malformed answer', async () => {
      const { EsploraBackend } = await import('../../../src/og/chain.js');
      const answer = (body: unknown) => (async () => Response.json(body)) as unknown as typeof fetch;
      expect(await new EsploraBackend('https://x/api', answer({ chain_stats: { spent_txo_count: 1 }, mempool_stats: { spent_txo_count: 2 } })).addressSpentCount('a')).toBe(3);
      expect(await new EsploraBackend('https://x/api', answer({ chain_stats: { spent_txo_count: 0 }, mempool_stats: { spent_txo_count: 0 } })).addressSpentCount('a')).toBe(0);
      for (const [chain, mempool] of [[undefined, 0], [1, -1], [0.5, 0], [0, '0'], [0, Number.MAX_SAFE_INTEGER + 1]]) {
        const body = { chain_stats: { spent_txo_count: chain }, mempool_stats: { spent_txo_count: mempool } };
        await expect(new EsploraBackend('https://x/api', answer(body)).addressSpentCount('a')).rejects.toThrow('invalid spent_txo_count');
      }
    });

    test('M2: broadcast and sweep cannot spend concurrently from the same address in different state directories', async () => {
      const { dir, keyFile } = await signedState();
      const backup = mkdtempSync(join(tmpdir(), 'og-sweep-backup-'));
      const spent: string[] = [];
      let release!: () => void;
      let inBroadcast!: () => void;
      const waiting = new Promise<void>((resolve) => { inBroadcast = resolve; });
      const proceed = new Promise<void>((resolve) => { release = resolve; });
      const chain = chainWith(() => null, spent);
      let broadcast: Promise<AnchorState> | undefined;
      try {
        saveState(backup, loadState(dir, 'regtest'));
        broadcast = stepBroadcast(ctxOf(dir, keyFile, { ...chain, broadcast: async (bytes) => {
          inBroadcast();
          await proceed;
          return chain.broadcast(bytes);
        } }, []));
        await Promise.race([waiting, broadcast]);
        const swept: string[] = [];
        await expect(run(backup, keyFile, sweepChain({ sent: swept }), true)).rejects.toThrow('another spending operation');
        expect(swept).toEqual([]);
      } finally {
        release();
        try { await broadcast; } finally {
          rmSync(dir, { recursive: true, force: true });
          rmSync(backup, { recursive: true, force: true });
        }
      }
      expect(spent).toHaveLength(2);
    });
  });

  describe('M3: a fresh code before the first mainnet broadcast; anchor run refused on mainnet', () => {
    const mainnetCtx = (dir: string, keyFile: string, sent: string[], confirm: (q: string) => Promise<boolean>): Ctx =>
      ({ ...ctxOf(dir, keyFile, chainWith(() => null, sent), [], 'mainnet'), maxFeeRate: 10, io: { say: () => {}, confirm, confirmBroadcast: confirm, sleep: async () => {} } });

    test('M3a: mainnet broadcast answered no sends nothing and records no broadcast', async () => {
      const { dir, keyFile } = await signedState('mainnet');
      try {
        const sent: string[] = [];
        await expect(stepBroadcast(mainnetCtx(dir, keyFile, sent, async () => false))).rejects.toThrow('stopped before broadcast: nothing was sent');
        expect(sent).toEqual([]);
        expect(loadState(dir, 'mainnet').broadcast).toBeUndefined();
      } finally {
        rmSync(dir, { recursive: true, force: true });
      }
    });

    test('M3a: the prompt shows the complete transaction summary and only the displayed code authorizes the first send', async () => {
      const { dir, keyFile } = await signedState('mainnet');
      try {
        const sent: string[] = [];
        const asked: string[] = [];
        const input = Object.assign(new PassThrough(), { isTTY: true });
        const output = new PassThrough();
        const answers = confirmations(input, output, { mainnet: true });
        try {
          let approve = false;
          output.on('data', (chunk) => {
            const code = /Type "([0-9a-f]{6})" to continue/.exec(String(chunk))?.[1];
            if (code) queueMicrotask(() => input.write(`${approve ? code : 'yes'}\n`));
          });
          const ctx = mainnetCtx(dir, keyFile, sent, async (q) => { asked.push(q); return answers.confirmCode(q); });
          ctx.io.confirm = async () => { throw new Error('ordinary confirmation cannot authorize broadcast'); };
          await expect(stepBroadcast(ctx)).rejects.toThrow('stopped before broadcast: nothing was sent');
          expect(sent).toEqual([]);
          approve = true;
          await stepBroadcast(ctx);
        } finally {
          answers.close();
        }
        expect(sent).toHaveLength(2);
        expect(asked).toHaveLength(2);
        const s = loadState(dir, 'mainnet');
        const fee = s.signed!.fees.reduce((a, f) => a + BigInt(f), 0n);
        expect(asked[0]).toContain(`commit  ${s.signed!.txids[0]}`);
        expect(asked[0]).toContain(`reveal 1/1  ${s.signed!.txids[1]}`);
        expect(asked[0]).toContain(`the sat goes to the holder ${s.reveal!.holder}`);
        expect(asked[0]).toContain(`total fee ${fee} sats, postage ${s.signed!.postage} sats`);
        expect(s.reveal!.holder.startsWith('bc1p')).toBe(true);
        // A resend of the route already submitted does not ask (it creates no new spend).
        const again: string[] = [];
        await stepBroadcast(mainnetCtx(dir, keyFile, again, async () => { throw new Error('asked on a resend'); }));
        expect(again).toEqual(sent);
      } finally {
        rmSync(dir, { recursive: true, force: true });
      }
    });

    test('M3a: on mainnet, piped (non-TTY) input answers no, through the CLI confirmations', async () => {
      const { dir, keyFile } = await signedState('mainnet');
      try {
        const input = new PassThrough() as PassThrough & { isTTY?: boolean };
        input.isTTY = false;
        const answers = confirmations(input, new PassThrough(), { mainnet: true });
        input.write('yes\n');
        const sent: string[] = [];
        await expect(stepBroadcast(mainnetCtx(dir, keyFile, sent, (q) => answers.confirmCode(q)))).rejects.toThrow('stopped before broadcast: nothing was sent');
        expect(sent).toEqual([]);
        answers.close();
      } finally {
        rmSync(dir, { recursive: true, force: true });
      }
    });

    test('M1/M3: first send stops if the live rate rises above the cap during confirmation', async () => {
      const { dir, keyFile } = await signedState('mainnet');
      try {
        const sent: string[] = [];
        let rate = 10;
        const ctx = mainnetCtx(dir, keyFile, sent, async () => { rate = 11; return true; });
        ctx.chain.feeRate = async () => rate;
        await expect(stepBroadcast(ctx)).rejects.toThrow('live fee rate is 11 sat/vB, above the limit of 10 sat/vB; nothing was sent');
        expect(sent).toEqual([]);
      } finally {
        rmSync(dir, { recursive: true, force: true });
      }
    });

    test('M1/M3: first send stops if the funding spend status or route changes during confirmation', async () => {
      const { dir, keyFile } = await signedState('mainnet');
      try {
        const sent: string[] = [];
        let spent = false;
        const ctx = mainnetCtx(dir, keyFile, sent, async () => { spent = true; return true; });
        ctx.chain.isOutpointUnspent = async () => !spent;
        await expect(stepBroadcast(ctx)).rejects.toThrow('exact funding spend status unavailable or already spent');
        spent = false;
        ctx.io.confirmBroadcast = async () => {
          ctx.ord.output = async (outpoint: string) => ({ outpoint, indexed: true, spent: false, value: 100000, sat_ranges: [[5000, 5001], [6000, 105999]] });
          return true;
        };
        await expect(stepBroadcast(ctx)).rejects.toThrow('routing changed after confirmation');
        expect(sent).toEqual([]);
      } finally {
        rmSync(dir, { recursive: true, force: true });
      }
    });

    test('M1/M3: a chain-observed mainnet commit resumes without local submission, a fee read, or another prompt', async () => {
      const { dir, keyFile } = await signedState('mainnet');
      try {
        await stepBroadcast(mainnetCtx(dir, keyFile, [], async () => true));
        const state = loadState(dir, 'mainnet');
        delete state.broadcast;
        saveState(dir, state);
        const sent: string[] = [];
        const ctx = mainnetCtx(dir, keyFile, sent, async () => { throw new Error('resend should not ask'); });
        ctx.chain.txConfirmations = async (txid) => txid === state.signed!.txids[0] ? 0 : null;
        ctx.chain.feeRate = async () => { throw new Error('resend should not check fees'); };
        await stepBroadcast(ctx);
        expect(sent).toEqual(state.signed!.hex.slice(1));
      } finally {
        rmSync(dir, { recursive: true, force: true });
      }
    });

    test('M3b: anchor run --network mainnet is refused before anything runs', async () => {
      await withoutNetwork(async (calls) => {
        await expect(main(['anchor', 'run', '--state', '/nonexistent', '--key', '/nonexistent', '--network', 'mainnet', '--max-fee-rate', '10'])).rejects.toThrow('anchor run is refused on mainnet');
        expect(calls).toEqual([]);
      });
    });

    test('M3: off mainnet, broadcast is unchanged: it sends without asking', async () => {
      const { dir, keyFile } = await signedState();
      try {
        const sent: string[] = [];
        let asked = 0;
        await stepBroadcast({ ...ctxOf(dir, keyFile, chainWith(() => null, sent), []), io: { say: () => {}, confirm: async () => { asked++; return false; }, sleep: async () => {} } });
        expect(asked).toBe(0);
        expect(sent).toHaveLength(2);
      } finally {
        rmSync(dir, { recursive: true, force: true });
      }
    });
  });

  describe('--max-fee-rate: the live rate is checked before anything is signed or sent (stop above the cap)', () => {
    const capped = (dir: string, keyFile: string, chain: ChainBackend, said: string[], confirm = async () => true): Ctx =>
      ({ ...ctxOf(dir, keyFile, chain, said), maxFeeRate: 10, io: { say: (l) => said.push(l), confirm, sleep: async () => {} } });

    test('prepare refuses to lock in a live rate above the cap, and saves no funding key', async () => {
      const { dir, keyFile } = await signedState();
      try {
        const s = loadState(dir, 'regtest');
        saveState(dir, { version: 1, network: 'regtest', author: s.author });
        const said: string[] = [];
        const r = stepPrepare(capped(dir, keyFile, { ...chainWith(() => null, []), feeRate: async () => 12 }, said), { file: s.original!.file, mediaType: 'text/markdown', body: 'full', holder: addr(2) });
        await expect(r).rejects.toBeInstanceOf(FeeRateTooHighError);
        await expect(r).rejects.toThrow('the live fee rate is 12 sat/vB, above the limit of 10 sat/vB; nothing was signed or sent');
        expect(loadState(dir, 'regtest').reveal).toBeUndefined();
        // A rate within the cap is locked in as usual.
        await stepPrepare(capped(dir, keyFile, { ...chainWith(() => null, []), feeRate: async () => 10 }, said), { file: s.original!.file, mediaType: 'text/markdown', body: 'full', holder: addr(2) });
        expect(loadState(dir, 'regtest').reveal?.feeRate).toBe(10);
      } finally {
        rmSync(dir, { recursive: true, force: true });
      }
    });

    test('fund stops before signing the anchoring entry when the live rate is above the cap; nothing is asked or signed', async () => {
      const { dir, keyFile } = await signedState();
      try {
        const s = loadState(dir, 'regtest');
        delete s.anchoringEntry;
        saveState(dir, s);
        let asked = 0;
        const r = stepFund(capped(dir, keyFile, { ...chainWith(() => null, []), feeRate: async () => 11 }, [], async () => { asked++; return true; }));
        await expect(r).rejects.toBeInstanceOf(FeeRateTooHighError);
        expect(asked).toBe(0);
        expect(loadState(dir, 'regtest').anchoringEntry).toBeUndefined();
      } finally {
        rmSync(dir, { recursive: true, force: true });
      }
    });

    test('broadcast stops before signing or sending when the live rate is above the cap', async () => {
      const { dir, keyFile } = await signedState();
      try {
        const sent: string[] = [];
        await expect(stepBroadcast(capped(dir, keyFile, { ...chainWith(() => null, sent), feeRate: async () => 10.5 }, []))).rejects.toBeInstanceOf(FeeRateTooHighError);
        expect(sent).toEqual([]);
        expect(loadState(dir, 'regtest').signed).toBeUndefined();
        expect(loadState(dir, 'regtest').broadcast).toBeUndefined();
      } finally {
        rmSync(dir, { recursive: true, force: true });
      }
    });

    test('once sent, a rebroadcast of the same transactions goes ahead even if the rate rose: a commit is never stranded', async () => {
      const { dir, keyFile } = await signedState();
      try {
        const first: string[] = [];
        await stepBroadcast(capped(dir, keyFile, { ...chainWith(() => null, first), feeRate: async () => 3 }, []));
        expect(first.length).toBeGreaterThan(0);
        const again: string[] = [];
        await stepBroadcast(capped(dir, keyFile, { ...chainWith(() => null, again), feeRate: async () => 50 }, []));
        expect(again).toEqual(first);
      } finally {
        rmSync(dir, { recursive: true, force: true });
      }
    });

    test('a rate that is not a positive finite number stops prepare, fund and broadcast (the cap never fails open)', async () => {
      const { dir, keyFile } = await signedState();
      try {
        const s = loadState(dir, 'regtest');
        for (const bad of [undefined, Number.NaN, Infinity, 0, -3, '7']) {
          const chain = { ...chainWith(() => null, []), feeRate: async () => bad as unknown as number };
          const sent: string[] = [];
          await expect(stepBroadcast(capped(dir, keyFile, { ...chain, broadcast: async (h: string) => { sent.push(h); return ''; } }, []))).rejects.toThrow('fee rate is not a usable number');
          expect(sent).toEqual([]);
          const fresh = mkdtempSync(join(tmpdir(), 'og-rate-'));
          try {
            saveState(fresh, { version: 1, network: 'regtest', author: s.author });
            // prepare refuses it even with no cap: an unusable estimate is never locked in.
            await expect(stepPrepare(ctxOf(fresh, keyFile, chain, []), { file: s.original!.file, mediaType: 'text/markdown', body: 'full', holder: addr(2) })).rejects.toThrow('fee rate is not a usable number');
            expect(loadState(fresh, 'regtest').reveal).toBeUndefined();
          } finally {
            rmSync(fresh, { recursive: true, force: true });
          }
        }
        const noEntry = loadState(dir, 'regtest');
        delete noEntry.anchoringEntry;
        saveState(dir, noEntry);
        await expect(stepFund(capped(dir, keyFile, { ...chainWith(() => null, []), feeRate: async () => Number.NaN }, []))).rejects.toThrow('fee rate is not a usable number');
        expect(loadState(dir, 'regtest').anchoringEntry).toBeUndefined();
      } finally {
        rmSync(dir, { recursive: true, force: true });
      }
    });

    test('a commit the network already holds is resent even above the cap, though the local send record was lost', async () => {
      const { dir, keyFile } = await signedState();
      try {
        const first: string[] = [];
        await stepBroadcast(capped(dir, keyFile, { ...chainWith(() => null, first), feeRate: async () => 3 }, []));
        const s = loadState(dir, 'regtest');
        delete s.broadcast;
        saveState(dir, s);
        let reads = 0;
        const said: string[] = [];
        await stepBroadcast(capped(dir, keyFile, { ...chainWith(() => 0, []), feeRate: async () => { reads++; return 50; } }, said));
        expect(reads).toBe(0);
        expect(loadState(dir, 'regtest').broadcast?.map((b) => b.status)).toEqual(s.signed!.txids.map(() => 'pending'));
      } finally {
        rmSync(dir, { recursive: true, force: true });
      }
    });

    test('on mainnet, prepare refuses a holder that is not a taproot (bc1p) address, before anything is saved', async () => {
      const { dir, keyFile } = await signedState();
      try {
        const s = loadState(dir, 'regtest');
        saveState(dir, { version: 1, network: 'mainnet', author: s.author });
        const pub = schnorr.getPublicKey(new Uint8Array(32).fill(7));
        const segwit = btc.p2wpkh(new Uint8Array([2, ...pub]), btc.NETWORK).address!;
        const ctx = { ...ctxOf(dir, keyFile, chainWith(() => null, []), []), network: 'mainnet' as const };
        await expect(stepPrepare(ctx, { file: s.original!.file, mediaType: 'text/markdown', body: 'full', holder: segwit, feeRate: 2 })).rejects.toThrow('is not a taproot (bc1p…) address');
        expect(loadState(dir, 'mainnet').reveal).toBeUndefined();
      } finally {
        rmSync(dir, { recursive: true, force: true });
      }
    });

    test('a swept state is finished: prepare, fund and broadcast refuse it, and a second sweep too', async () => {
      const { dir, keyFile } = await signedState();
      try {
        const s = loadState(dir, 'regtest');
        saveState(dir, { ...s, swept: { txid: 'cd'.repeat(32), to: addr(3), amount: '1000', at: '2026-12-03T00:00:00Z' } });
        const ctx = capped(dir, keyFile, chainWith(() => null, []), []);
        await expect(stepBroadcast(ctx)).rejects.toThrow('was swept');
        await expect(stepFund(ctx)).rejects.toThrow('was swept');
        await expect(stepPrepare(ctx, { file: s.original!.file, mediaType: 'text/markdown', body: 'full', holder: addr(2) })).rejects.toThrow('was swept');
        await expect(stepSweep(ctx, { to: addr(3) })).rejects.toThrow('already swept');
      } finally {
        rmSync(dir, { recursive: true, force: true });
      }
    });

    test('on mainnet a sweep goes only to a taproot (bc1p) address', () => {
      const secret = new Uint8Array(32).fill(9);
      const inputs = [{ txid: 'ab'.repeat(32), vout: 0, amount: 5000n }];
      const pub = schnorr.getPublicKey(new Uint8Array(32).fill(7));
      const segwit = btc.p2wpkh(new Uint8Array([2, ...pub]), btc.NETWORK).address!;
      const taproot = btc.p2tr(pub, undefined, btc.NETWORK).address!;
      expect(() => sweepTx({ secret, network: 'mainnet', inputs, to: segwit, feeRate: 2 })).toThrow('not a taproot (bc1p…) address');
      const ok = sweepTx({ secret, network: 'mainnet', inputs, to: taproot, feeRate: 2 });
      expect(ok.amount + ok.fee).toBe(5000n);
      expect(() => sweepTx({ secret, network: 'mainnet', inputs, to: fundingAddress(secret, 'mainnet').address, feeRate: 2 })).toThrow('the funding address itself');
    });

    test('--fee-rate with no value, or not a positive number, is an error (not Number(true) === 1)', async () => {
      const { dir, keyFile } = await signedState();
      try {
        const s = loadState(dir, 'regtest');
        const base = ['anchor', 'prepare', '--state', dir, '--key', keyFile, '--network', 'regtest', '--esplora', 'http://127.0.0.1:9', '--ord', 'http://127.0.0.1:9', '--file', s.original!.file, '--media-type', 'text/markdown', '--holder', addr(2)];
        for (const tail of [['--fee-rate'], ['--fee-rate', 'abc'], ['--fee-rate', '0']]) {
          await expect(main([...base, ...tail])).rejects.toThrow('--fee-rate needs a positive number');
        }
        await expect(main(['anchor', 'sweep', '--state', dir, '--key', keyFile, '--network', 'regtest', '--esplora', 'http://127.0.0.1:9', '--ord', 'http://127.0.0.1:9', '--to', addr(3), '--fee-rate'])).rejects.toThrow('--fee-rate needs a positive number');
      } finally {
        rmSync(dir, { recursive: true, force: true });
      }
    });

    test('without --max-fee-rate nothing changes (no extra rate read)', async () => {
      const { dir, keyFile } = await signedState();
      try {
        let reads = 0;
        await stepBroadcast(ctxOf(dir, keyFile, { ...chainWith(() => null, []), feeRate: async () => { reads++; return 99; } }, []));
        expect(reads).toBe(0);
      } finally {
        rmSync(dir, { recursive: true, force: true });
      }
    });
  });

  test('T9-127: a rebroadcast sends the same transactions; no entry is re-signed or rebased', async () => {
    const { dir, keyFile } = await signedState();
    try {
      const first: string[] = [];
      await stepBroadcast(ctxOf(dir, keyFile, chainWith(() => null, first), []));
      const signedBefore = loadState(dir, 'regtest').signed!;
      const anchoringBefore = loadState(dir, 'regtest').anchoringEntry;
      const second: string[] = [];
      const evicted = chainWith(() => null, second);
      await expect(stepBroadcast(ctxOf(dir, keyFile, { ...evicted, isOutpointUnspent: async () => false }, []))).rejects.toThrow(/routing evidence unavailable/);
      expect(second).toEqual([]);
      await stepBroadcast(ctxOf(dir, keyFile, evicted, []));
      expect(second).toEqual(first);
      expect(loadState(dir, 'regtest').signed).toEqual(signedBefore);
      expect(loadState(dir, 'regtest').anchoringEntry).toEqual(anchoringBefore);
      // A transaction the network already holds is not sent again.
      const third: string[] = [];
      await stepBroadcast(ctxOf(dir, keyFile, { ...chainWith(() => 0, third), isOutpointUnspent: async () => false }, []));
      expect(third).toEqual([]);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
