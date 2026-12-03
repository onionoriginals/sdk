import { test } from 'node:test';
import assert from 'node:assert/strict';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { checkPublish, workspacePackages } from './check-publish.mjs';

const root = resolve(fileURLToPath(new URL('..', import.meta.url)));
const FIVE = [
  { name: '@originals/vh', version: '0.6.0' },
  { name: '@originals/tsp', version: '0.2.0' },
  { name: '@originals/sdk', version: '7.0.0' },
  { name: '@originals/auth', version: '4.0.5' },
  { name: '@originals/host', version: '0.5.0' },
];
const ids = (names) => FIVE.filter((p) => names.includes(p.name.slice('@originals/'.length))).map((p) => `${p.name}@${p.version}`);

/** A stubbed registry: the listed short names are published; the rest answer E404. Records every call. */
function registry(published, overrides = {}) {
  const calls = [];
  const view = (name, version) => {
    calls.push(`${name}@${version}`);
    const short = name.slice('@originals/'.length);
    if (overrides[short]) return overrides[short];
    return published.includes(short)
      ? { code: 0, stdout: `${version}\n`, stderr: '' }
      : { code: 1, stdout: '', stderr: `npm error code E404\nnpm error 404 No match found for version ${version}` };
  };
  return { view, calls };
}

test('the release check covers all five public packages, derived from the workspace', () => {
  assert.deepEqual(workspacePackages(root).map((p) => p.name).sort(),
    ['@originals/auth', '@originals/host', '@originals/sdk', '@originals/tsp', '@originals/vh']);
});

test('(i) none published: publish, all five pending', () => {
  const r = checkPublish(FIVE, registry([]).view);
  assert.deepEqual(r, { should: true, published: [], pending: ids(['vh', 'tsp', 'sdk', 'auth', 'host']), partial: false });
});

test('(ii) all five published: nothing to publish', () => {
  const r = checkPublish(FIVE, registry(['vh', 'tsp', 'sdk', 'auth', 'host']).view);
  assert.equal(r.should, false);
  assert.deepEqual(r.pending, []);
});

test('(iii) vh and tsp published, sdk, auth and host pending: a partial release resumes with exactly those three', () => {
  const r = checkPublish(FIVE, registry(['vh', 'tsp']).view);
  assert.equal(r.should, true);
  assert.equal(r.partial, true);
  assert.deepEqual(r.published, ids(['vh', 'tsp']));
  assert.deepEqual(r.pending, ids(['sdk', 'auth', 'host']));
});

test('(iv) only host and tsp pending: publish (the old vh/sdk/auth-only check said there was nothing to do)', () => {
  const r = checkPublish(FIVE, registry(['vh', 'sdk', 'auth']).view);
  assert.equal(r.should, true);
  assert.deepEqual(r.pending, ids(['tsp', 'host']));
  // The old check looked at these three packages only, and would have found nothing pending.
  const old = checkPublish(FIVE.filter((p) => ['@originals/vh', '@originals/sdk', '@originals/auth'].includes(p.name)), registry(['vh', 'sdk', 'auth']).view);
  assert.equal(old.should, false);
});

test('(v) a brand-new package (registry 404 for the whole package) is pending', () => {
  const r = checkPublish(FIVE, registry(['vh', 'sdk', 'auth', 'host'], {
    tsp: { code: 1, stdout: '', stderr: "npm error code E404\nnpm error 404 Not Found - GET https://registry.npmjs.org/@originals%2ftsp - Not found\nnpm error 404  '@originals/tsp@0.2.0' is not in this registry." },
  }).view);
  assert.deepEqual(r.pending, ids(['tsp']));
});

test('(vi) a network error, a 5xx or a timeout is an error, never pending', () => {
  for (const failure of [
    { code: 1, stdout: '', stderr: 'npm error code E500\nnpm error 500 Internal Server Error' },
    { code: 1, stdout: '', stderr: 'npm error code ETIMEDOUT\nnpm error network request failed' },
    { code: 1, stdout: '', stderr: 'npm error code ECONNRESET' },
    { code: 0, stdout: '', stderr: '' },
  ]) {
    assert.throws(() => checkPublish(FIVE, registry(['vh'], { sdk: failure }).view), (e) => e.code === 'NPM_VIEW_FAILED', JSON.stringify(failure));
  }
});

test('(vii) a rerun after everything was published decides nothing to publish', () => {
  const first = checkPublish(FIVE, registry(['vh', 'tsp']).view);
  assert.equal(first.should, true);
  const rerun = checkPublish(FIVE, registry(['vh', 'tsp', 'sdk', 'auth', 'host']).view);
  assert.deepEqual(rerun, { should: false, published: ids(['vh', 'tsp', 'sdk', 'auth', 'host']), pending: [], partial: false });
});
