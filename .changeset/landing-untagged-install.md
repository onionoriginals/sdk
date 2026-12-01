---
"@originals/landing": patch
---

The install line is the untagged `npm install @originals/sdk` again: npm
`latest` is the current release, no longer the old 2.1.0. The version note names
the SDK version the page runs, read from `packages/sdk/package.json`, and warns
off `@next`, which still points at an old 3.0 pre-release.
