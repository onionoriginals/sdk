#!/usr/bin/env node
/**
 * Checks the tarballs npm would publish for every public workspace package.
 *
 * Changesets publishes with npm (`npm pack` / `npm publish`), and npm does not
 * rewrite `workspace:` specs, so a manifest that installs inside this monorepo
 * can still be uninstallable from the registry. For each public package this
 * packs it with npm (no scripts) and reads package/package.json out of the
 * tarball. It fails when:
 *   - any dependency field holds a workspace:, link:, file:, portal: or
 *     catalog: spec;
 *   - an internal @originals/* dependency range is not a valid semver range,
 *     or is not satisfied by that workspace package's current version (such a
 *     range would be uninstallable, and Changesets would also order the publish
 *     wrongly);
 *   - the tarball has no LICENSE, or the manifest lacks publishConfig.access
 *     "public".
 *
 * Run AFTER `bun run build` (packages publish dist/). Prints one line per
 * tarball: name, version, tarball file name, ok.
 */
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { publicWorkspacePackages } from './workspace-packages.mjs';

export { publicWorkspacePackages };

const require = createRequire(import.meta.url);
const semver = require('semver');

export const DEPENDENCY_FIELDS = ['dependencies', 'peerDependencies', 'optionalDependencies', 'devDependencies'];
export const FORBIDDEN_PROTOCOLS = ['workspace:', 'link:', 'file:', 'portal:', 'catalog:'];
const INTERNAL_SCOPE = '@originals/';

/**
 * The problems with one packed manifest. `files` is the tarball's file list (paths relative to the
 * package root, as `npm pack --json` reports them); `versions` maps each workspace package name to
 * its current version.
 */
export function checkPackedManifest({ manifest, files, versions }) {
  const problems = [];
  for (const field of DEPENDENCY_FIELDS) {
    for (const [name, spec] of Object.entries(manifest[field] ?? {})) {
      if (typeof spec !== 'string') {
        problems.push(`${field}.${name}: spec is not a string`);
        continue;
      }
      const protocol = FORBIDDEN_PROTOCOLS.find((p) => spec.startsWith(p));
      if (protocol) {
        problems.push(`${field}.${name}: "${spec}" uses ${protocol}, which npm publishes unchanged`);
        continue;
      }
      if (name.startsWith(INTERNAL_SCOPE) && versions[name] !== undefined) {
        if (semver.validRange(spec) === null) problems.push(`${field}.${name}: "${spec}" is not a valid semver range`);
        else if (!semver.satisfies(versions[name], spec)) problems.push(`${field}.${name}: "${spec}" is not satisfied by the workspace version ${versions[name]}`);
      }
    }
  }
  if (!files.some((path) => /^licen[cs]e(\.[a-z]+)?$/i.test(path))) problems.push('the tarball has no LICENSE file');
  if (manifest.publishConfig?.access !== 'public') problems.push('publishConfig.access is not "public"');
  return problems;
}

/** Pack `dir` with npm, without scripts, and return the tarball's manifest and file list. */
export function packWithNpm(dir, destination) {
  const out = execFileSync('npm', ['pack', '--json', '--ignore-scripts', '--pack-destination', destination], { cwd: dir, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
  const [result] = JSON.parse(out);
  const tarball = join(destination, result.filename);
  const manifest = JSON.parse(execFileSync('tar', ['-xzOf', tarball, 'package/package.json'], { encoding: 'utf8' }));
  return { filename: result.filename, files: result.files.map((f) => f.path), manifest };
}

/** Pack and check every public workspace package; returns one result per package. */
export function checkWorkspace(root) {
  const packages = publicWorkspacePackages(root);
  const versions = Object.fromEntries(packages.map(({ manifest }) => [manifest.name, manifest.version]));
  const destination = mkdtempSync(join(tmpdir(), 'packed-manifests-'));
  try {
    return packages.map(({ dir }) => {
      const packed = packWithNpm(dir, destination);
      return { name: packed.manifest.name, version: packed.manifest.version, filename: packed.filename, problems: checkPackedManifest({ ...packed, versions }) };
    });
  } finally {
    rmSync(destination, { recursive: true, force: true });
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
  let failed = false;
  for (const r of checkWorkspace(root)) {
    if (r.problems.length === 0) {
      console.log(`${r.name} ${r.version} ${r.filename} ok`);
    } else {
      failed = true;
      console.log(`${r.name} ${r.version} ${r.filename} FAIL`);
      for (const p of r.problems) console.log(`  - ${p}`);
    }
  }
  process.exit(failed ? 1 : 0);
}
