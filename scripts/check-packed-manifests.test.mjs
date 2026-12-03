import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { checkPackedManifest, packWithNpm, publicWorkspacePackages } from './check-packed-manifests.mjs';

const root = resolve(fileURLToPath(new URL('..', import.meta.url)));
const versions = { '@originals/vh': '0.5.0', '@originals/tsp': '0.1.0', '@originals/sdk': '6.2.0' };
const clean = {
  name: '@originals/sdk',
  version: '6.2.0',
  publishConfig: { access: 'public' },
  dependencies: { '@originals/tsp': '^0.1.0', '@originals/vh': '^0.5.0', '@noble/hashes': '^2.0.1' },
};
const files = ['package.json', 'LICENSE', 'dist/index.js'];

test('the public workspace packages are exactly the five published ones (a new public package must be added here on purpose)', () => {
  assert.deepEqual(publicWorkspacePackages(root).map((p) => p.manifest.name),
    ['@originals/auth', '@originals/host', '@originals/sdk', '@originals/tsp', '@originals/vh']);
});

test('a clean manifest passes', () => {
  assert.deepEqual(checkPackedManifest({ manifest: clean, files, versions }), []);
});

test('a workspace:* dependency fails, in any dependency field', () => {
  for (const field of ['dependencies', 'peerDependencies', 'optionalDependencies', 'devDependencies']) {
    const problems = checkPackedManifest({ manifest: { ...clean, [field]: { '@originals/tsp': 'workspace:*' } }, files, versions });
    assert.equal(problems.length, 1, field);
    assert.match(problems[0], /workspace:/);
  }
});

test('link:, file:, portal: and catalog: specs fail too, for any package', () => {
  for (const spec of ['link:../x', 'file:../x', 'portal:../x', 'catalog:']) {
    const problems = checkPackedManifest({ manifest: { ...clean, dependencies: { 'left-pad': spec } }, files, versions });
    assert.equal(problems.length, 1, spec);
  }
});

test('an internal range the workspace version does not satisfy fails; so does an invalid one', () => {
  const unsatisfied = checkPackedManifest({ manifest: { ...clean, dependencies: { '@originals/tsp': '^0.2.0' } }, files, versions });
  assert.match(unsatisfied.join(), /not satisfied by the workspace version 0\.1\.0/);
  const invalid = checkPackedManifest({ manifest: { ...clean, dependencies: { '@originals/vh': 'not-a-range' } }, files, versions });
  assert.match(invalid.join(), /not a valid semver range/);
});

test('a tarball without LICENSE, or a manifest without publishConfig.access public, fails', () => {
  assert.match(checkPackedManifest({ manifest: clean, files: ['package.json', 'dist/index.js'], versions }).join(), /no LICENSE/);
  const { publishConfig: _p, ...noConfig } = clean;
  assert.match(checkPackedManifest({ manifest: noConfig, files, versions }).join(), /publishConfig\.access/);
});

test('npm pack of a fixture package with a workspace:* dependency is caught from the real tarball', () => {
  const dir = mkdtempSync(join(tmpdir(), 'packed-fixture-'));
  const out = mkdtempSync(join(tmpdir(), 'packed-out-'));
  try {
    writeFileSync(join(dir, 'package.json'), JSON.stringify({ name: '@originals/fixture', version: '1.0.0', publishConfig: { access: 'public' }, dependencies: { '@originals/vh': 'workspace:*' } }));
    writeFileSync(join(dir, 'LICENSE'), 'MIT');
    writeFileSync(join(dir, 'index.js'), 'export {};\n');
    const packed = packWithNpm(dir, out);
    assert.equal(packed.manifest.dependencies['@originals/vh'], 'workspace:*', 'npm publishes workspace: unchanged');
    assert.ok(packed.files.includes('LICENSE'));
    assert.match(checkPackedManifest({ ...packed, versions }).join(), /workspace:/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
    rmSync(out, { recursive: true, force: true });
  }
});
