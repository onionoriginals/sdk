---
"@originals/host": patch
"@originals/vh": patch
---

Hardening for hosted Originals:

- **`@originals/host`:** the originals store's `serve()` serves only files of the published layout: identity and alias logs and witnesses, and the evidence package unpacked under `originals/`, where a resource is served only under a digest-shaped name (as uploads already required) and only once the asset log lists it. Anything else in the hosted tree is not served; its owner still reads it through `read()` and `evidenceFiles()`.
- **`@originals/vh`:** `SharedHost` judges a submission against the stored signer histories with the submission's own histories layered on top, for the DIDs its log names as author or editor. It stores only those, and only once the entry is accepted: after its resource bytes and before the log line. Any other identity a submission carries is dropped and never stored. A rejected or stale-parent submission leaves the stored histories unchanged.
