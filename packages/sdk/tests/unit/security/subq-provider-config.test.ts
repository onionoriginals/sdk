/**
 * Security review (Subq Savant):
 * - finding 4: OrdHttpProvider.getInscriptionsBySatoshi accepts only a canonical sat number and
 *   never puts anything else into the `/sat/<n>` path;
 * - finding 5: createBitcoinCoreChainValidator refuses plaintext HTTP to a non-loopback Core host.
 */
import { afterEach, describe, expect, test } from 'bun:test';
import { OrdHttpProvider, createBitcoinCoreChainValidator } from '../../../src/index';

const realFetch = globalThis.fetch;
afterEach(() => {
  globalThis.fetch = realFetch;
});

function recordingFetch(): string[] {
  const urls: string[] = [];
  globalThis.fetch = (async (input: string | URL | Request) => {
    urls.push(typeof input === 'string' ? input : input instanceof URL ? input.href : input.url);
    return new Response(JSON.stringify({ inscription_ids: [] }), { status: 200, headers: { 'content-type': 'application/json' } });
  }) as typeof fetch;
  return urls;
}

describe('OrdHttpProvider.getInscriptionsBySatoshi validates the sat before any request (finding 4)', () => {
  test('a path, query, negative or over-supply value is refused and nothing is fetched', async () => {
    const urls = recordingFetch();
    const provider = new OrdHttpProvider({ baseUrl: 'https://ord.example' });
    for (const bad of ['1/../x', '1?x=1', '1#x', '-1', '2100000000000000000', 'abc']) {
      const error = await provider.getInscriptionsBySatoshi(bad).then(() => undefined, (e: unknown) => e);
      expect(error, bad).toMatchObject({ code: 'INVALID_SATOSHI' });
    }
    expect(urls).toEqual([]);
  });

  test('a padded or zero-led sat is canonicalized; a valid sat fetches /sat/<n>', async () => {
    const urls = recordingFetch();
    const provider = new OrdHttpProvider({ baseUrl: 'https://ord.example' });
    await provider.getInscriptionsBySatoshi(' 42 ');
    await provider.getInscriptionsBySatoshi('007');
    await provider.getInscriptionsBySatoshi('1927917275413739');
    expect(urls.map((u) => new URL(u).pathname)).toEqual(['/sat/42', '/sat/7', '/sat/1927917275413739']);
    expect(urls.every((u) => new URL(u).search === '' && new URL(u).hash === '')).toBe(true);
  });
});

describe('createBitcoinCoreChainValidator refuses plaintext HTTP off this machine (finding 5)', () => {
  test('http to a remote host throws CHAIN_VALIDATOR_CONFIG', () => {
    for (const endpoint of ['http://example.com:8332', 'http://10.0.0.5:8332', 'http://127.0.0.1.example.com']) {
      expect(() => createBitcoinCoreChainValidator({ endpoint, rpcAuth: { username: 'u', password: 'p' } }), endpoint)
        .toThrow(expect.objectContaining({ code: 'CHAIN_VALIDATOR_CONFIG' }));
    }
  });

  test('loopback http and any https endpoint are accepted', () => {
    for (const endpoint of ['http://127.0.0.1:8332', 'http://localhost:8332', 'http://[::1]:8332', 'https://example.com:8332']) {
      expect(() => createBitcoinCoreChainValidator({ endpoint }), endpoint).not.toThrow();
    }
  });
});
