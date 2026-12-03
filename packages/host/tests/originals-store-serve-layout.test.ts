/**
 * serve() publishes only the files of the published layout (P9.1, P14.10, P14.11): identity and
 * alias logs and witnesses, and the evidence package unpacked under originals/. Anything else in
 * the hosted tree is not served; its owner still reads it through read().
 */
import { describe, expect, test } from 'bun:test';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { resourceDigest } from '@originals/vh/originals';
import { createOriginalsStore } from '../src/originals-store.js';

const enc = (s: string) => new TextEncoder().encode(s);
const HOST = 'demo.example.com';
const SLUG = 'user-a';
const SITE = `${HOST}/${SLUG}/o-AAAAAAAAAAAAAAAA`;
const OWNER = 'sub-owner-a';

function store() {
  return createOriginalsStore({ dataDir: mkdtempSync(join(tmpdir(), 'serve-layout-')) });
}

const served = (s: ReturnType<typeof store>, key: string) => s.serve(new URL(`https://${key}`));

describe('serve() is default-deny outside the published layout', () => {
  test('a file outside the published layout is not served, but its owner reads it', async () => {
    const s = store();
    for (const key of [`${SITE}/originals/notes.json`, `${HOST}/${SLUG}/private.json`, `${SITE}/drafts/x.json`]) {
      s.saveBytes(OWNER, key, enc('{"private":true}'), 'application/json');
      expect(served(s, key), key).toBeNull();
      const own = s.read(OWNER, key);
      expect(own.status, key).toBe(200);
      expect(await own.text()).toBe('{"private":true}');
    }
  });

  test('published layout files are served as before', async () => {
    const s = store();
    const hex = 'a'.repeat(64);
    const files: Array<[string, string, string]> = [
      [`${HOST}/${SLUG}/did.jsonl`, '{"identity":1}\n', 'application/jsonl'],
      [`${SITE}/did.jsonl`, '{"alias":1}\n', 'application/jsonl'],
      [`${SITE}/did-witness.json`, '[]', 'application/json'],
      [`${SITE}/originals/originals-evidence.json`, '{"format":"originals-evidence/0.1"}', 'application/json'],
      [`${SITE}/originals/signers/${hex}/did.jsonl`, '{"signer":1}\n', 'application/jsonl'],
      [`${SITE}/originals/parents/${hex}/did.jsonl`, '{"parent":1}\n', 'application/jsonl'],
    ];
    for (const [key, body, type] of files) {
      s.saveBytes(OWNER, key, enc(body), type);
      const res = served(s, key);
      expect(res?.status, key).toBe(200);
      expect(res!.headers.get('content-type'), key).toBe(type);
      expect(await res!.text(), key).toBe(body);
    }
  });

  test('a resource the asset log lists is served with its signed media type; an unlisted one is not', async () => {
    const s = store();
    const listed = enc('listed bytes');
    const unlisted = enc('unlisted bytes');
    const d1 = resourceDigest(listed);
    const d2 = resourceDigest(unlisted);
    s.saveBytes(OWNER, `${SITE}/originals/asset/did.jsonl`, enc(`${JSON.stringify({ state: { asset: { resource: { digest: d1, mediaType: 'text/plain' } } } })}\n`), 'application/jsonl');
    s.saveBytes(OWNER, `${SITE}/originals/resources/${d1}`, listed, 'text/plain');
    s.saveBytes(OWNER, `${SITE}/originals/resources/${d2}`, unlisted, 'text/plain');
    expect(served(s, `${SITE}/originals/asset/did.jsonl`)?.status).toBe(200);
    const res = served(s, `${SITE}/originals/resources/${d1}`);
    expect(res?.status).toBe(200);
    expect(res!.headers.get('content-type')).toBe('text/plain');
    expect(new Uint8Array(await res!.arrayBuffer())).toEqual(listed);
    expect(served(s, `${SITE}/originals/resources/${d2}`)).toBeNull();
  });
});
