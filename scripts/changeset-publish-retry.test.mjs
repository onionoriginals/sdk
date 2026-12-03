/**
 * Partial-publish retry, end to end through the real Changesets CLI with a fake `npm` first on PATH.
 * Nothing reaches a registry: the shim answers `npm info` from a state file and records every
 * `npm publish` without publishing. Three stub packages, a <- b <- c, publish in dependency order.
 *   Run 1: b's publish fails. a is published; c, in a later chunk, is never attempted.
 *   Run 2 (retry): only b and c receive `npm publish`; exit 0; nothing is published twice.
 * `--no-git-tag`, so no tags are created.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { delimiter, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const repo = resolve(fileURLToPath(new URL('..', import.meta.url)));
const changeset = join(repo, 'node_modules', '@changesets', 'cli', 'bin.js');

/** A fake npm: `info` from state.json, `publish` logged to publishes.log and recorded in state. */
const SHIM = String.raw`#!/usr/bin/env node
const fs = require('node:fs');
const path = require('node:path');
const dir = process.env.FAKE_NPM_DIR;
const statePath = path.join(dir, 'state.json');
const state = JSON.parse(fs.readFileSync(statePath, 'utf8'));
const args = process.argv.slice(2);
const notFound = () => { process.stdout.write(JSON.stringify({ error: { code: 'E404', summary: 'Not found' } })); process.exit(1); };
if (args[0] === 'info') {
  const spec = args[1];
  const at = spec.lastIndexOf('@');
  const [name, version] = at > 0 ? [spec.slice(0, at), spec.slice(at + 1)] : [spec, undefined];
  const versions = state.published[name] ?? [];
  if (versions.length === 0 || (version && !versions.includes(version))) notFound();
  process.stdout.write(JSON.stringify({ name, versions, 'dist-tags': { latest: versions[versions.length - 1] } }));
  process.exit(0);
}
if (args[0] === 'publish') {
  const pkg = JSON.parse(fs.readFileSync(path.join(process.cwd(), 'package.json'), 'utf8'));
  fs.appendFileSync(path.join(dir, 'publishes.log'), pkg.name + '@' + pkg.version + '\n');
  if ((state.fail ?? []).includes(pkg.name)) {
    process.stdout.write(JSON.stringify({ error: { code: 'E500', summary: 'Internal Server Error (simulated)' } }));
    process.exit(1);
  }
  (state.published[pkg.name] ??= []).push(pkg.version);
  fs.writeFileSync(statePath, JSON.stringify(state));
  process.exit(0);
}
process.stderr.write('fake npm: unexpected command ' + args.join(' ') + '\n');
process.exit(2);
`;

function workspace() {
  const root = mkdtempSync(join(tmpdir(), 'changeset-retry-'));
  const bin = join(root, '.bin');
  mkdirSync(bin);
  writeFileSync(join(bin, 'npm'), SHIM);
  chmodSync(join(bin, 'npm'), 0o755);
  writeFileSync(join(root, 'package.json'), JSON.stringify({ name: 'retry-root', private: true, workspaces: ['packages/*'] }));
  writeFileSync(join(root, 'package-lock.json'), JSON.stringify({ name: 'retry-root', lockfileVersion: 3, packages: {} }));
  mkdirSync(join(root, '.changeset'));
  writeFileSync(join(root, '.changeset', 'config.json'), JSON.stringify({
    changelog: false, commit: false, fixed: [], linked: [], access: 'public', baseBranch: 'main',
    updateInternalDependencies: 'patch', privatePackages: { version: false, tag: false }, ignore: [],
  }));
  const pkg = (name, deps) => {
    const dir = join(root, 'packages', name);
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, 'package.json'), JSON.stringify({ name: `@retry/${name}`, version: '1.0.0', publishConfig: { access: 'public' }, dependencies: deps }));
  };
  pkg('a', {});
  pkg('b', { '@retry/a': '^1.0.0' });
  pkg('c', { '@retry/b': '^1.0.0' });
  return { root, bin };
}

function run(root, bin) {
  const r = spawnSync(process.execPath, [changeset, 'publish', '--no-git-tag'], {
    cwd: root,
    encoding: 'utf8',
    env: { ...process.env, PATH: `${bin}${delimiter}${process.env.PATH}`, FAKE_NPM_DIR: root, CI: '1' },
    input: '',
  });
  const log = (() => { try { return readFileSync(join(root, 'publishes.log'), 'utf8').trim().split('\n').filter(Boolean); } catch { return []; } })();
  return { status: r.status, output: `${r.stdout}\n${r.stderr}`, log };
}

test('a failed publish stops later chunks; the retry publishes only what is missing, nothing twice', () => {
  const { root, bin } = workspace();
  try {
    writeFileSync(join(root, 'state.json'), JSON.stringify({ published: {}, fail: ['@retry/b'] }));
    const first = run(root, bin);
    assert.notEqual(first.status, 0, `run 1 must fail:\n${first.output}`);
    assert.deepEqual(first.log, ['@retry/a@1.0.0', '@retry/b@1.0.0'], `c must not be attempted after b failed:\n${first.output}`);
    const afterFirst = JSON.parse(readFileSync(join(root, 'state.json'), 'utf8'));
    assert.deepEqual(afterFirst.published, { '@retry/a': ['1.0.0'] });

    writeFileSync(join(root, 'publishes.log'), '');
    writeFileSync(join(root, 'state.json'), JSON.stringify({ ...afterFirst, fail: [] }));
    const retry = run(root, bin);
    assert.equal(retry.status, 0, `the retry must succeed:\n${retry.output}`);
    assert.deepEqual(retry.log, ['@retry/b@1.0.0', '@retry/c@1.0.0'], `only the missing packages are published:\n${retry.output}`);
    const finalState = JSON.parse(readFileSync(join(root, 'state.json'), 'utf8'));
    for (const [name, versions] of Object.entries(finalState.published)) assert.deepEqual(versions, ['1.0.0'], `${name} published once`);
    assert.deepEqual(Object.keys(finalState.published).sort(), ['@retry/a', '@retry/b', '@retry/c']);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
