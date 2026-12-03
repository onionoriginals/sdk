/**
 * T6-033 (P6.7, D25): a shared host that refuses a submission for historical
 * authority on the strength of a signer log supplied with it keeps that log
 * before it answers. The same entry submitted again with only the older log of
 * that DID, after the host restarts, is refused again; the head does not move.
 */
import { describe, expect, test } from 'bun:test';
import { existsSync, mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { localSigner } from '@originals/vh/crypto';
import { appendEntry, createLog, serializeLog, signWith, type LogEntry } from '@originals/vh/log';
import {
  MemoryStore, OriginalsSDK, encodeSubmission, keySigner, readZip, signerPath,
  type AuthorRef, type Submission,
} from '@originals/sdk/originals';
import { createOriginalsStore } from '../src/originals-store.js';
import { createSharedSaves, parseSubmission } from '../src/shared-saves.js';

const enc = (s: string) => new TextEncoder().encode(s);
const OWNER = { sub: 'sub-owner-0001', slug: 'owner' };
const SITE = 'host.example/owner/o-hist0000000000001';

const update = localSigner('Ed25519', new Uint8Array(32).fill(41));
const signUpdate = signWith(update, { cryptosuite: 'eddsa-jcs-2022', verificationMethod: `did:key:${update.publicKeyMultibase}#${update.publicKeyMultibase}` });
const document = (did: string, fragment: string, secret: Uint8Array) => ({
  '@context': ['https://www.w3.org/ns/did/v1'], id: did,
  verificationMethod: [{ id: `${did}#${fragment}`, type: 'Multikey', controller: did, publicKeyMultibase: localSigner('Ed25519', secret).publicKeyMultibase }],
  assertionMethod: [`${did}#${fragment}`],
});

/** An author whose key `#k` is replaced by `#k2` in version 2. */
async function rotatingAuthor() {
  const k = new Uint8Array(32).fill(42);
  const k2 = new Uint8Array(32).fill(43);
  const v1 = await createLog({
    versionTime: '2026-11-01T00:00:00Z',
    parameters: { method: 'did:vh:1.0', scid: '{SCID}', updateKeys: [update.publicKeyMultibase] },
    state: document('did:vh:{SCID}', 'k', k),
    sign: signUpdate,
  });
  const did = v1.state.id as string;
  const v2: LogEntry = await appendEntry(v1, { versionTime: '2026-11-02T00:00:00Z', parameters: {}, state: document(did, 'k2', k2), sign: signUpdate });
  return {
    did,
    oldLog: serializeLog([v1]),
    newLog: serializeLog([v1, v2]),
    ref: { did, verificationMethod: `${did}#k`, versionId: v1.versionId } as AuthorRef,
    signer: keySigner({ keyType: 'Ed25519', secretKey: k, verificationMethod: `${did}#k` }),
  };
}

describe('T6-033 (P6.7, D25): the evidence behind a historical-authority refusal is kept', () => {
  test('a refusal relying on a supplied newer signer log keeps it; the same entry with the older log is refused again', async () => {
    const author = await rotatingAuthor();
    let t = Date.parse('2026-11-19T00:00:00Z');
    // The device knows only version 1 of the author DID, under which `#k` still signs.
    const sdk = OriginalsSDK.create({ store: new MemoryStore(), authors: [{ did: author.did, log: author.oldLog }], clock: () => (t += 1000) });
    const created = await sdk.create({ name: 'Harbor', resource: { mediaType: 'application/octet-stream', bytes: enc('v1') }, author: author.ref, signer: author.signer });
    if (created.kind !== 'original') throw new Error('expected an Original');
    const did = created.original.did;

    const dataDir = mkdtempSync(join(tmpdir(), 'shared-historical-'));
    const store = createOriginalsStore({ dataDir });
    for (const [path, bytes] of readZip((await sdk.package(did)).bytes)) {
      store.saveBytes(OWNER.sub, `${SITE}/originals/${path}`, bytes, path.endsWith('.json') ? 'application/json' : 'application/jsonl');
    }
    let saves = createSharedSaves({ store, now: () => t });
    const hosted = (path: string) => {
      const file = join(dataDir, 'hosted', SITE, 'originals', path);
      return existsSync(file) ? readFileSync(file, 'utf8') : null;
    };
    const send = async (s: Submission) => {
      const parsed = parseSubmission(encodeSubmission(s));
      if ('http' in parsed) throw new Error('submission did not parse');
      const res = await saves.submit(SITE, parsed, OWNER);
      return { status: res.status, body: (await res.json()) as Record<string, unknown> };
    };
    const withLog = (s: Submission, log: string): Submission => ({ ...s, identities: s.identities.map((i) => (i.did === author.did ? { did: i.did, log } : i)) });

    const head = hosted('asset/did.jsonl');
    expect(hosted(`${signerPath(author.did)}/did.jsonl`)).toBe(author.oldLog);
    const candidate = await sdk.sign(await sdk.prepareEdit(did, { parent: created.original.checkpoint, name: 'Harbor, edited', author: author.ref }), author.signer);
    let submission: Submission | undefined;
    await sdk.submit(candidate, { submit: (s) => { submission = s; return Promise.reject(new Error('captured')); }, accepted: () => Promise.reject(new Error('unused')) }).catch(() => undefined);
    if (!submission) throw new Error('no submission captured');

    // Submitted with the author's newer log, which retires `#k`: refused for historical authority.
    const first = await send(withLog(submission, author.newLog));
    expect(first.status).toBe(422);
    expect(first.body).toMatchObject({ result: 'rejected', rule: 'P6.7', reason: 'key-removed-since' });
    // The newer log is kept; nothing else of the submission is.
    expect(hosted(`${signerPath(author.did)}/did.jsonl`)).toBe(author.newLog);
    expect(hosted('asset/did.jsonl')).toBe(head);

    // The host restarts: a fresh store and shared saves on the same data directory.
    saves = createSharedSaves({ store: createOriginalsStore({ dataDir }), now: () => t });
    // First, an otherwise valid entry on the same parent with a different versionId, signed with the retired key, with only the older log.
    const distinct = await sdk.sign(await sdk.prepareEdit(did, { parent: created.original.checkpoint, name: 'Harbor, other edit', author: author.ref }), author.signer);
    let other: Submission | undefined;
    await sdk.submit(distinct, { submit: (s) => { other = s; return Promise.reject(new Error('captured')); }, accepted: () => Promise.reject(new Error('unused')) }).catch(() => undefined);
    if (!other) throw new Error('no submission captured');
    expect(other.entry).not.toBe(submission.entry);
    const third = await send(withLog(other, author.oldLog));
    expect(third.status).toBe(422);
    expect(third.body).toMatchObject({ result: 'rejected', rule: 'P6.7', reason: 'key-removed-since' });
    expect(hosted('asset/did.jsonl')).toBe(head);
    expect(other.entry.includes(JSON.parse(submission.entry).versionId)).toBe(false);
    // Then the original submission again, with only the older log: still refused, head unchanged.
    const second = await send(withLog(submission, author.oldLog));
    expect(second.status).toBe(422);
    expect(second.body).toMatchObject({ result: 'rejected', rule: 'P6.7', reason: 'key-removed-since' });
    expect(hosted('asset/did.jsonl')).toBe(head);

  });

  test('P7.20: an editor entry on a head that is historically authorized only is refused; the head is unchanged', async () => {
    const author = await rotatingAuthor();
    const edUpdate = localSigner('Ed25519', new Uint8Array(32).fill(51));
    const edSecret = new Uint8Array(32).fill(52);
    const edGenesis = await createLog({
      versionTime: '2026-11-01T00:00:00Z',
      parameters: { method: 'did:vh:1.0', scid: '{SCID}', updateKeys: [edUpdate.publicKeyMultibase] },
      state: document('did:vh:{SCID}', 'e', edSecret),
      sign: signWith(edUpdate, { cryptosuite: 'eddsa-jcs-2022', verificationMethod: `did:key:${edUpdate.publicKeyMultibase}#${edUpdate.publicKeyMultibase}` }),
    });
    const edDid = edGenesis.state.id as string;
    const editor = { did: edDid, verificationMethod: `${edDid}#e`, versionId: edGenesis.versionId };
    const edSigner = keySigner({ keyType: 'Ed25519', secretKey: edSecret, verificationMethod: `${edDid}#e` });
    let t = Date.parse('2026-11-19T00:00:00Z');
    const sdk = OriginalsSDK.create({ store: new MemoryStore(), authors: [{ did: author.did, log: author.oldLog }, { did: edDid, log: serializeLog([edGenesis]) }], clock: () => (t += 1000) });
    const created = await sdk.create({ name: 'Harbor', resource: { mediaType: 'application/octet-stream', bytes: enc('v1') }, author: author.ref, signer: author.signer });
    if (created.kind !== 'original') throw new Error('expected an Original');
    const did = created.original.did;
    const granted = await sdk.edit(did, { parent: created.original.checkpoint, editors: [{ did: edDid, name: true, metadata: false, resource: false }], author: author.ref, signer: author.signer });

    const dataDir = mkdtempSync(join(tmpdir(), 'shared-p720-'));
    const store = createOriginalsStore({ dataDir });
    for (const [path, bytes] of readZip((await sdk.package(did)).bytes)) {
      store.saveBytes(OWNER.sub, `${SITE}/originals/${path}`, bytes, path.endsWith('.json') ? 'application/json' : 'application/jsonl');
    }
    // The host learns of the author's rotation, which retires the key that signed the head.
    store.saveBytes(OWNER.sub, `${SITE}/originals/${signerPath(author.did)}/did.jsonl`, enc(author.newLog), 'application/jsonl');
    const saves = createSharedSaves({ store, now: () => t });
    const head = readFileSync(join(dataDir, 'hosted', SITE, 'originals', 'asset/did.jsonl'), 'utf8');

    const candidate = await sdk.sign(await sdk.prepareEdit(did, { parent: granted.original.checkpoint, name: 'Harbor, by the editor', editor }), edSigner);
    let submission: Submission | undefined;
    await sdk.submit(candidate, { submit: (sub) => { submission = sub; return Promise.reject(new Error('captured')); }, accepted: () => Promise.reject(new Error('unused')) }).catch(() => undefined);
    if (!submission) throw new Error('no submission captured');
    const parsed = parseSubmission(encodeSubmission({ ...submission, identities: submission.identities.filter((i) => i.did !== author.did) }));
    if ('http' in parsed) throw new Error('submission did not parse');
    const res = await saves.submit(SITE, parsed, OWNER);
    expect(res.status).toBe(422);
    expect(await res.json()).toMatchObject({ result: 'rejected', rule: 'P7.20' });
    expect(readFileSync(join(dataDir, 'hosted', SITE, 'originals', 'asset/did.jsonl'), 'utf8')).toBe(head);
  });
});
