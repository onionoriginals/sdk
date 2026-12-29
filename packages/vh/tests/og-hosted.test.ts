// did:og hosting (P6.7, P7.20, P3.6, P9.7, P14.11): the hosted vector and the host rows.
import { describe, expect, test } from 'bun:test';
import { checkAlias, hostedFiles, hostedLayout, memoryHostStore, parseLogFile, resourceDigest, resourceHeaders, SharedHost, verifyOriginal, type OgEntry, type Submission } from '../src/og/index.js';
import { bytesEqual, utf8, vbytes, vjson, vtext, vtree } from './helpers/og-vectors.js';
import { seeded, WebvhAuthor } from './helpers/originals.js';
import { axes, enc, labelOf, res, webvhSigner, World, type Signer } from './helpers/og-world.js';
import { serializeLog } from '../src/og/index.js';
import { identityKey } from '../src/og/state.js';
import { serializeLog as serializeVhLog } from '../src/log/index.js';

const OG = vjson('index.json').original as string;
const AUTHOR = vjson('index.json').author as string;

async function vectorHost() {
  const store = memoryHostStore();
  const lines = vtext('local/asset/did.jsonl');
  await store.createLog(OG, lines);
  await store.putIdentity(AUTHOR, vtext('local/author/did.jsonl'));
  return { store, host: new SharedHost(store) };
}

describe('hosted vector (T14-079, T14-063, P14.11)', () => {
  test('the shared-host saves in exchanges.json give accepted, stale-parent with the new head, already-accepted', async () => {
    const { store, host } = await vectorHost();
    const ex = vjson('hosted/exchanges.json');
    const head = (parseLogFile(vtext('local/asset/did.jsonl')).values as OgEntry[])[1].versionId;
    expect(head).toBe(ex.initialHead);
    for (const { request, response } of ex.exchanges) {
      expect(await host.submit(request as Submission)).toEqual(response);
    }
    // The host stored the accepted line byte for byte, and published nothing refused.
    expect(store.logs.get(OG)).toBe(vtext('hosted/served/originals/asset/did.jsonl'));
  });

  test('the served files are the alias log and the package unpacked under originals/', () => {
    const served = vtree('hosted/served');
    const v1 = vbytes('local/resources/v1.md'), v2 = vbytes('local/resources/v2.md');
    const files = hostedFiles({
      aliasLog: served['did.jsonl'], original: OG, assetLog: served['originals/asset/did.jsonl'],
      signers: [{ did: AUTHOR, log: vbytes('local/author/did.jsonl') }], resources: { [resourceDigest(v1)]: v1, [resourceDigest(v2)]: v2 },
    });
    expect(Object.keys(files).sort()).toEqual(Object.keys(served).sort());
    for (const [k, v] of Object.entries(files)) expect(bytesEqual(v, served[k])).toBe(true);
  });

  test('the layout and the resource headers are the vector\'s (P9.7)', () => {
    const layout = vjson('hosted/layout.json');
    const v1 = vbytes('local/resources/v1.md'), v2 = vbytes('local/resources/v2.md');
    const { note: _n, ...want } = layout;
    expect(hostedLayout(layout.alias, [v1, v2].map((b) => ({ digest: resourceDigest(b), mediaType: 'text/markdown' })))).toEqual(want);
  });

  test('T3-006/P3.6: the vector alias points to the did:og and entry 3 lists it, so it is confirmed', async () => {
    const log = parseLogFile(vtext('hosted/served/originals/asset/did.jsonl')).values as OgEntry[];
    const c = await checkAlias(vtext('hosted/served/did.jsonl'), OG, log[2]);
    expect(c).toMatchObject({ alias: vjson('index.json').alias, confirmed: true });
    // T3-004: listed by the state, but the state at entry 2 does not list it yet.
    expect((await checkAlias(vtext('hosted/served/did.jsonl'), OG, log[1])).confirmed).toBe(false);
  });

  test('T14-063: the served package verifies as the package, found from the alias', async () => {
    const served = vtree('hosted/served/originals');
    const inputs = Object.entries(served).filter(([n]) => n.startsWith('resources/')).map(([n, b]) => ({ kind: 'resource' as const, source: `https://host.example/field-notes/originals/${n}`, bytes: b }));
    const r = await verifyOriginal({
      original: OG,
      inputs: [
        { kind: 'log', source: 'https://host.example/field-notes/originals/asset/did.jsonl', bytes: served['asset/did.jsonl'] },
        { kind: 'signer-history', source: 'https://host.example/field-notes/originals/signers/…/did.jsonl', bytes: vbytes('local/author/did.jsonl'), did: AUTHOR },
        ...inputs,
      ],
    });
    // Every input the report depends on is supplied, so the set is self-contained wherever it came from (P7.21).
    expect(axes(r)).toMatchObject({ outcome: 'verified', state: 'valid-as-of', availability: 'complete', offline: 'self-contained' });
    expect(r.diagnostics).toEqual([]);
    expect(r.checkpoint).toBe(vjson('index.json').entries.e3);
  });
});

describe('alias rows (§3)', () => {
  async function alias(original: string, aka: string[]) {
    const a = await WebvhAuthor.create([{ fragment: 'k', signer: seeded(150) }], { domain: 'alias.example.com', alsoKnownAs: aka });
    return { did: a.did, log: (await import('../src/log/index.js')).serializeLog(a.entries), a };
  }

  test('T3-003: a did:webvh whose document points to a did:og that does not list it is not an alias', async () => {
    const w = await World.create();
    const al = await alias(w.did, [w.did]);
    expect((await checkAlias(al.log, w.did, w.head)).confirmed).toBe(false);
  });

  test('T3-004, T3-011: a listed alias whose document points elsewhere, or stops listing the did:og, is not confirmed; the did:og still verifies', async () => {
    const w = await World.create();
    const al = await alias(w.did, ['did:og:QmOther']);
    await w.entry((s) => { s.asset.aliases = [al.did]; });
    expect((await checkAlias(al.log, w.did, w.head)).confirmed).toBe(false);
    expect(axes(await w.verify()).outcome).toBe('verified');
  });
});

describe('host rows (§6, §7, §9)', () => {
  async function hosted() {
    const w = await World.create();
    const store = memoryHostStore();
    await store.createLog(w.did, serializeLog(w.entries));
    await store.putIdentity(w.author.did, w.author.log());
    return { w, store, host: new SharedHost(store) };
  }
  const submit = (w: World, e: OgEntry, extra: Partial<Submission> = {}): Submission => ({ original: w.did, entry: serializeLog([e]), resources: [], identities: [], ...extra });

  test('T6-010, T6-011: two submissions with one parent: one accepted, the other stale-parent with the new head; the reconciled candidate is accepted', async () => {
    const { w, host, store } = await hosted();
    const base = w.head;
    const a = await w.entry((s) => { s.asset.name = 'A'; }, { parent: base, push: false });
    const b = await w.entry((s) => { s.asset.name = 'B'; }, { parent: base, push: false });
    const [ra, rb] = await Promise.all([host.submit(submit(w, a)), host.submit(submit(w, b))]);
    expect(ra).toEqual({ result: 'accepted', checkpoint: a.versionId, head: a.versionId });
    expect(rb).toEqual({ result: 'stale-parent', head: a.versionId });
    expect(store.logs.get(w.did)).not.toContain(b.versionId);
    const reconciled = await w.entry((s) => { s.asset.name = 'B'; }, { parent: a, push: false });
    expect(await host.submit(submit(w, reconciled))).toMatchObject({ result: 'accepted' });
  });

  test('T6-013: a retry after a lost acknowledgement, after the head moved on, returns its checkpoint and the head', async () => {
    const { w, host } = await hosted();
    const a = await w.entry((s) => { s.asset.name = 'A'; });
    await host.submit(submit(w, a));
    const b = await w.entry((s) => { s.asset.name = 'B'; });
    await host.submit(submit(w, b));
    expect(await host.submit(submit(w, a))).toEqual({ result: 'already-accepted', checkpoint: a.versionId, head: b.versionId });
  });

  test('T6-029: a submission whose parent is the head but which does not verify, or brings bytes that do not match, is rejected with its rule and not stored', async () => {
    const { w, host, store } = await hosted();
    const mallory = await webvhSigner();
    const forged = await w.entry((s) => { s.asset.name = 'x'; }, { key: mallory.key, push: false });
    expect(await host.submit(submit(w, forged))).toMatchObject({ result: 'rejected', rule: 'P5.3' });
    const v2 = res('v2');
    const e = await w.entry((s) => w.version(s, v2), { push: false });
    expect(await host.submit(submit(w, e, { resources: [{ digest: resourceDigest(v2), bytes: res('other') }] }))).toMatchObject({ result: 'rejected', rule: 'P4.3' });
    expect(store.logs.get(w.did)!.split('\n').length).toBe(2);
    expect(await host.submit(submit(w, e, { resources: [{ digest: resourceDigest(v2), bytes: v2 }] }))).toMatchObject({ result: 'accepted' });
  });

  test('T7-052, T7-053: after a key removal, an editor entry extending an unendorsed entry is refused; a current-key author entry is accepted', async () => {
    const { w, host } = await hosted();
    const ed = await webvhSigner();
    const g = await w.entry((s) => { s.asset.editors = [{ did: ed.did, name: true, metadata: false, resource: false }]; });
    expect(await host.submit({ ...submit(w, g), identities: [{ did: ed.did, log: ed.log() }] })).toMatchObject({ result: 'accepted' });
    const k2 = seeded(160);
    await (w.author.handle as WebvhAuthor).rotate([{ fragment: 'key-2', signer: k2 }]);
    const identities = [{ did: w.author.did, log: w.author.log() }];
    const byEditor = await w.entry((s) => { s.asset.name = 'e'; }, { by: ed, editor: true, push: false });
    expect(await host.submit({ ...submit(w, byEditor), identities: [...identities, { did: ed.did, log: ed.log() }] })).toMatchObject({ result: 'rejected', rule: 'P7.20' });
    const byAuthor = await w.entry((s) => { s.asset.name = 'a'; }, { ref: w.author.ref('key-2'), key: k2, push: false });
    expect(await host.submit({ ...submit(w, byAuthor), identities })).toMatchObject({ result: 'accepted' });
  });

  test('T9-026: SVG and HTML are served sandboxed, never sniffed; plain media types keep their type', () => {
    expect(resourceHeaders('image/svg+xml')).toMatchObject({ 'Content-Type': 'image/svg+xml', 'X-Content-Type-Options': 'nosniff', 'Content-Security-Policy': expect.stringContaining('sandbox') });
    expect(resourceHeaders('text/html')['Content-Security-Policy']).toContain('sandbox');
    expect(resourceHeaders('text/markdown')).toEqual({ 'Content-Type': 'text/markdown', 'X-Content-Type-Options': 'nosniff' });
  });

  test('T14-064, T9-003: the signed mediaType is used, never the served one; a mixed snapshot fails its digest', async () => {
    const w = await World.create();
    const v2 = res('v2');
    await w.entry((s) => w.version(s, v2));
    // A host serves v1's bytes where v2 should be (mixed snapshot); the served Content-Type is not an input at all.
    const e = w.evidence({ resources: [res('version 1')] });
    e.inputs.push({ kind: 'resource', source: `https://h.example/originals/resources/${resourceDigest(v2)}`, bytes: res('version 1') });
    const r = await verifyOriginal(e);
    expect(axes(r).availability).toBe('partial');
    expect(labelOf(r, w.head)).toMatchObject({ status: 'accepted' });
  });

  test('genesis submission to an empty host, and a second genesis is stale', async () => {
    const w = await World.create();
    const store = memoryHostStore();
    const host = new SharedHost(store);
    await store.putIdentity(w.author.did, w.author.log());
    expect(await host.submit(submit(w, w.entries[0], { resources: [{ digest: resourceDigest(res('version 1')), bytes: res('version 1') }] }))).toMatchObject({ result: 'accepted' });
    expect(await host.submit(submit(w, w.entries[0]))).toMatchObject({ result: 'already-accepted' });
    expect(utf8(store.logs.get(w.did)!)).toEqual(enc(serializeLog(w.entries)));
  });
});

// P6.7: what a host may use as evidence for a signer DID, and what it must refuse and retain.
describe('historical authority at a shared host (P6.7, T6-031, T6-033)', () => {
  /** Where the host holds a signer's log for an Original: the store's first two arguments. */
  const keyOf = (w: World, s: Signer) => [w.did, identityKey(s.did)] as const;
  const idOf = (...signers: Signer[]) => signers.map((s) => ({ did: s.did, log: s.log() }));
  const submit = (w: World, e: OgEntry, identities: Submission['identities'] = []): Submission => ({ original: w.did, entry: serializeLog([e]), resources: [], identities });
  const rotate = (s: Signer, seed: number) => {
    const key = seeded(seed);
    return (s.handle as WebvhAuthor).rotate([{ fragment: 'key-2', signer: key }]).then(() => key);
  };
  const deactivate = (s: Signer) => {
    const a = s.handle as WebvhAuthor;
    return a.appendState(a.entries[a.entries.length - 1].state, { deactivated: true });
  };
  const KEY_REMOVED = { result: 'rejected', rule: 'P6.7', reason: 'key-removed-since' } as const;
  const DEACTIVATED = { result: 'rejected', rule: 'P6.7', reason: 'did-deactivated-since' } as const;

  /** A host holding an Original whose author granted `editors` a name change; `known` is the log it relies on for each signer. */
  async function hosted(editors: Signer[] = []) {
    const w = await World.create();
    if (editors.length) await w.entry((s) => { s.asset.editors = editors.map((e) => ({ did: e.did, name: true, metadata: false, resource: false })); });
    const store = memoryHostStore();
    await store.createLog(w.did, serializeLog(w.entries));
    const known = idOf(w.author, ...editors);
    for (const x of [w.author, ...editors]) await store.putSignerLog(...keyOf(w, x), x.log());
    return { w, store, known, host: new SharedHost(store) };
  }

  test('T6-031: an entry signed by a key since removed is refused with its reason; an old retry still answers; a current-key entry is accepted', async () => {
    const { w, store, host } = await hosted();
    const genesis = w.head;
    const old = await w.entry((s) => { s.asset.name = 'old key'; }, { push: false });
    const k2 = await rotate(w.author, 170);
    expect(await host.submit(submit(w, old, idOf(w.author)))).toEqual(KEY_REMOVED);
    expect(store.logs.get(w.did)).toBe(serializeLog(w.entries));
    expect(await host.submit(submit(w, genesis))).toEqual({ result: 'already-accepted', checkpoint: genesis.versionId, head: genesis.versionId });
    const next = await w.entry((s) => { s.asset.name = 'new key'; }, { ref: w.author.ref('key-2'), key: k2 });
    expect(await host.submit(submit(w, next))).toMatchObject({ result: 'accepted' });
  });

  test('P6.7: an editor whose key was removed is refused although the head is current-key, with or without the older log', async () => {
    const ed = await webvhSigner();
    const { w, store, known, host } = await hosted([ed]);
    const byOldKey = await w.entry((s) => { s.asset.name = 'x'; }, { by: ed, editor: true, push: false });
    await rotate(ed, 171);
    await store.putSignerLog(...keyOf(w, ed), ed.log());
    expect(await host.submit(submit(w, byOldKey))).toEqual(KEY_REMOVED);
    expect(await host.submit(submit(w, byOldKey, known))).toEqual(KEY_REMOVED);
    expect(await store.getSignerLog(...keyOf(w, ed))).toBe(ed.log());
    expect(store.logs.get(w.did)).toBe(serializeLog(w.entries));
  });

  test('T6-033(a): after a key-removed-since refusal and a restart, another entry and the original one are refused with only the older log', async () => {
    const { w, store, known, host } = await hosted();
    const a = await w.entry((s) => { s.asset.name = 'a'; }, { push: false });
    const b = await w.entry((s) => { s.asset.name = 'b'; }, { push: false });
    await rotate(w.author, 172);
    expect(await host.submit(submit(w, a, idOf(w.author)))).toEqual(KEY_REMOVED);
    const again = new SharedHost(store);
    expect(await again.submit(submit(w, b, known))).toEqual(KEY_REMOVED);
    expect(await again.submit(submit(w, a, known))).toEqual(KEY_REMOVED);
    expect(store.logs.get(w.did)).toBe(serializeLog(w.entries));
  });

  test('T6-033(b): an editor entry refused for the author DID\'s deactivation; another editor is refused after a restart with only the older logs', async () => {
    const [e1, e2] = [await webvhSigner(), await webvhSigner()];
    const { w, store, known, host } = await hosted([e1, e2]);
    const a = await w.entry((s) => { s.asset.name = 'a'; }, { by: e1, editor: true, push: false });
    const b = await w.entry((s) => { s.asset.name = 'b'; }, { by: e2, editor: true, push: false });
    await deactivate(w.author);
    expect(await host.submit(submit(w, a, idOf(w.author, e1)))).toEqual(DEACTIVATED);
    const again = new SharedHost(store);
    expect(await again.submit(submit(w, b, known))).toEqual(DEACTIVATED);
    expect(await again.submit(submit(w, a, known))).toEqual(DEACTIVATED);
  });

  test('P7.9: a deactivated signer DID is refused, and so is a genesis entry signed by a removed key', async () => {
    const { w, host } = await hosted();
    const e = await w.entry((s) => { s.asset.name = 'x'; }, { push: false });
    await deactivate(w.author);
    expect(await host.submit(submit(w, e, idOf(w.author)))).toEqual(DEACTIVATED);
    const w2 = await World.create();
    await rotate(w2.author, 173);
    const store = memoryHostStore();
    expect(await new SharedHost(store).submit(submit(w2, w2.entries[0], idOf(w2.author)))).toEqual(KEY_REMOVED);
    expect(store.logs.has(w2.did)).toBe(false);
  });

  test('P7.20: evidence behind a refusal under P7.20 is retained too', async () => {
    const ed = await webvhSigner();
    const { w, known, host } = await hosted([ed]);
    const e = await w.entry((s) => { s.asset.name = 'x'; }, { by: ed, editor: true, push: false });
    await rotate(w.author, 174);
    expect(await host.submit(submit(w, e, idOf(w.author, ed)))).toMatchObject({ result: 'rejected', rule: 'P7.20' });
    expect(await host.submit(submit(w, e, known))).toMatchObject({ result: 'rejected', rule: 'P7.20' });
  });

  test('P6.7: a supplied log replaces the held one only if it verifies and extends it', async () => {
    const { w, store, host } = await hosted();
    const base = (w.author.handle as WebvhAuthor).entries.slice();
    const k2 = await rotate(w.author, 175);
    const held = w.author.log();
    await store.putSignerLog(...keyOf(w, w.author), held);
    // A fork of the author's log from its first version, signed with the same update key.
    const fork = Object.assign(Object.create(Object.getPrototypeOf(w.author.handle)), w.author.handle, { entries: base.slice() }) as WebvhAuthor;
    await fork.rotate([{ fragment: 'key-3', signer: seeded(176) }]);
    await fork.rotate([{ fragment: 'key-4', signer: seeded(177) }]);
    const lines = held.trimEnd().split('\n');
    const tampered = `${lines[0]}\n${lines[1].replace('key-2', 'key-9')}\n`;
    const bad: Record<string, string> = {
      older: `${lines[0]}\n`, forked: serializeVhLog(fork.entries), tampered, garbage: 'not a log\n', empty: '', 'another DID\'s': (await webvhSigner()).log(),
    };
    for (const [what, log] of Object.entries(bad)) {
      const e = await w.entry((s) => { s.asset.name = `with ${what}`; }, { ref: w.author.ref('key-2'), key: k2 });
      expect([what, await host.submit(submit(w, e, [{ did: w.author.did, log }]))]).toEqual([what, { result: 'accepted', checkpoint: e.versionId, head: e.versionId }]);
      expect(await store.getSignerLog(...keyOf(w, w.author))).toBe(held);
    }
    // An extension replaces it, wherever it stands among the logs supplied.
    const k5 = seeded(178);
    await (w.author.handle as WebvhAuthor).rotate([{ fragment: 'key-5', signer: k5 }]);
    const e = await w.entry((s) => { s.asset.name = 'extended'; }, { ref: w.author.ref('key-5'), key: k5 });
    expect(await host.submit(submit(w, e, [{ did: w.author.did, log: bad.older }, ...idOf(w.author)]))).toMatchObject({ result: 'accepted' });
    // The log with the most entries is the one used, however long the text of the others.
    const k6 = seeded(190);
    await (w.author.handle as WebvhAuthor).rotate([{ fragment: 'key-5', signer: k5 }, { fragment: 'key-6', signer: k6 }]);
    const wide = bad.older.replace(/\n$/, `${' '.repeat(20_000)}\n`);
    const e6 = await w.entry((s) => { s.asset.name = 'six'; }, { ref: w.author.ref('key-6'), key: k6 });
    expect(await host.submit(submit(w, e6, [{ did: w.author.did, log: wide }, ...idOf(w.author), { did: w.author.did, log: bad.forked }]))).toMatchObject({ result: 'accepted' });
    // The same versions in fewer bytes take the place of a padded copy, never the other way round.
    const clean = w.author.log();
    const repeated = `${clean.trimEnd().split('\n').map((l) => { const x = JSON.parse(l); return JSON.stringify({ ...x, proof: Array(8).fill(x.proof[0]) }); }).join('\n')}\n`;
    const next = (name: string) => w.entry((s) => { s.asset.name = name; }, { ref: w.author.ref('key-5'), key: k5 });
    for (const [held, given] of [[clean, repeated], [repeated, clean]]) {
      await store.putSignerLog(...keyOf(w, w.author), held);
      expect(await host.submit(submit(w, await next(`${held.length}`), [{ did: w.author.did, log: given }]))).toMatchObject({ result: 'accepted' });
      expect(await store.getSignerLog(...keyOf(w, w.author))).toBe(clean);
    }
    expect(await store.getSignerLog(...keyOf(w, w.author))).toBe(w.author.log());
  });

  test('P6.7: a submission that is stale, does not verify or names no such signer leaves the held logs alone', async () => {
    const { w, store, host } = await hosted();
    const held = await store.getSignerLog(...keyOf(w, w.author));
    const stale = await w.entry((s) => { s.asset.name = 'stale'; }, { push: false });
    await host.submit(submit(w, await w.entry((s) => { s.asset.name = 'first'; })));
    await rotate(w.author, 179);
    const mallory = await webvhSigner();
    const forged = await w.entry((s) => { s.asset.name = 'forged'; }, { key: mallory.key, push: false });
    expect(await host.submit(submit(w, stale, idOf(w.author, mallory)))).toMatchObject({ result: 'stale-parent' });
    expect(await host.submit(submit(w, forged, [...idOf(w.author, mallory), { did: w.author.did, log: 'garbage\n' }]))).toMatchObject({ result: 'rejected' });
    expect(await store.getSignerLog(...keyOf(w, w.author))).toBe(held);
    expect(await store.getIdentity(mallory.did)).toBeUndefined();
    expect(await store.getSignerLog(...keyOf(w, mallory))).toBeUndefined();
  });

  test('P6.7: a held log that does not verify is no evidence, and the first log that verifies takes its place', async () => {
    const { w, store, host } = await hosted();
    await store.putSignerLog(...keyOf(w, w.author), 'left by an earlier version\n');
    const e = await w.entry((s) => { s.asset.name = 'x'; });
    expect((await host.submit(submit(w, e))).result).toBe('rejected');
    expect(await host.submit(submit(w, e, idOf(w.author)))).toMatchObject({ result: 'accepted' });
    expect(await store.getSignerLog(...keyOf(w, w.author))).toBe(w.author.log());
  });

  test('P14.13: a signer log past the version limit is refused, since a key removal after the limit would go unseen; its first versions still count', async () => {
    const { w, store, host } = await hosted();
    const a = w.author.handle as WebvhAuthor;
    const e = await w.entry((s) => { s.asset.name = 'x'; }, { push: false });
    while (a.entries.length <= 1_000) await a.appendState(a.entries[0].state);
    expect(await host.submit(submit(w, e, idOf(w.author)))).toMatchObject({ result: 'rejected', rule: 'P14.13' });
    expect(await store.getSignerLog(...keyOf(w, w.author))).toBe(serializeVhLog(a.entries.slice(0, 1_000)));
    // A removal among the first versions counts, and is kept, although the log goes on past the limit.
    const b = await webvhSigner();
    const w2 = await World.create(b);
    const store2 = memoryHostStore();
    await store2.createLog(w2.did, serializeLog(w2.entries));
    const first = b.log();
    const old = await w2.entry((s) => { s.asset.name = 'x'; }, { push: false });
    await rotate(b, 187);
    const h = b.handle as WebvhAuthor;
    while (h.entries.length <= 1_000) await h.appendState(h.entries[1].state);
    expect(await new SharedHost(store2).submit(submit(w2, old, idOf(b)))).toEqual(KEY_REMOVED);
    expect(await new SharedHost(store2).submit(submit(w2, old, [{ did: b.did, log: first }]))).toEqual(KEY_REMOVED);
  }, 60_000);

  test('P6.7: signer logs are held per Original, so a log planted through a stranger\'s Original locks nobody out of another', async () => {
    const author = await webvhSigner();
    const mine = await World.create(author);
    const base = (author.handle as WebvhAuthor).entries.slice();
    // A thief with the author's old update key forks the author's log and is first to show it to the host.
    const fork = Object.assign(Object.create(Object.getPrototypeOf(author.handle)), author.handle, { entries: base }) as WebvhAuthor;
    await fork.rotate([{ fragment: 'key-9', signer: seeded(182) }]);
    const stranger = await World.create();
    const store = memoryHostStore();
    const host = new SharedHost(store);
    const planted = [...idOf(stranger.author), { did: author.did, log: serializeVhLog(fork.entries) }];
    expect(await host.submit(submit(stranger, stranger.entries[0], planted))).toMatchObject({ result: 'accepted' });
    const grant = await stranger.entry((s) => { s.asset.editors = [{ did: author.did, name: true, metadata: false, resource: false }]; });
    expect(await host.submit(submit(stranger, grant, planted))).toMatchObject({ result: 'accepted' });
    await (author.handle as WebvhAuthor).rotate([{ fragment: 'key-2', signer: seeded(183) }, { fragment: 'key-1', signer: author.key }]);
    expect(await host.submit(submit(mine, mine.entries[0], idOf(author)))).toMatchObject({ result: 'accepted' });
    expect(await store.getSignerLog(...keyOf(mine, author))).toBe(author.log());
  });

  test('P5.6: an editor entry is refused while the author\'s own log is missing or does not verify', async () => {
    for (const authorLog of [undefined, 'left by an earlier version\n']) {
      const ed = await webvhSigner();
      const w = await World.create();
      await w.entry((s) => { s.asset.editors = [{ did: ed.did, name: true, metadata: false, resource: false }]; });
      const store = memoryHostStore();
      await store.createLog(w.did, serializeLog(w.entries));
      if (authorLog) await store.putIdentity(w.author.did, authorLog);
      const e = await w.entry((s) => { s.asset.name = 'x'; }, { by: ed, editor: true, push: false });
      expect(await new SharedHost(store).submit(submit(w, e, idOf(ed)))).toMatchObject({ result: 'rejected', rule: 'P5.6' });
      expect(await new SharedHost(store).submit(submit(w, e, idOf(ed, w.author)))).toMatchObject({ result: 'accepted' });
    }
  });

  test('P5.14: a signer that moved is the same signer, so its removal still counts under the DID of its new location', async () => {
    const ed = await webvhSigner();
    const a = ed.handle as WebvhAuthor;
    const w = await World.create();
    const store = memoryHostStore();
    // The host holds the editor's newest log, kept while the editor was named by the old DID.
    await a.move('moved.example.com', [{ fragment: 'key-1', signer: ed.key }]);
    const moved = a.entries[1].state.id as string;
    const older = ed.log();
    const at = a.entries[1];
    await a.rotate([{ fragment: 'key-2', signer: seeded(184) }]);
    await w.entry((s) => { s.asset.editors = [{ did: moved, name: true, metadata: false, resource: false }]; });
    await store.createLog(w.did, serializeLog(w.entries));
    await store.putSignerLog(...keyOf(w, w.author), w.author.log());
    await store.putSignerLog(...keyOf(w, ed), ed.log());
    const e = await w.entry((s) => { s.asset.name = 'x'; }, { by: { ...ed, did: moved }, editor: true, ref: { did: moved, verificationMethod: `${moved}#key-1`, versionId: at.versionId }, push: false });
    expect(await new SharedHost(store).submit(submit(w, e, [{ did: moved, log: older }]))).toEqual(KEY_REMOVED);
  });

  test('P6.7, P6.2: the signer logs are written before the resources, and those before the line; a refusal waits for them too', async () => {
    const w = await World.create();
    const inner = memoryHostStore();
    const wrote: string[] = [];
    let fail = false;
    const store = {
      ...inner,
      putSignerLog: (o: string, i: string, l: string) => (fail ? Promise.reject(new Error('disk full')) : (wrote.push('signer'), inner.putSignerLog(o, i, l))),
      putResource: (o: string, d: string, b: Uint8Array) => (wrote.push('resource'), inner.putResource(o, d, b)),
      createLog: (o: string, l: string) => (wrote.push('line'), inner.createLog(o, l)),
    };
    const host = new SharedHost(store);
    const [[digest, bytes]] = [...w.resources];
    expect(await host.submit({ ...submit(w, w.entries[0], idOf(w.author)), resources: [{ digest, bytes }] })).toMatchObject({ result: 'accepted' });
    expect(wrote).toEqual(['signer', 'resource', 'line']);
    const old = await w.entry((s) => { s.asset.name = 'x'; }, { push: false });
    await rotate(w.author, 185);
    fail = true;
    await expect(host.submit(submit(w, old, idOf(w.author)))).rejects.toThrow('disk full');
    fail = false;
    expect(await host.submit(submit(w, old, idOf(w.author)))).toEqual(KEY_REMOVED);
    // P4.3: a verified entry whose resource bytes do not match still teaches the host the removal.
    const w2 = await World.create();
    const store2 = memoryHostStore();
    await store2.createLog(w2.did, serializeLog(w2.entries));
    await store2.putSignerLog(...keyOf(w2, w2.author), w2.author.log());
    const old2 = await w2.entry((s) => { s.asset.name = 'old'; }, { push: false });
    const k2 = await rotate(w2.author, 186);
    const e2 = await w2.entry((s) => { s.asset.name = 'new'; }, { ref: w2.author.ref('key-2'), key: k2, push: false });
    expect(await new SharedHost(store2).submit({ ...submit(w2, e2, idOf(w2.author)), resources: [{ digest, bytes: enc('other') }] })).toMatchObject({ result: 'rejected', rule: 'P4.3' });
    expect(await new SharedHost(store2).submit(submit(w2, old2))).toEqual(KEY_REMOVED);
  });

  test('P6.7: after an upgrade, nothing an earlier version stored for anyone hides a removal the store holds under the DID', async () => {
    const author = await webvhSigner();
    const w = await World.create(author);
    const base = (author.handle as WebvhAuthor).entries.slice();
    const older = author.log();
    const old = await w.entry((s) => { s.asset.name = 'old key'; }, { push: false });
    await rotate(author, 188);
    // The removed key's holder also has the old update key, and forks the log so that it keeps the key.
    const fork = Object.assign(Object.create(Object.getPrototypeOf(author.handle)), author.handle, { entries: base }) as WebvhAuthor;
    for (let i = 0; i < 3; i++) await fork.appendState(base[0].state);
    for (const given of [older, serializeVhLog(fork.entries), undefined]) {
      const store = memoryHostStore();
      await store.createLog(w.did, serializeLog(w.entries));
      await store.putIdentity(author.did, author.log());
      for (const name of [`${w.did} ${identityKey(author.did)}`, identityKey(author.did), JSON.stringify([w.did, identityKey(author.did)])]) await store.putIdentity(name, older);
      expect(await new SharedHost(store).submit(submit(w, old, given ? [{ did: author.did, log: given }] : []))).toEqual(KEY_REMOVED);
      expect(await store.getSignerLog(...keyOf(w, author))).toBe(author.log());
    }
  });

  test('P5.17: an entry outside any grant is refused before a signer log is read or verified; a log with too many proofs is not evidence', async () => {
    const { w, store, host } = await hosted();
    const mallory = await webvhSigner();
    let reads = 0;
    const counting = { ...store, getSignerLog: (o: string, i: string) => (reads++, store.getSignerLog(o, i)) };
    const e = await w.entry((s) => { s.asset.name = 'x'; }, { by: mallory, editor: true, push: false });
    expect(await new SharedHost(counting).submit(submit(w, e, idOf(mallory)))).toMatchObject({ result: 'rejected', rule: 'P5.17' });
    expect(reads).toBe(0);
    const held = w.author.log();
    const old = await w.entry((s) => { s.asset.name = 'y'; }, { push: false });
    await rotate(w.author, 189);
    const padded = `${w.author.log().trimEnd().split('\n').map((l) => { const x = JSON.parse(l); return JSON.stringify({ ...x, proof: Array(9).fill(x.proof[0]) }); }).join('\n')}\n`;
    expect(await host.submit(submit(w, old, [{ did: w.author.did, log: padded }]))).toMatchObject({ result: 'accepted' });
    expect(await store.getSignerLog(...keyOf(w, w.author))).toBe(held);
  });
});
