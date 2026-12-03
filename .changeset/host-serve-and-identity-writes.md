---
"@originals/host": patch
"@originals/vh": patch
---

Hardening for hosted Originals:

- **`@originals/host`:** the originals store's `serve()` serves only files of the published layout: identity and alias logs and witnesses, and the evidence package unpacked under `originals/`, where a resource is still served only once the asset log lists it. Anything else in the hosted tree is not served; its owner still reads it through `read()` and `evidenceFiles()`.
- **`@originals/vh`:** `SharedHost` judges a submission's signer histories as an overlay on the stored ones and stores them only when the entry is accepted, after its resource bytes and before the log line. A rejected or stale-parent submission leaves the stored histories unchanged.
