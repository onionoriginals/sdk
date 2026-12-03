#!/usr/bin/env node
/**
 * Decides whether the release workflow's publish job runs: true when any public workspace package's
 * local version is not yet on npm. Each package is decided on its own with
 * `npm view <name>@<version> version`:
 *   - the output is the version: already published, skipped;
 *   - a non-zero exit whose error is E404, "not found" or "is not in this registry": pending;
 *   - anything else (network, rate limit, 5xx, an empty answer): an error. It is never treated as
 *     unpublished, so a registry outage cannot trigger a publish.
 * When some packages are published and others pending, a partial release is being resumed; the
 * publish step (`changeset publish`) skips what the registry already has.
 *
 * CLI: prints each package's status and writes `should=true|false` to $GITHUB_OUTPUT when set.
 */
import { spawnSync } from 'node:child_process';
import { appendFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { publicWorkspacePackages } from './workspace-packages.mjs';

const NOT_FOUND = /E404|code E404|not found|is not in this registry/i;

/** A read-only `npm view <name>@<version> version`, as { code, stdout, stderr }. */
export function npmView(name, version) {
  const r = spawnSync('npm', ['view', `${name}@${version}`, 'version'], { encoding: 'utf8' });
  return { code: r.status ?? 1, stdout: r.stdout ?? '', stderr: (r.stderr ?? '') + (r.error ? String(r.error) : '') };
}

/** 'published' | 'pending' for one package; throws on any other answer. */
export function classify(pkg, { code, stdout, stderr }) {
  if (stdout.trim() === pkg.version) return 'published';
  if (code !== 0 && NOT_FOUND.test(stderr)) return 'pending';
  const error = new Error(`npm view failed for ${pkg.name}@${pkg.version} (exit ${code}); treating it as an error, not a release:\n${stderr.trim()}`);
  error.code = 'NPM_VIEW_FAILED';
  throw error;
}

/** Decide for every package with an injected `view`; never touches the registry itself. */
export function checkPublish(packages, view = npmView) {
  const published = [];
  const pending = [];
  for (const pkg of packages) {
    (classify(pkg, view(pkg.name, pkg.version)) === 'published' ? published : pending).push(`${pkg.name}@${pkg.version}`);
  }
  const partial = published.length > 0 && pending.length > 0;
  return { should: pending.length > 0, published, pending, partial };
}

/** The public workspace packages as { name, version }. */
export function workspacePackages(root) {
  return publicWorkspacePackages(root).map(({ manifest }) => ({ name: manifest.name, version: manifest.version }));
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
  let result;
  try {
    result = checkPublish(workspacePackages(root));
  } catch (error) {
    console.log(error.message);
    process.exit(1);
  }
  for (const p of result.published) console.log(`${p} already on registry: skip`);
  for (const p of result.pending) console.log(`${p} NOT on registry: publish needed`);
  if (result.partial) console.log(`partial release: resuming. published: ${result.published.join(', ')}; pending: ${result.pending.join(', ')}`);
  console.log(`should=${result.should}`);
  if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, `should=${result.should}\n`);
}
