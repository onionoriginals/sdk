---
"@originals/vh": minor
---

did:og: reports label every entry they considered, and three checks follow the spec more closely.

- Verification no longer recurses over the log, and works out endorsement in one pass, so an asset log of up to 10,000 entries (P14.13) verifies in seconds.
- Entries waiting on an unverifiable inscription are labelled `waiting` (P9.36), and the entries of a second valid anchor `conflicting` (P9.16). A publication that extends neither the head nor an undecided entry is no longer listed as waiting. An entry inscribed more than once has one label (P7.19).
- `anchoring-sat-not-read` names `P9.17` for a sat read but not in full and `P9.10` when indexes disagree on it, rather than `P7.14` (P14.25).
- An inscription of an Original's genesis entry under another `method` value reports `unsupported`, as a log does (P14.1).
- `writeCarriedOgFile` takes an optional `evidence`, and refuses with `CARRIER_NOT_ACCEPTED` when the last entry is not accepted on it (P7.15). **It is now required for an anchored Original**: pass what you would pass to `verifyOriginal`.
