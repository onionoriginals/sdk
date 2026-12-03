/**
 * A shared host (P6.7) stores the signer histories a submission brings only once its entry is
 * accepted. A rejected or stale-parent submission leaves the stored histories exactly as they were.
 */
import { describe, expect, test } from 'bun:test';
import { memoryHostStore, SharedHost, serializeLog, type HostStore, type OgEntry, type Submission } from '../src/og/index.js';
import { seeded, WebvhAuthor } from './helpers/originals.js';
import { webvhSigner, World } from './helpers/og-world.js';

/** The in-memory store, recording every putIdentity call. */
function spyStore() {
  const store = memoryHostStore();
  const puts: Array<{ did: string; log: string }> = [];
  const spy: HostStore = { ...store, putIdentity: (did, log) => (puts.push({ did, log }), store.putIdentity(did, log)) };
  return { store, spy, puts };
}

async function hosted() {
  const w = await World.create();
  const { store, spy, puts } = spyStore();
  await store.createLog(w.did, serializeLog(w.entries));
  await store.putIdentity(w.author.did, w.author.log());
  return { w, store, puts, host: new SharedHost(spy) };
}

const submit = (w: World, e: OgEntry, extra: Partial<Submission> = {}): Submission =>
  ({ original: w.did, entry: serializeLog([e]), resources: [], identities: [], ...extra });

describe('shared-host signer histories are stored only for an accepted entry (P6.7)', () => {
  test('a rejected submission leaves the identity it brought unstored', async () => {
    const { w, store, puts, host } = await hosted();
    const other = await webvhSigner();
    const forged = await w.entry((s) => { s.asset.name = 'x'; }, { key: other.key, push: false });
    const answer = await host.submit(submit(w, forged, { identities: [{ did: other.did, log: other.log() }] }));
    expect(answer).toMatchObject({ result: 'rejected' });
    expect(await store.getIdentity(other.did)).toBeUndefined();
    expect(puts).toEqual([]);
  });

  test('a rejected submission does not replace a stored identity with the one it brought', async () => {
    const { w, store, puts, host } = await hosted();
    const ed = await webvhSigner();
    const g = await w.entry((s) => { s.asset.editors = [{ did: ed.did, name: true, metadata: false, resource: false }]; });
    expect(await host.submit(submit(w, g, { identities: [{ did: ed.did, log: ed.log() }] }))).toMatchObject({ result: 'accepted' });
    puts.length = 0;
    const prior = await store.getIdentity(w.author.did);
    await (w.author.handle as WebvhAuthor).rotate([{ fragment: 'key-2', signer: seeded(161) }]);
    const byEditor = await w.entry((s) => { s.asset.name = 'e'; }, { by: ed, editor: true, push: false });
    const answer = await host.submit(submit(w, byEditor, { identities: [{ did: w.author.did, log: w.author.log() }, { did: ed.did, log: ed.log() }] }));
    expect(answer).toMatchObject({ result: 'rejected', rule: 'P7.20' });
    expect(await store.getIdentity(w.author.did)).toBe(prior);
    expect(puts).toEqual([]);
  });

  test('a stale-parent submission leaves the identity it brought unstored', async () => {
    const { w, store, puts, host } = await hosted();
    const base = w.head;
    const a = await w.entry((s) => { s.asset.name = 'A'; }, { parent: base, push: false });
    const b = await w.entry((s) => { s.asset.name = 'B'; }, { parent: base, push: false });
    expect(await host.submit(submit(w, a))).toMatchObject({ result: 'accepted' });
    puts.length = 0;
    const other = await webvhSigner();
    const answer = await host.submit(submit(w, b, { identities: [{ did: other.did, log: other.log() }] }));
    expect(answer).toEqual({ result: 'stale-parent', head: a.versionId });
    expect(await store.getIdentity(other.did)).toBeUndefined();
    expect(puts).toEqual([]);
  });

  test('an accepted submission stores the identities it was judged with', async () => {
    const { w, store, puts, host } = await hosted();
    const ed = await webvhSigner();
    const g = await w.entry((s) => { s.asset.editors = [{ did: ed.did, name: true, metadata: false, resource: false }]; });
    expect(await host.submit(submit(w, g))).toMatchObject({ result: 'accepted' });
    const byEditor = await w.entry((s) => { s.asset.name = 'by the editor'; }, { by: ed, editor: true, push: false });
    expect(await host.submit(submit(w, byEditor, { identities: [{ did: ed.did, log: ed.log() }] }))).toMatchObject({ result: 'accepted' });
    expect(await store.getIdentity(ed.did)).toBe(ed.log());
    expect(puts).toEqual([{ did: ed.did, log: ed.log() }]);
  });

  test('an accepted submission leaves an unreferenced identity it carried unstored', async () => {
    const { w, store, puts, host } = await hosted();
    const unrelated = (await webvhSigner()).did;
    await store.putIdentity(unrelated, 'PRIOR\n');
    const e = await w.entry((s) => { s.asset.name = 'renamed'; }, { push: false });
    const answer = await host.submit(submit(w, e, { identities: [{ did: unrelated, log: 'GARBAGE\n' }, { did: w.author.did, log: w.author.log() }] }));
    expect(answer).toMatchObject({ result: 'accepted' });
    expect(await store.getIdentity(unrelated)).toBe('PRIOR\n');
    expect(puts.some((p) => p.did === unrelated)).toBe(false);
    // The author's history, which the entry names, is the one stored.
    expect(puts).toEqual([{ did: w.author.did, log: w.author.log() }]);
  });
});
