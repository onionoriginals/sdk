---
"@originals/sdk": patch
"@originals/host": patch
"@originals/tsp": patch
---

Packed manifests are installable from npm. `@originals/sdk` and `@originals/host` depend on `@originals/tsp` through an ordinary semver range, and `@originals/tsp` depends on `@originals/vh` the same way; before this, they used `workspace:*`, which npm publishes unchanged. `@originals/tsp` now ships its MIT LICENSE and publishes with public access, like the other packages.
