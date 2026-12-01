---
"@originals/landing": patch
---

The install line is the untagged `npm install @originals/sdk` again, which
installs the latest npm release. The version note names the SDK version the
page is built from, read from `packages/sdk/package.json`, and warns off
`@next`, which still points at an old 3.0 pre-release.
