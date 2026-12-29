// did:og shared-host saves over HTTP on the durable file store (P6.7, P6.2, P9.7): the hosted vector.
import { describe, expect, test } from 'bun:test';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { base64 } from '@scure/base';
import { createOgRoutes, ogFileStore } from '../src/og-routes.js';
import { entryLine, prepareGenesis, prepareNext, resourceDigest, signEntry } from '@originals/vh/og';
import { localSigner } from '@originals/vh/crypto';
import { appendEntry, createLog, serializeLog, signWith } from '@originals/vh/log';

const VEC = join(import.meta.dir, '..', '..', 'vh', 'tests', 'fixtures', 'og-vectors', 'og-1.0-draft.1');
const read = (p: string) => readFileSync(join(VEC, p), 'utf8');
const ex = JSON.parse(read('hosted/exchanges.json'));
const index = JSON.parse(read('index.json'));

describe('did:og routes over a restart (P6.7, T6-033)', () => {
  test('a removed key stays refused with 422 after a restart from the file store, with only the older signer log', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'og-host-'));
    try {
      const line = (e: unknown) => entryLine(e as Parameters<typeof entryLine>[0]);
      const update = localSigner('Ed25519', new Uint8Array(32).fill(21)), k1 = localSigner('Ed25519', new Uint8Array(32).fill(22)), k2 = localSigner('Ed25519', new Uint8Array(32).fill(23));
      const vm = `did:key:${update.publicKeyMultibase}#${update.publicKeyMultibase}`;
      const sign = signWith(update, { cryptosuite: 'eddsa-jcs-2022', verificationMethod: vm });
      const doc = (id: string, key: string) => ({
        '@context': ['https://www.w3.org/ns/did/v1', 'https://w3id.org/security/multikey/v1'], id,
        verificationMethod: [{ id: `${id}#k`, type: 'Multikey', controller: id, publicKeyMultibase: key }], assertionMethod: [`${id}#k`],
      });
      const g = await createLog({ versionTime: '2026-10-01T00:00:00Z', parameters: { method: 'did:webvh:1.0', scid: '{SCID}', updateKeys: [update.publicKeyMultibase] }, state: doc('did:webvh:{SCID}:author.example.com', k1.publicKeyMultibase), sign });
      const did = g.state.id as string;
      const rotated = await appendEntry(g, { versionTime: '2026-10-02T00:00:00Z', parameters: {}, state: doc(did, k2.publicKeyMultibase), sign });
      const older = [{ did, log: serializeLog([g]) }], newer = [{ did, log: serializeLog([g, rotated]) }];

      const bytes = new TextEncoder().encode('version 1'), digest = resourceDigest(bytes);
      const author = { did, verificationMethod: `${did}#k`, versionId: g.versionId };
      const genesis = await signEntry(prepareGenesis({ versionTime: '2026-11-01T00:00:00Z', state: {
        id: 'did:og:{SCID}', operation: 'create', author, asset: { name: 'Harbor', status: 'active', network: 'regtest', resource: { mediaType: 'text/plain', size: bytes.length, digest }, aliases: [] }, transitions: [{ from: null, to: digest }],
      } }), author.verificationMethod, k1);
      const edit = (name: string) => signEntry(prepareNext(genesis, { versionTime: '2026-11-02T00:00:00Z', parameters: {}, state: { ...genesis.state, operation: 'update', transitions: [], asset: { ...(genesis.state.asset as object), name } } }), author.verificationMethod, k1);
      const original = genesis.state.id as string;
      const post = async (entry: string, identities: unknown, resources: unknown[] = []) => {
        // A new store and host over the same directory for every request, as after a restart.
        const r = await createOgRoutes({ store: ogFileStore(dir) })(new Request('http://h/og/saves', { method: 'POST', body: JSON.stringify({ original, entry, resources, identities }) }), new URL('http://h/og/saves'));
        return { status: r.status, body: await r.json() };
      };
      expect((await post(line(genesis), older, [{ digest, bytes: base64.encode(bytes) }])).status).toBe(201);
      const refused = { status: 422, body: { result: 'rejected', rule: 'P6.7', reason: 'key-removed-since' } };
      const [a, b] = [line(await edit('a')), line(await edit('b'))];
      expect(await post(a, newer)).toEqual(refused);
      expect(await post(b, older)).toEqual(refused);
      expect(await post(a, older)).toEqual(refused);
      expect(await post(b, [])).toEqual(refused);
      expect(await ogFileStore(dir).readLog(original)).toBe(line(genesis));
      // An earlier version kept whatever a submission named, for the whole host: none of it reaches the log kept for this Original.
      for (const name of [did, `${original} ${did}`, `../og/${original.slice(7)}/signers/x`]) await ogFileStore(dir).putIdentity(name, older[0].log);
      expect(await post(b, older)).toEqual(refused);
      expect(await ogFileStore(dir).getSignerLog(original, `did:webvh:${did.split(':')[2]}`)).toBe(newer[0].log);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe('did:og routes (T14-079, T6-030)', () => {
  test('the vector exchanges over HTTP, durably stored, and the served log and resources', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'og-host-'));
    try {
      const store = ogFileStore(dir);
      await store.createLog(index.original, read('local/asset/did.jsonl'));
      await store.putIdentity(index.author, read('local/author/did.jsonl'));
      const v1 = new Uint8Array(readFileSync(join(VEC, 'local/resources/v1.md')));
      const digest = ex.exchanges[0].request.entry && JSON.parse(read('local/asset/did.jsonl').split('\n')[0]).state.asset.resource.digest;
      await store.putResource(index.original, digest, v1);
      const routes = createOgRoutes({ store });
      const post = (body: unknown) => routes(new Request('http://h/og/saves', { method: 'POST', body: JSON.stringify(body) }), new URL('http://h/og/saves'));
      const statuses = [];
      for (const { request, response } of ex.exchanges) {
        const r = await post({ ...request, resources: request.resources.map((x: { digest: string; bytes: Uint8Array }) => ({ digest: x.digest, bytes: base64.encode(x.bytes) })) });
        statuses.push(r.status);
        expect(await r.json()).toEqual(response);
      }
      expect(statuses).toEqual([201, 409, 200]);
      // T6-030: rejected is 422: an entry on the head (entry 3) signed by a key that is not the author's.
      const head = JSON.parse(read('hosted/served/originals/asset/did.jsonl').split('\n')[2]);
      const state = { ...head.state, transitions: [], asset: { ...head.state.asset, name: 'Forged' } };
      const forged = await signEntry(prepareNext(head, { versionTime: '2026-01-05T12:00:00Z', parameters: {}, state }), head.state.author.verificationMethod, localSigner('Ed25519', new Uint8Array(32).fill(7)));
      const rejected = await post({ original: index.original, entry: entryLine(forged), resources: [], identities: [] });
      expect(rejected.status).toBe(422);
      expect(await rejected.json()).toMatchObject({ result: 'rejected', rule: 'P5.3' });
      const scid = index.original.slice(7);
      const log = await routes(new Request(`http://h/og/${scid}/did.jsonl`), new URL(`http://h/og/${scid}/did.jsonl`));
      expect(await log.text()).toBe(read('hosted/served/originals/asset/did.jsonl'));
      const res = await routes(new Request(`http://h/og/${scid}/resources/${digest}`), new URL(`http://h/og/${scid}/resources/${digest}`));
      expect(res.headers.get('content-type')).toBe('text/markdown');
      expect(res.headers.get('x-content-type-options')).toBe('nosniff');
      expect(new Uint8Array(await res.arrayBuffer())).toEqual(v1);
      // Durable: a new store over the same directory sees the accepted head.
      expect(await ogFileStore(dir).readLog(index.original)).toBe(read('hosted/served/originals/asset/did.jsonl'));
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
