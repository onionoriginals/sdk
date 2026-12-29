// did:og reports label every entry they considered (P7.19), name the rule that fits (P14.25), and are
// built for histories as long as the format allows (P14.13).
import { describe, expect, test } from 'bun:test';
import {
  carriedOgDisclosure, encodeEnvelope, encodeMetadata, ogHash, readCarriedFile, scidInput, serializeLog, verifyOriginal, verifyOriginalForBuyer, writeCarriedOgFile,
  type OgEntry,
} from '../src/og/index.js';
import type { JsonObject } from '../src/json/index.js';
import { anchoring, Chain, history, publication } from './helpers/og-chain.js';
import { axes, enc, labelOf, res, webvhSigner, World, type Signer } from './helpers/og-world.js';

const SAT = 'did:btco:reg:5000';
const SAT2 = 'did:btco:reg:6000';
const anchorTo = (sat: string) => (s: any) => { s.asset.aliases = [sat]; s.asset.body = 'none'; };
const rename = (name: string) => (s: any) => { s.asset.name = name; };

describe('long histories (P14.13)', () => {
  test('T7-010, T14-071: a log of 10,000 entries verifies, and every entry before the last is endorsed', async () => {
    const w = await World.create();
    while (w.entries.length < 10_000) await w.entry(rename(`n${w.entries.length}`));
    const r = await w.verify();
    expect(axes(r)).toMatchObject({ outcome: 'verified', state: 'valid-as-of' });
    expect(r.checkpoint).toBe(w.head.versionId);
    expect(r.entries).toHaveLength(10_000);
    expect(r.entries.filter((e) => e.status === 'accepted' && e.endorsed)).toHaveLength(9_999);
  }, 60_000);

  test('T6-018: an author entry supersedes a whole editor branch, every entry of it conflicting, and nothing else', async () => {
    const w = await World.create();
    const ed = await webvhSigner();
    const base = await w.entry((s) => { s.asset.editors = [{ did: ed.did, name: true, metadata: false, resource: false }]; });
    const branch: OgEntry[] = [];
    for (let k = 0; k < 4; k++) branch.push(await w.entry(rename(`ed ${k}`), { parent: branch.at(-1) ?? base, by: ed, editor: true, push: false }));
    const wins = await w.entry((s) => { s.asset.name = 'author'; s.supersedes = [branch[0].versionId]; }, { parent: base, push: false });
    const r = await w.verify({ logs: [[...w.entries, ...branch], [...w.entries, wins]], signers: [w.author, ed] });
    expect(branch.map((e) => labelOf(r, e)?.status)).toEqual(branch.map(() => 'conflicting'));
    expect(r.checkpoint).toBe(wins.versionId);
    expect(labelOf(r, base)).toMatchObject({ status: 'accepted', endorsed: true });
  });

  test('P7.20: an editor entry does not endorse; an author entry below it does', async () => {
    const w = await World.create();
    const ed = await webvhSigner();
    const grant = await w.entry((s) => { s.asset.editors = [{ did: ed.did, name: true, metadata: false, resource: false }]; });
    const byEditor = await w.entry(rename('ed'), { by: ed, editor: true });
    const before = await w.verify({ signers: [w.author, ed] });
    expect(labelOf(before, grant)).toMatchObject({ status: 'accepted', endorsed: false });
    await w.entry(rename('author'));
    const after = await w.verify({ signers: [w.author, ed] });
    expect(labelOf(after, grant)).toMatchObject({ endorsed: true });
    expect(labelOf(after, byEditor)).toMatchObject({ endorsed: true });
    expect(labelOf(after, w.head)).toMatchObject({ endorsed: false });
  });
});

/** An anchored Original with an editor whose log the evidence can leave out. */
async function withEditor() {
  const w = await World.create();
  const ed = await webvhSigner();
  await w.entry((s) => { s.asset.editors = [{ did: ed.did, name: true, metadata: false, resource: false }]; });
  const anchor = await w.entry(anchorTo(SAT));
  const chain = new Chain();
  chain.publish(SAT, anchoring(w));
  return { w, ed, anchor, chain };
}
const publish = (chain: Chain, e: OgEntry, signers: Signer[] = []) => chain.publish(SAT, publication({ entries: [e] }, signers.map((s) => history(s))))[0];

describe('entries waiting on an unverifiable inscription (P9.36)', () => {
  async function blocked() {
    const { w, ed, anchor, chain } = await withEditor();
    const next = (parent: OgEntry, name: string, opts = {}) => w.entry(rename(name), { parent, push: false, ...opts });
    const x = await next(anchor, 'x', { by: ed, editor: true });
    const y = await next(anchor, 'y');
    const z = await next(x, 'z');
    const zz = await next(z, 'zz', { by: ed, editor: true });
    const elsewhere = await next(await next(anchor, 'never inscribed'), 'elsewhere');
    const forged = await next(anchor, 'forged', { key: ed.key });
    const ids = [x, y, z, zz, elsewhere, forged].map((e) => publish(chain, e));
    return { w, ed, chain, x, y, z, zz, elsewhere, forged, ids };
  }

  test('T9-112, T9-117, T9-122: one extending the same head, or the unverifiable entry through others, is labelled waiting', async () => {
    const { w, chain, x, y, z, zz, ids } = await blocked();
    const r = await verifyOriginal(chain.evidence(w.did));
    expect(labelOf(r, x)).toEqual({ versionId: x.versionId, status: 'unverifiable' });
    for (const e of [y, z, zz]) expect(labelOf(r, e)).toEqual({ versionId: e.versionId, status: 'waiting' });
    expect(r.bitcoin?.waiting).toEqual([1, 2, 3].map((k) => ({ inscription: ids[k], waitsOn: ids[0] })));
    expect(r.bitcoin?.unverifiable.map((u) => u.inscription)).toEqual([ids[0]]);
    expect(axes(r)).toMatchObject({ state: 'current', bitcoin: 'anchored' });
    expect(r.checkpoint).toBe(w.head.versionId);
  });

  test('P9.13, P9.15: one on another branch is ignored and one with a bad signature rejected, neither waiting', async () => {
    const { w, chain, elsewhere, forged } = await blocked();
    const r = await verifyOriginal(chain.evidence(w.did));
    expect(labelOf(r, elsewhere)).toEqual({ versionId: elsewhere.versionId, status: 'ignored' });
    expect(labelOf(r, forged)).toMatchObject({ status: 'rejected' });
  });

  test('T9-123: once the missing log is supplied, the head follows the first and what extends it', async () => {
    const { w, ed, chain, x, y, z, zz } = await blocked();
    chain.supply(history(ed));
    const r = await verifyOriginal(chain.evidence(w.did));
    for (const e of [x, z, zz]) expect(labelOf(r, e)).toMatchObject({ status: 'accepted', ordering: 'chain-ordered' });
    expect(labelOf(r, y)).toEqual({ versionId: y.versionId, status: 'ignored' });
    expect(r.checkpoint).toBe(zz.versionId);
  });
});

describe('many entries waiting on an unverifiable inscription (P9.36)', () => {
  /** An undecided entry, `first` others beside it, `second` that extend the last of those, and one more that does. */
  async function crowded(first: number, second: number) {
    const { w, ed, anchor, chain } = await withEditor();
    const next = (parent: OgEntry, name: string) => w.entry(rename(name), { parent, by: ed, editor: true, push: false });
    const x = await next(anchor, 'x');
    const beside: OgEntry[] = [];
    for (let k = 0; k < first; k++) beside.push(await next(anchor, `beside ${k}`));
    const after: OgEntry[] = [];
    for (let k = 0; k < second; k++) after.push(await next(beside.at(-1)!, `after ${k}`));
    return { w, ed, anchor, chain, x, beside, after, last: await next(beside.at(-1)!, 'last') };
  }
  const statuses = (r: Awaited<ReturnType<typeof verifyOriginal>>, entries: OgEntry[]) => {
    const by = new Map(r.entries.map((e) => [e.versionId, e.status]));
    return new Set(entries.map((e) => by.get(e.versionId)));
  };

  test('thousands of them are each listed, and the accepted log is what it is without them', async () => {
    const { w, chain, x, beside, after, last } = await crowded(1_500, 1_500);
    const without = await verifyOriginal(chain.evidence(w.did));
    for (const e of [x, ...beside, ...after, last]) publish(chain, e);
    const r = await verifyOriginal(chain.evidence(w.did));
    expect(statuses(r, [x])).toEqual(new Set(['unverifiable']));
    expect(statuses(r, [...beside, ...after, last])).toEqual(new Set(['waiting']));
    expect(r.bitcoin?.waiting).toHaveLength(3_001);
    expect(r.checkpoint).toBe(without.checkpoint);
    expect(r.axes).toEqual({ ...without.axes, offline: 'needs-external' });
    expect(r.entries.filter((e) => e.status === 'accepted')).toEqual(without.entries);
  }, 60_000);

  test('an author entry after them, and what extends it, are listed as waiting and followed once the log is supplied', async () => {
    // More pairs to compare than a verification does: what the later entries extend is not looked up.
    const { w, ed, anchor, chain, x, beside, after } = await crowded(100, 100);
    const good = await w.entry(rename('good'), { parent: x, push: false });
    const further = await w.entry(rename('further'), { parent: good, push: false });
    const another = await World.create(w.author);
    for (let k = 1; k < w.entries.length; k++) await another.entry((s) => { s.asset.body = 'none'; });
    const theirs = await another.entry(rename('of another Original'), { parent: await another.entry(), push: false });
    for (const e of [x, ...beside, ...after, good, further, theirs]) publish(chain, e);
    const r = await verifyOriginal(chain.evidence(w.did));
    expect(statuses(r, [...beside, ...after, good, further])).toEqual(new Set(['waiting']));
    expect(labelOf(r, theirs)?.status).toBe('ignored');
    expect(r.checkpoint).toBe(anchor.versionId);

    const signed = new Chain();
    signed.publish(SAT, anchoring(w));
    for (const e of [x, ...beside, good, further]) publish(signed, e, [ed]);
    const supplied = await verifyOriginal(signed.evidence(w.did));
    expect(supplied.checkpoint).toBe(further.versionId);
    expect(statuses(supplied, [x, good, further])).toEqual(new Set(['accepted']));
    expect(statuses(supplied, beside)).toEqual(new Set(['ignored']));
  }, 30_000);

  test('one inscribed many times is compared as one, and other content under its versionId extends nothing', async () => {
    const { w, chain, x, beside, after, last } = await crowded(20, 1);
    for (const e of [x, ...beside]) publish(chain, e);
    for (let k = 0; k < 500; k++) publish(chain, after[0]);
    const altered = { ...last, versionId: after[0].versionId };
    const elsewhere = await w.entry(rename('elsewhere'), { parent: await w.entry(rename('never inscribed'), { push: false }), push: false });
    for (const e of [altered, elsewhere, last]) publish(chain, e);
    const r = await verifyOriginal(chain.evidence(w.did));
    // Every inscription is listed, the entry has one label, and the ones after it are still looked up.
    expect(r.bitcoin?.waiting).toHaveLength(521);
    expect(r.entries.filter((e) => e.versionId === after[0].versionId)).toEqual([{ versionId: after[0].versionId, status: 'waiting' }]);
    expect(labelOf(r, last)?.status).toBe('waiting');
    expect(labelOf(r, elsewhere)?.status).toBe('ignored');
  }, 30_000);
});

describe('a second valid anchor (P9.16)', () => {
  test('T9-013: its anchoring entry and what extends it on that sat are conflicting; what both share is accepted', async () => {
    const w = await World.create();
    const base = w.head;
    const opts = (parent: OgEntry) => ({ parent, push: false });
    const a = await w.entry(anchorTo(SAT), opts(base));
    const b = await w.entry(anchorTo(SAT2), opts(base));
    const c = await w.entry(rename('after a'), opts(a));
    const chain = new Chain();
    chain.publish(SAT2, anchoring(w, { entries: [base, b] }));
    chain.publish(SAT, anchoring(w, { entries: [base, a] }));
    publish(chain, c, [w.author]);
    const r = await verifyOriginal(chain.evidence(w.did));
    expect(r.checkpoint).toBe(b.versionId);
    expect(labelOf(r, base)).toMatchObject({ status: 'accepted' });
    expect(labelOf(r, b)).toMatchObject({ status: 'accepted' });
    for (const e of [a, c]) expect(labelOf(r, e)).toEqual({ versionId: e.versionId, status: 'conflicting' });
    // The same labels when a copy of the losing branch is supplied too: no entry is listed twice.
    const copy = { kind: 'log' as const, source: 'copy', bytes: enc(serializeLog([base, a, c])) };
    const again = await verifyOriginal(chain.evidence(w.did, { extra: [copy] }));
    expect(again.entries).toEqual(r.entries);
  });
});

describe('one label for each entry (P7.19)', () => {
  test('an accepted entry inscribed again, or again in a second anchoring publication on the sat, is accepted once', async () => {
    const w = await World.create();
    const base = w.head;
    const anchor = await w.entry(anchorTo(SAT), { parent: base, push: false });
    const other = await w.entry((s) => { anchorTo(SAT)(s); s.asset.name = 'other'; }, { parent: base, push: false });
    const x = await w.entry(rename('x'), { parent: anchor, push: false });
    const chain = new Chain();
    chain.publish(SAT, anchoring(w, { entries: [base, anchor] }));
    for (const e of [x, x]) publish(chain, e);
    chain.publish(SAT, anchoring(w, { entries: [base, other] }));
    const r = await verifyOriginal(chain.evidence(w.did));
    expect(r.entries.map((e) => [e.versionId, e.status]).sort()).toEqual([[base.versionId, 'accepted'], [anchor.versionId, 'accepted'], [x.versionId, 'accepted'], [other.versionId, 'ignored']].sort());
  });

  test('P5.4: a copy whose signature fails does not label the entry when another copy is undecided or accepted', async () => {
    const { w, ed, anchor, chain } = await withEditor();
    const x = await w.entry(rename('x'), { parent: anchor, by: ed, editor: true, push: false });
    const y = await w.entry(rename('y'), { parent: anchor, push: false });
    const spoiled = { ...y, proof: [{ ...(y.proof[0] as JsonObject), proofValue: (x.proof[0] as JsonObject).proofValue }] } as OgEntry;
    const fails = (r: Awaited<ReturnType<typeof verifyOriginal>>) => r.diagnostics.filter((d) => d.code === 'entry-rejected').map((d) => d.item.id);

    publish(chain, x);
    publish(chain, spoiled);
    const alone = await verifyOriginal(chain.evidence(w.did));
    expect(labelOf(alone, y)?.status).toBe('rejected');
    expect(fails(alone)).toEqual([y.versionId]);
    publish(chain, y);
    const both = await verifyOriginal(chain.evidence(w.did));
    expect(both.entries.filter((e) => e.versionId === y.versionId)).toEqual([{ versionId: y.versionId, status: 'waiting' }]);
    expect(fails(both)).toEqual([]);

    const decided = new Chain();
    decided.publish(SAT, anchoring(w));
    for (const e of [spoiled, y]) publish(decided, e);
    const accepted = await verifyOriginal(decided.evidence(w.did));
    expect(accepted.entries.filter((e) => e.versionId === y.versionId)).toMatchObject([{ status: 'accepted' }]);
    expect(fails(accepted)).toEqual([]);
  });
});

describe('the rule of anchoring-sat-not-read (P14.25)', () => {
  test('T9-032: P7.14 when the named sat is not read at all, P9.17 when not in full, P9.10 when indexes disagree', async () => {
    const w = await World.create();
    await w.entry(anchorTo(SAT));
    const chain = new Chain();
    chain.publish(SAT, anchoring(w));
    const extra = [{ kind: 'log' as const, source: 'copy', bytes: enc(serializeLog(w.entries)) }];
    const rules = async (reads: ReturnType<Chain['read']>[]) => {
      const r = await verifyOriginal(chain.evidence(w.did, { reads, extra }));
      expect(axes(r)).toMatchObject({ bitcoin: 'missing-evidence', outcome: 'incomplete' });
      return r.diagnostics.filter((d) => d.code === 'anchoring-sat-not-read').map((d) => [d.rule, d.item.id]);
    };
    expect(await rules([chain.read(SAT2)])).toEqual([['P7.14', SAT]]);
    expect(await rules([chain.read(SAT, 'ord-a', false)])).toEqual([['P9.17', SAT]]);
    expect(await rules([chain.read(SAT), { ...chain.read(SAT, 'ord-b'), inscriptions: [] }])).toEqual([['P9.10', SAT]]);
  });
});

describe('an inscription under another method value (P14.1)', () => {
  /** The world's genesis entry made anew under `originals:1.0`, with the scid and versionId that gives. */
  async function oldGenesis() {
    const w = await World.create();
    const text = JSON.stringify(w.entries[0]).replaceAll(w.did.slice('did:og:'.length), '{SCID}').replace('"og:1.0-draft.1"', '"originals:1.0"');
    const scid = ogHash(scidInput(JSON.parse(text)));
    const g = JSON.parse(text.replaceAll('{SCID}', scid)) as JsonObject;
    return { w, original: `did:og:${scid}`, genesis: { ...g, versionId: `1-${scid}` } as unknown as OgEntry };
  }
  const inscribe = (chain: Chain, sat: string, entries: OgEntry[]) => chain.inscribe(sat, [encodeEnvelope({ metadata: encodeMetadata({ entries }), body: null })]);

  test('T14-085: the Original\'s own genesis entry inscribed under originals:1.0 is unsupported, with nothing else reported', async () => {
    const { original, genesis } = await oldGenesis();
    const chain = new Chain();
    inscribe(chain, SAT, [genesis]);
    const r = await verifyOriginal(chain.evidence(original));
    expect(r).toMatchObject({ axes: { outcome: 'unsupported' }, entries: [], signers: [], diagnostics: [] });
    expect(Object.keys(r.axes)).toEqual(['outcome']);
    expect(await verifyOriginalForBuyer(chain.evidence(original))).toMatchObject({ defaultPassed: false });
  });

  test('a stranger cannot make a good Original unsupported by inscribing its entry under another method value', async () => {
    const { w } = await oldGenesis();
    await w.entry(anchorTo(SAT));
    const forged = JSON.parse(JSON.stringify(w.entries[0]).replace('"og:1.0-draft.1"', '"originals:1.0"')) as OgEntry;
    const chain = new Chain();
    inscribe(chain, SAT2, [forged]);
    const extra = [{ kind: 'log' as const, source: 'copy', bytes: enc(serializeLog(w.entries.slice(0, 1))) }];
    chain.supply(history(w.author));
    expect(axes(await verifyOriginal(chain.evidence(w.did, { extra }))).outcome).not.toBe('unsupported');
    chain.publish(SAT, anchoring(w));
    expect(axes(await verifyOriginal(chain.evidence(w.did)))).toMatchObject({ outcome: 'verified', bitcoin: 'anchored' });
  });
});

describe('a carried file of an anchored Original (P7.15)', () => {
  const file = res('version 1');
  const write = (w: World, entries: OgEntry[], evidence?: Parameters<typeof verifyOriginal>[0]) => writeCarriedOgFile(file, entries, { disclosed: carriedOgDisclosure(entries), evidence });
  const refused = { code: 'CARRIER_NOT_ACCEPTED', details: { rule: 'P7.15' } };

  test('T7-029: written once its last entry is accepted on the sat; refused for one that was never inscribed, or with no evidence', async () => {
    const w = await World.create();
    await w.entry(anchorTo(SAT));
    const chain = new Chain();
    chain.publish(SAT, anchoring(w));
    const good = await write(w, w.entries, chain.evidence(w.did));
    expect((await readCarriedFile(good, { histories: [{ did: w.author.did, log: w.author.log(), source: 'x', obtained: '2026-11-22T00:00:00Z' }] })).checkpoint).toBe(w.head.versionId);
    await expect(write(w, w.entries)).rejects.toMatchObject(refused);
    const onlyHere = [...w.entries, await w.entry(rename('only here'), { push: false })];
    await expect(write(w, onlyHere, chain.evidence(w.did))).rejects.toMatchObject(refused);
    // Unread, the sat shows nothing accepted either.
    await expect(write(w, w.entries, chain.evidence(w.did, { reads: [chain.read(SAT, 'ord-a', false)] }))).rejects.toMatchObject(refused);
  });

  test('T7-029: off Bitcoin, evidence is optional; with it, a last entry it does not accept is refused', async () => {
    const w = await World.create();
    expect(await write(w, w.entries)).toEqual(await write(w, w.entries, w.evidence()));
    await expect(write(w, w.entries, w.evidence({ signers: [] }))).rejects.toMatchObject(refused);
    await expect(write(w, w.entries, (await World.create()).evidence())).rejects.toMatchObject(refused);
  });
});
