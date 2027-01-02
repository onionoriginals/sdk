# @originals/vh

Verifiable History for the [Originals Protocol](../../specs/README.md): the
layers under each Original's `did:vh` asset log, and a dependency of
`@originals/sdk`. It is published with the SDK's releases, and is
browser-safe, with no Node builtins or `Buffer` in any entry.

| Subpath | Contents |
|---|---|
| `@originals/vh/json` | Strict JSON and JSON Lines parsing (duplicate keys, lone surrogates, lossy integers and `-0` rejected), JCS (RFC 8785) |
| `@originals/vh/crypto` | base58btc multibase, sha2-256 multihash, Ed25519 and compressed secp256k1 Multikeys, did:key verification methods, `eddsa-jcs-2022` and `bip340-jcs-2025` proofs |
| `@originals/vh/log` | The generic VH-Log engine: SCID, entry hashes, parameters, update keys and pre-rotation, keys from a controller (VH-Log PR 11), witness thresholds, versionTime precision (PR 8), comparing copies with retained versionIds and `minCopies`, version selection, building entries |
| `@originals/vh/didvh` | did:vh resolution with logs passed directly, and the extension mechanism (did:vh PR 3) |
| `@originals/vh/webvh` | did:webvh 1.0 on VH-Log (didwebvh PR 302): identifier rules, DID-to-HTTPS transformation, portability, implicit services, resolution of logs passed directly |
| `@originals/vh/originals` | The `originals:1.0` extension: asset state rules, author DID histories and binding (P5.2, P5.3, P5.8, P5.11), the derived DID document, entry builders and `verifyOriginal`'s report |
| `@originals/vh/draft4` | Originals draft 4 (`og:1.0-draft.4`): checking a log, a file, a bundle or a website, writing and signing entries with two keys, log blocks in files, and the inscriptions to make. Not in the root entry |

The root entry re-exports all the others, plus `OriginalsError` and its error
categories.

## Draft 4

`@originals/vh/draft4` stands beside `@originals/vh/og`, which follows draft 1.
They are different formats, and there is no conversion: a log of one is
`unsupported` to the other. Each entry has two proofs, `eddsa-jcs-2022` and
`mldsa44-jcs-2024`, so an author's identity needs one key of each kind.

```ts
import { checkOriginal, keyFromSeed, writeEntry } from "@originals/vh/draft4";

const keys = [
  keyFromSeed(`${did}#ed`, "eddsa-jcs-2022", edSeed),
  keyFromSeed(`${did}#pq`, "mldsa44-jcs-2024", pqSeed),
];
const identity = { log: identityLog }; // the did.jsonl of the author's did:webvh
const { log } = await writeEntry(
  { log: null, author: { did, identity }, change: { name: "Harbor", file, mediaType: "image/png" }, bitcoin: null, wallet: null },
  keys,
);

const report = await checkOriginal({ log, files: [file], identities: [{ ...identity, from: "the author" }], bitcoin: null });
report.result; // "verified", "incomplete", "invalid" or "unsupported"
```

`prepareEntry` and `signEntry` do the same in two steps, so that a person can
see `draft.shown` and `draft.tells` before signing. A key can also be any
`{ id, suite, sign }`, so the seed can stay elsewhere. `checkOriginal` fetches
nothing: Bitcoin evidence is what the app passes in, and `visitOriginal` is
the one function that goes to the network.

`interop/draft4.mjs` runs the module under the specification's conformance
suite.

## Status against plan 011

PRs 2 and 3 are in. Later PRs add these, in order:
- the SDK's local workflow and the evidence package (PR 4);
- author DID rotation, freshness and forks (PR 6);
- witnesses, the did:webvh alias, and retrieval from `src` and from watchers (PR 7);
- authoritative sources and alternative encodings (PR 9).

The engine compares copies it is given (`resolveCopies`). Until retrieval
lands, the did:vh resolver returns `featureNotSupported` for `src`,
`checkWatchers`, `extraWatchers` and `minCopies`.

## Evidence

Tests use independently produced fixtures, never vectors this code generated:
- the shared vh interop vectors (`brianorwhatever/vh@f5176785`, profile
  `vh-log-interop-0`), all 170 passing: primitives, 158 resolution cases,
  generation with cross-resolution, the `didwebvh-ts` external logs and 89
  independent Ed25519 boundary cases. They run through `interop/handler.ts`,
  which is also the protocol driver (`bun interop/driver.ts`) for that
  repository's harness;
- the C2SP CCTV (914) and Wycheproof (151) Ed25519 corpora, under the profile's
  acceptance rules: canonical encodings, no small-order points and the
  uncofactored equation. noble's own `verify` is cofactored and accepts
  low-order residues, so the equation is checked in `verifyEd25519`;
- the W3C `eddsa-jcs-2022` test vectors, signed byte for byte;
- `bip340-jcs-2025` proofs from `@did-btcr2/cryptosuite@10.0.1`, covering keys
  with both y parities;
- did:webvh 1.0 logs from `didwebvh-ts@2.8.0`, covering pre-rotation, rotation,
  witness activation, witness removal and deactivation, and the same scenario
  from `didwebvh-ts@3.0.0`, whose updates keep the active witnesses.

The interop profile differs from Originals in places. A strict parse rejects
duplicate keys and lossy integers, and a specialisation rejects unknown
parameters. The interop driver opts out of these through `INTEROP_PARSE` and
`vhLog10`; nothing Originals verifies does.

The generator scripts are in `tests/fixtures/generators/`. They are run outside
the repository, against separately installed packages. The worked entry-hash
example in the VH-Log spec does not reproduce (spec finding S7), so it is not
used as a vector.
