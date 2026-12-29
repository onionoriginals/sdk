---
"@originals/vh": minor
---

did:og: reports label every entry they considered, and three checks follow the spec more closely.

- Verification no longer recurses over the log, and works out endorsement in one pass, so an asset log of up to 10,000 entries (P14.13) verifies in seconds.
- Entries waiting on an unverifiable inscription are labelled `waiting` (P9.36), and the entries of a second valid anchor `conflicting` (P9.16). A publication that extends neither the head nor an undecided entry is no longer listed as waiting. An entry inscribed more than once has one label (P7.19), and a copy that fails does not decide it while another copy is accepted, unverifiable or waiting.
- Verification limits how many pending entries it compares later ones with. Past the limit, a later entry of the same Original is listed as waiting without looking up what it extends.
- `anchoring-sat-not-read` names `P9.17` for a sat read but not in full and `P9.10` when indexes disagree on it, rather than `P7.14` (P14.25).
- An inscription of an Original's genesis entry under another `method` value reports `unsupported`, as a log does (P14.1).
- `writeCarriedOgFile` takes `evidence`, and refuses with `CARRIER_NOT_ACCEPTED` when the last entry is not accepted on it (P7.15).

**Apps that write carried files need a change.** `evidence` is required for any Original whose entries name a sat (a `did:btco` alias); without it the call throws `CARRIER_NOT_ACCEPTED`. Pass the evidence set you would pass to `verifyOriginal`: the signer histories and the read of that sat. For an Original that names no sat it stays optional.

```ts
await writeCarriedOgFile(version, entries, { disclosed, evidence });
```
