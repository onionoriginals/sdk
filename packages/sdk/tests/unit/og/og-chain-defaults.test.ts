/** The ord explorer defaults point only at hosts that exist (2 December 2026), and a bot challenge is reported as one. */
import { describe, expect, test } from 'bun:test';
import { EsploraBackend, ORD_EXPLORER, OrdExplorer } from '../../../src/og/chain.js';
import { backendsFrom } from '../../../src/og/cli.js';

test('Esplora requires a usable live estimate for the six-block target', async () => {
  const backend = (recommended: Response, estimates: Response) => new EsploraBackend('https://example.invalid/api',
    (async (url: string) => url.endsWith('/fees/recommended') ? recommended : estimates) as typeof fetch);
  expect(await backend(Response.json({ hourFee: 10 }), new Response(null, { status: 503 })).feeRate()).toBe(10);
  expect(await backend(new Response(null, { status: 404 }), Response.json({ '6': 4 })).feeRate()).toBe(4);
  for (const estimates of [{ '3': 9 }, { '6': 0 }, { '6': '2' }, null]) {
    await expect(backend(new Response(null, { status: 404 }), Response.json(estimates)).feeRate())
      .rejects.toThrow('no usable live fee estimate for the six-block target');
  }
  await expect(backend(Response.json({}), new Response(null, { status: 503 })).feeRate())
    .rejects.toThrow('no usable live fee estimate for the six-block target');
});

describe('ord explorer defaults', () => {
  test('mainnet keeps ordinals.com; signet, testnet and regtest need --ord', () => {
    expect(ORD_EXPLORER.mainnet).toBe('https://ordinals.com');
    for (const network of ['signet', 'testnet', 'regtest'] as const) {
      expect(ORD_EXPLORER[network]).toBeUndefined();
      expect(() => backendsFrom(new Map([['esplora', 'http://x']]), network)).toThrow(`${network} needs --ord`);
      expect(backendsFrom(new Map([['esplora', 'http://x'], ['ord', 'http://127.0.0.1:8080/']]), network).ord.base).toBe('http://127.0.0.1:8080');
    }
    expect(backendsFrom(new Map(), 'mainnet').ord.base).toBe('https://ordinals.com');
  });

  test('a Cloudflare challenge is named, with what to do, not dumped as HTML', async () => {
    const challenge = async () => new Response('<!DOCTYPE html><html><head><title>Just a moment...</title></head></html>', { status: 403 });
    const ord = new OrdExplorer('https://ordinals.com', challenge as unknown as typeof fetch);
    await expect(ord.height()).rejects.toThrow(/Cloudflare challenge .* pass --ord <url>/);
    const other = new OrdExplorer('https://x', (async () => new Response('nope', { status: 500 })) as unknown as typeof fetch);
    await expect(other.height()).rejects.toThrow('HTTP 500 nope');
  });
});

describe('Esplora transaction status', () => {
  // mempool.space, as observed 3 December 2026: /tx/<id>/status says {"confirmed":false} even for a txid it has
  // never seen; /tx/<id> is 404 for it. Reading the former made broadcast think an unsent commit was pending.
  const known = new Map<string, { confirmed: boolean; block_height?: number }>([['aa'.repeat(32), { confirmed: false }], ['bb'.repeat(32), { confirmed: true, block_height: 100 }]]);
  const mempoolSpace = (async (url: string) => {
    const path = new URL(url).pathname.replace(/^\/api/, '');
    if (path === '/blocks/tip/height') return new Response('105');
    if (path === '/block-height/105') return new Response('h');
    const m = /^\/tx\/([0-9a-f]{64})(\/status)?$/.exec(path);
    if (!m) return new Response('not found', { status: 404 });
    const s = known.get(m[1]);
    if (m[2]) return Response.json(s ?? { confirmed: false });
    return s ? Response.json({ txid: m[1], status: s }) : new Response('Transaction not found', { status: 404 });
  }) as unknown as typeof fetch;

  test('an unknown txid is not seen (null), not "in the mempool"', async () => {
    const e = new EsploraBackend('https://mempool.space/api', mempoolSpace);
    expect(await e.txConfirmations('cc'.repeat(32))).toBeNull();
    expect(await e.txConfirmations('aa'.repeat(32))).toBe(0);
    expect(await e.txConfirmations('bb'.repeat(32))).toBe(6);
  });
});
