// did:og: histories as long as the format allows (P14.13), with every label intact.
import { describe, expect, test } from 'bun:test';
import type { OgEntry } from '../src/og/index.js';
import { axes, labelOf, webvhSigner, World } from './helpers/og-world.js';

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
