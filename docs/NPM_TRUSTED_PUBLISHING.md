# npm trusted publishing

The release workflow now publishes via npm **OIDC trusted publishing**: the
`publish` job's `id-token: write` permission plus `actions/setup-node`'s
`registry-url` let npm authenticate the run without any token in the workflow.
Changesets CLI v3 and action v2 are configured with Node 24 for publishing
(npm's documented requirement for trusted publishing is npm CLI >= 11.5.1 and
Node >= 22.14.0); the Node 20.10
consumer checks run before that runtime switch. Merging the stable Version
Packages PR is the publication gate. Do not run a real publish to test a
credential.

## Trusted publisher setup (manual, npm-side, required once per package)

Trusted publishing requires a publisher registered on npmjs.com for **each**
published package — this is npm account configuration, not something a
workflow change can do. For every public package (`@originals/vh`,
`@originals/tsp`, `@originals/sdk`, `@originals/auth`, `@originals/host`):

1. Sign into npmjs.com, open the package's Settings, and add a GitHub Actions
   trusted publisher.
2. Organization or user: `onionoriginals`. Repository: `sdk`. Workflow filename:
   `release.yml`. **Leave Environment blank** — `release.yml` deliberately does
   not run the publish job under a GitHub Environment (the Version PR is the
   single approval surface), so setting an Environment on the npm side would
   make the trust tuple disagree and OIDC would fail to authenticate.
3. For a trusted publisher created after 2026-09-03, npm defaults new
   configurations to stage-only; explicitly enable direct `npm publish` as
   well, since this workflow calls `changeset publish` directly.
4. This is an npm account action: it needs an interactive session with 2FA.
5. Once all five are registered and verified, open the gate in `release.yml`
   by setting the non-secret repository variable it checks before publishing:

   ```sh
   gh variable set NPM_TRUSTED_PUBLISHING_READY --repo onionoriginals/sdk --body true
   ```

   There is no read-only API the workflow can use to confirm registration
   itself (npm whoami cannot validate OIDC trust — the exchange only happens
   during an actual publish attempt), so the `publish` job's first step fails
   loudly with a link back to these instructions until this variable reads
   `true`. It stays `true` afterward; there is no per-release reset.

Until every package has a trusted publisher configured **and**
`NPM_TRUSTED_PUBLISHING_READY` is set, `release.yml`'s `publish` job refuses to
run at all. **Configure and confirm all five before merging a Version
Packages PR** — once the gate is open, `changeset publish` publishes all
pending packages in one run, and if any package's registration was missed or
misconfigured despite the gate, it can publish the others before failing on
that one, leaving the release partially out.

**Recovery if that happens:** finish registering the remaining package(s),
then re-run the `publish` job (or push a no-op commit and let `check-publish`
re-enter it — it re-evaluates per-package, not per-run). `changeset publish`
is idempotent: it skips any package/version already on the registry and
publishes only what is still missing, so a retry after completing
registration cannot double-publish or corrupt the partially-released
version set. Nothing needs to be rolled back.

`check-publish` (`scripts/check-publish.mjs`) decides per package, for every
public workspace package: one already on npm is skipped, one npm reports as
not found is pending, and any other registry answer fails the job rather than
counting as unpublished. When some packages are out and others pending it logs
`partial release: resuming` with both lists. `changeset publish` publishes in
dependency order and stops after a failed chunk, so a retry publishes only the
missing packages and their dependents, never one twice
(`scripts/changeset-publish-retry.test.mjs` exercises this against a stub
registry).

`@originals/tsp` has never been published and `@originals/host` has not been
published through trusted publishing: both need their npm-side setup (creating
the package's first version and registering its trusted publisher) before the
gate is opened for a release that includes them.

## Packed manifests

Changesets publishes with npm, and npm does not rewrite `workspace:` specs, so
internal dependencies use ordinary semver ranges (for example
`"@originals/tsp": "^0.1.0"`), which Bun still links to the local workspace and
`changeset version` keeps in step. `scripts/check-packed-manifests.mjs` packs
every public package with `npm pack` and fails if a tarball's manifest has a
`workspace:`, `link:`, `file:`, `portal:` or `catalog:` spec, an internal range
its workspace version does not satisfy, no LICENSE, or no
`publishConfig.access: public`. CI runs it after the build, and the `publish`
job runs it before `changeset publish`.

## No stored npm token

Releases authenticate only through OIDC. `release.yml` has no `NPM_TOKEN` or
`NODE_AUTH_TOKEN` path, and `scripts/release-workflow.test.mjs` asserts that the
publish step never gains one. There is no token to rotate or expire.

OIDC was proven on a real release when Version Packages (#1010) published
`@originals/sdk@6.0.0` with SLSA provenance on 2026-11-03, after the old
granular token had expired on 2026-10-25. The token, its weekly expiry guard
(`npm-token-expiry.yml`) and its read-only credential check
(`npm-release-check.yml`) were then retired. The receipt from that era stays in
[`release/evidence/final-npm-credential.json`](release/evidence/final-npm-credential.json)
as history.

A token-based publish would not be a reliable fallback anyway. Under npm's
[2FA-bypass deprecation](https://github.blog/changelog/2026-07-08-npm-install-time-security-and-gat-bypass2fa-deprecation/),
2FA-bypass granular tokens lose direct publishing around January 2027. If OIDC
is ever unavailable, publish manually from a trusted machine with an
interactive 2FA session.
