/** The ord explorer defaults point only at hosts that exist (2 December 2026), and a bot challenge is reported as one. */
import { describe, expect, test } from 'bun:test';
import { ORD_EXPLORER, OrdExplorer } from '../../../src/og/chain.js';
import { backendsFrom } from '../../../src/og/cli.js';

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
