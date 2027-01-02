/** `originals-og anchor author --adopt <url>`: sign as an author DID already published (Brian's brian-richter). */
import { describe, expect, test } from 'bun:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import * as btc from '@scure/btc-signer';
import { schnorr } from '@noble/curves/secp256k1.js';
import { scureNetwork } from '../../../src/og/inscribe.js';
import { generateKeyFile } from '../../../src/og/keys.js';
import { createAuthorDid } from '../../../src/og/author-did.js';
import { loadState, stepAdoptAuthor, stepPrepare, type Ctx } from '../../../src/og/anchor.js';
import type { ChainBackend, OrdExplorer } from '../../../src/og/chain.js';

const HOLDER = btc.p2tr(schnorr.getPublicKey(new Uint8Array(32).fill(2)), undefined, scureNetwork('regtest')).address!;

async function setup() {
  const dir = mkdtempSync(join(tmpdir(), 'og-adopt-'));
  const keyFile = join(dir, 'keys.json');
  const keys = generateKeyFile(keyFile);
  const a = await createAuthorDid(keys, { path: ['authors', 'brian-richter'] });
  const served = new Map([[a.url, a.log]]);
  const ctx = (over: Partial<Ctx> = {}): Ctx => ({
    stateDir: join(dir, 'state'), keyFile, network: 'regtest',
    chain: { feeRate: async () => 2 } as unknown as ChainBackend, ord: {} as OrdExplorer,
    io: { say: () => {}, confirm: async () => true, sleep: async () => {} },
    fetchAuthorLog: async (url) => served.get(url) ?? null,
    ...over,
  });
  return { dir, keyFile, a, served, ctx };
}

describe('author --adopt', () => {
  test('adopts the published DID when the key file holds its assertion key; nothing is created or signed', async () => {
    const { dir, a, ctx } = await setup();
    try {
      await stepAdoptAuthor(ctx(), a.url);
      expect(loadState(join(dir, 'state'), 'regtest').author).toEqual({ did: a.did, url: a.url, log: a.log, verificationMethod: `${a.did}#key-1`, versionId: a.versionId, resolved: true });
    } finally { rmSync(dir, { recursive: true, force: true }); }
  });

  test('refuses a key file that cannot sign as that DID', async () => {
    const { dir, a, ctx } = await setup();
    try {
      const otherKeys = join(dir, 'other.json');
      generateKeyFile(otherKeys);
      await expect(stepAdoptAuthor(ctx({ keyFile: otherKeys }), a.url)).rejects.toThrow('cannot sign as that author');
      expect(loadState(join(dir, 'state'), 'regtest').author).toBeUndefined();
    } finally { rmSync(dir, { recursive: true, force: true }); }
  });

  test('refuses a log that is not served, does not verify, or is served from another URL', async () => {
    const { dir, a, served, ctx } = await setup();
    try {
      await expect(stepAdoptAuthor(ctx(), 'https://originals.build/authors/nobody/did.jsonl')).rejects.toThrow('not served');
      served.set('https://originals.build/authors/elsewhere/did.jsonl', a.log);
      await expect(stepAdoptAuthor(ctx(), 'https://originals.build/authors/elsewhere/did.jsonl')).rejects.toThrow(`is served from ${a.url}`);
      served.set(a.url, a.log.replace('key-1', 'key-2'));
      await expect(stepAdoptAuthor(ctx(), a.url)).rejects.toThrow('does not verify');
      expect(loadState(join(dir, 'state'), 'regtest').author).toBeUndefined();
    } finally { rmSync(dir, { recursive: true, force: true }); }
  });

  test('prepare then signs the Original as the adopted DID', async () => {
    const { dir, a, ctx } = await setup();
    try {
      await stepAdoptAuthor(ctx(), a.url);
      const file = join(dir, 'print.md');
      await Bun.write(file, '# Print\n');
      await stepPrepare(ctx(), { file, mediaType: 'text/markdown', body: 'full', holder: HOLDER });
      const genesis = loadState(join(dir, 'state'), 'regtest').original!.genesis;
      expect(genesis.state.author).toMatchObject({ did: a.did, verificationMethod: `${a.did}#key-1`, versionId: a.versionId });
    } finally { rmSync(dir, { recursive: true, force: true }); }
  });
});
