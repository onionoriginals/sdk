# @originals/landing

## 0.5.3

### Patch Changes

- a1cd675: Update `fake-indexeddb` to 6.2.8 in the landing tests.
- ec2bc76: Update `vite` to 8.3.8 for the landing build.
- 6d751d8: Update `playwright-core` to 1.65.1 for the landing browser scripts.
- 603b83c: Update `@turnkey/sdk-browser` to 8.8.0 for the landing session-key client.
- ffb35a0: The install line is the untagged `npm install @originals/sdk` again, which
  installs the latest npm release. The version note names the SDK version the
  page is built from, read from `packages/sdk/package.json`, and warns off
  `@next`, which still points at an old 3.0 pre-release.
- 6524009: A first Original now needs nothing from `@originals/vh`: `createLocalAuthor` and `restoreLocalAuthor` make and restore an author DID on this device, `isVerified` gives the `originals verify` verdict, and `OriginalsError` and the report and author types are exported from `@originals/sdk`. The README has a tested quick start (create, edit, export, verify) and ORIGINALS.md has diagrams of the whole workflow. The landing app now uses the SDK's `createLocalAuthor`.
- Updated dependencies [29b3f60]
- Updated dependencies [82d9136]
- Updated dependencies [fba1511]
- Updated dependencies [d93e225]
- Updated dependencies [b63e9a7]
- Updated dependencies [6524009]
- Updated dependencies [b56a9ef]
- Updated dependencies [aed8657]
- Updated dependencies [41b3904]
- Updated dependencies [36dbe70]
  - @originals/sdk@7.0.0
  - @originals/vh@0.6.0
  - @originals/host@0.4.2
  - @originals/auth@4.0.5

## 0.5.2

### Patch Changes

- Updated dependencies [fd15702]
- Updated dependencies [874555b]
- Updated dependencies [874555b]
- Updated dependencies [0d1a2b3]
- Updated dependencies [939a0d9]
- Updated dependencies [2e8c053]
- Updated dependencies [37e7ee5]
- Updated dependencies [431defb]
- Updated dependencies [4248e63]
- Updated dependencies [1fdd945]
- Updated dependencies [3edd470]
- Updated dependencies [11b25a8]
- Updated dependencies [b5a95d0]
- Updated dependencies [8295681]
- Updated dependencies [2a41ca4]
- Updated dependencies [f5de8cd]
- Updated dependencies [b021bd3]
- Updated dependencies [b6f626e]
- Updated dependencies [037d167]
- Updated dependencies [4619848]
- Updated dependencies [1aad0f3]
- Updated dependencies [900ed2a]
- Updated dependencies [1eb52a9]
- Updated dependencies [ebc6308]
- Updated dependencies [296a969]
- Updated dependencies [e5a3e3d]
- Updated dependencies [0f4790b]
- Updated dependencies [a0153f0]
  - @originals/vh@0.5.0
  - @originals/sdk@6.2.0
  - @originals/host@0.4.0

## 0.5.1

### Patch Changes

- 1e7dbf1: Update dependencies from the open Dependabot PRs (#1013–#1019, #1021, #1031):
  `@noble/ed25519` 3.2.0, `@noble/secp256k1` 3.2.0, `@scure/btc-signer` 2.4.1,
  `bitcoinjs-lib` 7.0.5, `cborg` 6.2.1, `micro-ordinals` 0.4.0, `uuid` 14.0.3,
  `@turnkey/sdk-server` 8.8.0, and `react`/`react-dom` 19.3.1 with their types.

  TypeScript stays on 6.0.3 because typescript-eslint 8.72.1 supports only
  `typescript <6.1.0`. The lockfile holds `@turnkey/sdk-server` at 8.8.0: 8.9.0
  sends a `CREATE_SUB_ORGANIZATION_V8` activity but reads
  `createSubOrganizationResultV9`, so it finds no sub-organization ID in a V8
  result (`turnkey-client` test "reads the new sub-org ID from the installed SDK
  V8 response").

- 5814ad8: Upgrade `didwebvh-ts` to 3.0.0. Its dependencies no longer include `glob`, so
  `bun audit --prod` no longer reports GHSA-3g3m-2fjr-6pw4 through it.

  didwebvh-ts 3 takes the complete DID document instead of assembling one from
  options. `createDIDOriginal`, `updateDIDOriginal` and the `WebVHManager`
  create, update, rotate and recover methods keep their options and build that
  document with the 2.8.0 rules, so a new DID's genesis entry is unchanged.

  Inputs now rejected:

  - A did:webvh domain must be a fully qualified DNS name. `localhost[:port]`
    and other single-label hosts are rejected with `INVALID_DOMAIN`.
    didwebvh-ts 3 no longer mints such a DID, and `@originals/vh` never
    verified one.
  - A verification method's `controller` must be a non-empty DID or omitted
    (the DID then controls it). An empty or blank `controller` is rejected with
    `WEBVH_VERIFICATION_METHOD_CONTROLLER_INVALID`; 2.8.0 published it verbatim.

  Behaviour changes in written logs:

  - An update that does not change witnesses omits the `witness` parameter, so
    the active witnesses stay in force. 2.8.0 wrote `witness: {}` on every
    update, which turned witnessing off.
  - Moving a portable DID rewrites the controller of each verification method
    that names the old DID to the new DID. 2.8.0 left the old DID there.
  - `DIDManager.resolveDID` reads didwebvh-ts 3's DID Resolution result and
    treats any `didResolutionMetadata.error` as unresolved, even when a document
    accompanies it.

- Updated dependencies [1e7dbf1]
- Updated dependencies [5814ad8]
  - @originals/sdk@6.1.0
  - @originals/auth@4.0.4

## 0.5.0

### Minor Changes

- bfda41c: Remove retired identity hostnames and context aliases. SDK WebVH profile names
  are now `development`, `staging`, and `production`; update `webvhNetwork` inputs
  to those names. Every profile uses the canonical `originals.build` domain and
  context; DID creation continues to require an explicit domain.

  The landing defaults to `originals.build` and reads identities only from its
  configured `VITE_WEBVH_HOST`. Accounts with an identity on another host must
  explicitly create a new identity. Existing signed work is not migrated or
  re-signed. The landing no longer serves an additional legacy identity host.

- 7aeaf54: Follow originals-spec #53 (`a9ecdbb`; owner decision, 1 November 2026): an
  Original is exactly one resource, which can have many versions (P4.1).

  - Asset state: `asset.resource` is a single descriptor
    `{mediaType, size, digest}` with no id; `resources`, resource ids, adding,
    removing and the 256-resource limit are gone (P4.1, P14.5, P14.6, P14.13).
    `transitions` is `[{from: null, to}]` at genesis, `[{from, to}]` when the
    digest changes and `[]` otherwise (P14.4). Editor grants are exactly
    `{did, name, metadata, resource}`, all but `did` booleans (P5.15). The
    `#files` service endpoint is the descriptor (P14.9), and the evidence
    manifest's missing resource item drops `resource` (P14.10).
  - SDK: `create` takes `resource: { mediaType, bytes }`; `edit` takes
    `resource: { bytes, mediaType?, expectedDigest? }` for the next version, and
    `remove` is gone. `ResourceVersion` has no `resource` and gains `onBitcoin`.
  - Bitcoin (P9.17, P14.12): an inscription's metadata is the CBOR of a JSON
    array of the entries it carries; its body is the exact bytes of the resource
    version its last entry names, under that version's media type, with no
    content encoding; metadata and body together are at most 350,000 bytes.
    `ORIGINALS_INSCRIPTION_TYPE` is removed. An anchored Original read from
    Bitcoin alone gets its inscribed versions from the sat. `prepareEntryInscription`
    returns a `notice` to show the author before inscribing: what becomes
    public and permanent, and a warning for active content (P9.18).
  - The landing creates an Original from one file and edits it by giving the
    file's next version; title, style and file name are asset metadata.

  Originals written under the earlier encoding, including the mainnet
  acceptance Original of 1 November 2026, are not converted and no longer
  verify (D1, D7).

  Non-integer numbers in asset metadata, such as `4.5`, are inscribed as the
  narrowest exact CBOR float, as ord writes them; readers accept any width and
  reject NaN, infinities, negative zero and magnitudes above 2^53 − 1
  (originals-spec #54, P14.12).

### Patch Changes

- Updated dependencies [bfda41c]
- Updated dependencies [7aeaf54]
  - @originals/sdk@6.0.0
  - @originals/vh@0.4.0
  - @originals/host@0.3.0
  - @originals/auth@4.0.3

## 0.4.0

### Minor Changes

- a3f9c6a: A staging build with `VITE_ACCEPTANCE_HOSTED_PUBLICATION=1` and a `VITE_WEBVH_HOST` other than `originals.build` turns hosted publication on for the #976 section B run. It is ignored on the production host and on mainnet builds, and `hostedPublication` stays off everywhere else; the server reports the switch set on a mainnet or production-host instance. Signed out, the publish step is locked in every build, and the signed-out note shows whether or not publication is on. The signed-out copy now says the guest key is saved in this browser with the work, unencrypted, that anyone using the browser can sign as that guest, and that signing in signs with your own key and publishes; it no longer describes a browser-held identity key, a backup file or anonymous publication.
- d2d287e: The browser's one Originals store is `BrowserOriginalsStore` (#992): signed in, the account's database; signed out, the guest's. It is hardened against other tabs: a connection gives way to another tab's schema upgrade, a blocked open waits instead of failing, each call opens the database again so a failed open is retried, and a resource's first bytes stay. The page chooses its engine's store (`pageStore`); without IndexedDB it keeps the work in memory and says it isn't saved across restarts. A plain `DemoEngine` keeps its work in memory, as before. On a staging acceptance build only, the page's engine is `window.__originalsDemo`; production never exposes it (#976 B, G2).
- d48932a: A signed-in author's Originals are listed by main's account library (`/me`). Publishing also records the Original's alias in the account index (`POST /api/originals` takes an optional `alias`, which must be in the caller's own namespace, must be named for that Original, and never changes once recorded). Opening an Original on `/me/<did>` calls `DemoEngine.restore(did)`: it imports the account's evidence (main's data path), and for a published Original syncs the host's accepted log only when it extends that copy, reads it back as a stranger, and records it complete. If the host moves on during a restore, it follows a head that descends; a failed read-back leaves the page unchanged and the copy resumable. Publication is complete on the stranger's read-back alone: recording the Original in the account index is a separate step, retried on open and from the page, and reported as `accountIndex: "listed" | "not-listed"`, so a full index (507) never leaves a verified Original unpublished (#976 B, G3, G5).
- 9e400b2: Publishing resumes after an interruption and is complete only once a stranger can verify it. The engine keeps a publication record (alias built, uploaded, complete) in the account's store, so a publication interrupted before its entry, after it, or during the uploads resumes after a browser restart under the same alias and checkpoint, with no second publish entry. `publish()` resolves only after a cookie-less reader verifies the exact hosted snapshot with every byte; otherwise it throws `PublicationNotVerifiedError`. Until then the Original isn't shown as published (`publication: "incomplete"`, layer `did:vh`) and edits wait. A publish cancelled before its entry publishes nothing: the Original stays editable and shows no web address, and the next publish reuses the alias. A client whose read-back finds the host at a later head that verifiably descends from its own checkpoint syncs to it and completes; a head that diverges stays a conflict (#976 B, G4, G5).
- c3d6e4b: New did:webvh identities and Original aliases use the build's `VITE_WEBVH_HOST` (legacy `magby.originals.build` when unset), so readers can fetch what was published. An identity already minted on the legacy domain is found and kept, never replaced. Hosted-layout reads for an object stored under the request's host are served there instead of redirected, only for this instance's own did:webvh hosts (`VITE_WEBVH_HOST` and the legacy domain); a hosted write or save under any other host is refused. `VITE_WEBVH_HOST` is required on every deployed instance. `GET /api/version` reports the deployed server and SPA revisions, marking a dirty build tree with `-dirty` (#976 B, G1 and G6).

### Patch Changes

- 5bb892c: Fix the production bundle crashing on load (`Class extends value undefined`): `@originals/sdk`, `@originals/vh` and their `@noble`/`@scure` dependencies now share one `sdk-core` chunk, so no chunk import cycle can evaluate noble's HashMD after RIPEMD-160. `landing:check` fails on any static chunk import cycle, and CI boots the built app in headless Chromium.
- de431c0: Your Originals reports what it used to hide (#992 review). A reopened Original with divergent branches shows "Fork unresolved — no current branch", is flagged in the library, and refuses revise, publish and preparing a new anchoring pair (S1, P6.6, P9.16); for an Original with a did:btco alias the fork is judged against a fresh Bitcoin read first, so a branch Bitcoin already settled does not freeze it, and an already-signed pair is always resent byte for byte (P9.6). A Bitcoin submission is marked refused only for errors its signed bytes can never pass, judged by the server's code and category; it is then kept with its reason, not resent, and can be explicitly abandoned, while transient, unknown, auth, rate, server and network failures are still resent. Damaged, unverified, forked and divergent account records are listed as incomplete with a problem instead of being dropped or labelled saved, a stale prefix copy is not divergence, and the evidence route answers 409 `diverged` instead of a silent 404 (section 7). Guest mode says that the guest key is stored in this browser and usable by anyone using it.
- 194f7ab: Chain order decides after an unverifiable inscription (P9.15, P9.13; originals-spec #51, merged at master `19d3e82a0`). While an inscription extending the accepted head is unverifiable, a later publication extending that head, or any waiting publication, directly or through others, is ignored as `waiting-for-earlier-unverifiable` with `waitingOn`; each candidate is judged in full first, so one that would be rejected on its own is rejected, and one unverifiable itself is listed in `unverifiable` as well. Once the earlier one verifies it is accepted, or rejected and the next considered. BREAKING: `anchoring.headChange` is `{ previous, current, verified, resolved, unverified, vanished }` and reports any move of the head caused by an inscription's verifiability or a reorganization; the result stays current and carries the notice `head-changed` (a reorganization that drops the retained head is still `authoritative-source-changed`). `RetainedAnchor` keeps `unverifiable` and `accepted` inscription ids. An inscription whose signer version is unverifiable but which fails any check not depending on it is rejected (`VerifyOptions.unauthorized` lets a profile run those checks); a did:vh or did:webvh versionId that is malformed, numbered below 1, past the 1,000-version limit or after a deactivated version is `AUTHOR_VERSION_IMPOSSIBLE`, with or without the signer's history and in the anchoring inscription too, where a version held under another versionId is `AUTHOR_VERSION_NOT_IN_HISTORY`. A did:btco read gap is missing evidence only for entries that depend on it (P5.13). `report.notices` (`head-changed`, `unverifiable-inscriptions`, `publications-waiting`) accompanies a current result (section 7): the CLI's verdict line (`verdictLine`, `noticeLines`) and the landing's anchoring status and panel name each listed inscription, and the writer's `wait-for-evidence` carries `waitingOn` for its own waiting pair.
- 989665c: Signer DID freshness follows the owner decision of 23 Oct 2026 (P7.8, P5.14; originals-spec #51, merged at master `19d3e82a0`): a log establishes freshness only when the DID's own witnesses approve its latest version, and a did:webvh log fetched from a location only if that version's `id` also names the location (a did:vh log or one from an evidence package is judged by its witnesses alone). A log whose latest version names another location is still used, and the SDK also asks there (P5.14). `Freshness` is now `"established" | "not-established" | "stale"` (`"retrieved"` is gone: retrieval alone establishes nothing). `identityEvidence.obtained` and each editor's `obtained` state `{ location, obtainedAt, source, latestVersionId, witnessed }`, `validAsOf.signers[]` carry `location`, and `AuthorVersion.witnessed` is set from the DID log's witness proofs. `describeFreshness(did, evidence)` states in plain words where and when the history was obtained and, unless freshness is established, that the DID may have a newer version (for example one that removes a key) that the verifier has not seen; the `originals verify` text output and the landing's example show it.
- d7b1f1a: New package `@originals/host`: the protocol-side server of the landing (did:webvh hosted layout and durable per-user Originals routes, shared-host saves, the `/context` document, the inscriptions store, reconciliation, block-driven completion and server-side anchoring), moved out of `apps/landing/server` without behavior changes. It runs on Bun and does not depend on `@originals/auth` or Turnkey: `createOriginalsRoutes` takes an injected `authenticate(req)` that names the session subject, and `buildFetch`/`servedWebvhHosts` take the extra did:webvh hosts an instance serves. The landing now consumes it, wiring its JWT check and legacy did:webvh domain through those seams.
- 0dc1980: Evidence manifests follow P14.10 (the ZIP name limit and writer-only header rules as worded in originals-spec #51, merged at master `19d3e82a0`): each missing item has exactly `{ kind: "resource", resource, version, digest, versionId }` or `{ kind: "identity", did, role }` with `role` (`author` | `editor`) required (`MissingItem` makes `role` non-optional; anything else is `EVIDENCE_MANIFEST`). The landing host lists each signer DID history it does not hold as an identity item instead of judging completeness from resources alone. ZIP archive names are limited to 255 UTF-8 bytes (was UTF-16 code units) for reading and writing.
- 1ff1939: Review of the originals-spec #51 work. While an earlier inscription blocks, each later candidate is judged in full: one that would be rejected on its own is rejected, one unverifiable itself is listed in `unverifiable` as well as waiting. A malformed did:vh or did:webvh versionId, or one numbered below 1, is `AUTHOR_VERSION_IMPOSSIBLE`, and the limit and after-deactivation rules apply in the anchoring inscription too. A did:btco gap counts only for a DID that signed an entry depending on it. A head change from an inscription's verifiability keeps the result current and adds the notice `head-changed`; `headChange.vanished` reports blockers a reorganization removed, and the retained anchor keeps accepted inscription ids (`RetainedAnchor.accepted`). `IdentityObtained.movedTo` and `movedLog` report a log whose latest version names another location (than where it was fetched, or for a copy from a package or host, than the identity DID), and the SDK asks there; a host's snapshot is a copy like a package, so the P7.8 location rule does not apply to it and a witnessed one establishes freshness. The evidence reader rejects a non-UTF-8 local-header name as `ARCHIVE_PATH` and an entry with no Unix mode. The CLI verdict line names its notices (`verdictLine`, `noticeLines`), and the landing's anchoring panel lists each unverifiable and waiting inscription.
- Shared-host submit: a byte-identical retry is acknowledged to a caller allowed at the matching entry's parent, even after its grant was revoked; only new appends are gated by the head, and a caller no line of the hosted log names is refused before its body is read (owner decision of 23 October 2026; P6.7, C12-128).
- Updated dependencies [c7337f3]
- Updated dependencies [194f7ab]
- Updated dependencies [989665c]
- Updated dependencies [d7b1f1a]
- Updated dependencies [65d3a8a]
- Updated dependencies [0dc1980]
- Updated dependencies [ae19f3c]
- Updated dependencies [fdb4ea4]
- Updated dependencies [1ff1939]
- Updated dependencies [230855f]
  - @originals/auth@4.0.2
  - @originals/vh@0.3.0
  - @originals/sdk@5.1.0
  - @originals/host@0.2.0

## 0.3.0

### Minor Changes

- f9f84fd: Hosted publication on the Originals Protocol, behind `hostedPublication` (off). A signed-in author publishes an Original under a did:webvh alias in their own namespace, controlled by their Turnkey identity key; the host accepts only the hosted layout, checks each resource against the Original's uploaded asset log, and serves it with the media type that log declares (the host does not verify the log; readers do). The CEL-era host key shapes are gone.
- 1e8e1a5: Run the landing on the Originals Protocol (plan 011, PR 5). Create and revise sign as the visitor's author DID: their did:webvh through its Turnkey `#key-1` authorship key, or a browser-local did:vh when signed out. A new "Download evidence" button exports the verifiable ZIP. "First Light" is regenerated as a real evidence package and verified in the browser. Web publication, Bitcoin anchoring, `/explore` and `/me` are off until plan 011 PRs 8 and 10 rebuild them, and the copy says so.
- 840d011: Shared-host saves (P6.7, P6.8). The SDK adds `sign` (a verified candidate against the exact parent, not yet history), `submit` (send it to a `SharedHost`; commit locally only once the host accepts or already accepted it), `refused`, `sync` and `reconcile`. A stale-parent refusal keeps the draft and the signed candidate, labelled `refused`, beside the log; the SDK never commits, packages, publishes or submits it again, and `reconcile` has the caller's signer sign the caller's reconciled change against the host's verified new head. Stores add `putRefused`/`getRefused`/`dropRefused`; `retrieveHosted` reads a hosted snapshot unverified for a host's `accepted`.

  The landing host adds `POST /api/originals/submit/<site key>`: byte-identical retries return their checkpoint and the current head, otherwise only an entry extending the accepted head and verifying under the profile is accepted, in one serialized compare-and-replace per Original, with bytes stored before the head is published. A stale parent is a 409 naming the head. The signed entry authorizes the change; the caller must be the namespace owner or an account whose landing did:webvh the head state names as author or granted editor, and any other caller gets a 403 before its body is read (owner decision of 22 October 2026; P5.15). A hosted asset log can no longer be replaced by one that does not extend it. The engine saves published Originals through the host (still behind `hostedPublication`, off).

- 1832877: Unanchored Originals are never current (Originals spec master 051049d8b, originals-spec #46; P7.9, P7.10, P6.5). BREAKING: `verifyOriginal` no longer takes `freshness`, `Freshness` loses `asserted`, and `current` is always false for an Original that is not anchored, with `not-anchored` first in `reasons`. Reports gain `validAsOf` (`{ checkpoint, signers: [{ did, role, versionId, obtainedAt, source }] }`, null when the checkpoint does not verify or the Original is forked) and `historicallyAuthorizedOnly` (each entry whose key the signer's latest DID state no longer lists, by a deactivated editor DID, or after the author DID's deactivation; reason `historically-authorized-only`), which replace the `head-key-not-in-latest-*`, `editor-did-deactivated` and `*-freshness-not-established` reasons. `AuthorDidEvidence` gains `obtainedAt` and `source`, which the SDK stamps for evidence it obtains. The SDK drops its `freshness` option, `OriginalView` gains `validAsOf`, and `originals verify` drops `--freshness` and prints what the result is valid as of. A grant naming the Original's own did:vh or one of its aliases is rejected (P5.15). The landing's shared-host submit route refuses an entry that is historically authorized only (`422 entry_historically_authorized_only`) instead of one that would not be current.
- d018a77: Wire format per section 14 of the Originals spec (originals-spec #48, merged at master 1039c471c; PROVISIONAL). BREAKING: evidence packages and hosted snapshots keep signer DID histories under `signers/<hex sha256 of the DID>/` (`signerPath`, replacing `authorPath`) and carry no `asset/did-witness.json`, since asset logs have no witnesses (P9.8); the old `authors/` directory and an asset witness file are rejected (`EVIDENCE_LAYOUT`), with no legacy reading. `verifyOriginal` drops `witnessFile`, `EvidenceContents` drops `witness` and `StoredOriginal`/`CommitUpdate` drop `witness`. An entry's size is the UTF-8 byte length of its stored line without the line feed, at most 65,536 (P7.7, P14.13), in the log engine, the hosted retrieval plan and SDK commits, which fail with `limit-exceeded`. Hosted retrieval caps one resource at 64 MiB (`FETCH_LIMITS.maxResourceBytes`, `RetrievalLimits.maxResourceBytes`, P8.5), separately from the 16 MiB log-file cap. The landing's hosted layout follows, and the First Light example package is regenerated.

### Patch Changes

- 0b3fc5c: Redesign the landing and interior pages around the eclipse identity: dark night ground, Archivo type, a live eclipse hero and amber reserved for signing and Bitcoin moments.
- 8a823fa: Keep the signed-in landing hero within phone width: a long identity no longer pushes the headline, intro and actions off-screen.
- f17156d: Add the landing's Originals anchoring and reinscription flow behind the disabled bitcoinAnchoring flag, with browser-authorized signing and durable retry. Make the SDK Bitcoin writer entry point browser safe, and patch vulnerable tooling dependencies.
- e397e67: Bump vite to 8.1.6 and resolve launch-editor 2.14.2 to clear GHSA-587h-7wmj-h5pm, GHSA-698v-4r3x-3vcv and GHSA-r825-w8mm-5pxw.
- 75bbca5: Restore saved Originals and local drafts after refresh through an account-scoped library, verified evidence import/export and safe resumption of uncertain Bitcoin submissions. Keep hosted evidence privately discoverable without publication gates, and prevent optional retrieval timeouts from swallowing the whole-operation deadline.
- e900d43: The author can add and remove resources (originals-spec #49, master 1039c471c; P4.1, P4.4, P5.15, P5.16, P14.4, P14.5). `edit` adds a resource for a new id (with its `mediaType`), appended after the existing ones at version 1, and removes resources with `remove: [id]` while one remains; `prepareUpdateOriginal` takes the same `resources` and `remove`, and `usedResourceIds`. An editor entry never adds or removes a resource (`outside-grant`, `EDITOR_AUTHOR_ONLY`). A resourceID is never used again in an Original, even after removal (`invalid-evidence`, `STATE_RESOURCE_REUSED`); a removed resource must leave every grant (`STATE_EDITORS`). Transitions give `from: null` for an added resource and `to: null` for a removed one, the resulting resources first and then the removed ones in their previous order. A removed resource's earlier versions stay in reports, packages and hosted snapshots. The signer display names additions and removals. `STATE_RESOURCE_SET` now means only a reordering, an empty resource set or a removal of an unknown id. BREAKING (types): `Transition.to` is `string | null`; `EntryContext` (the VH-Log engine's specialisation context) carries `history`.
- Updated dependencies [f17156d]
- Updated dependencies [a861a1c]
- Updated dependencies [135154b]
- Updated dependencies [596562c]
- Updated dependencies [74fb2de]
- Updated dependencies [c008e66]
- Updated dependencies [6317ece]
- Updated dependencies [c68fac7]
- Updated dependencies [11bb93f]
- Updated dependencies [08913a8]
- Updated dependencies [75bbca5]
- Updated dependencies [3f9a365]
- Updated dependencies [47752a0]
- Updated dependencies [216d6d0]
- Updated dependencies [a4a7283]
- Updated dependencies [1e8e1a5]
- Updated dependencies [e900d43]
- Updated dependencies [dcee1fc]
- Updated dependencies [cef01ce]
- Updated dependencies [840d011]
- Updated dependencies [1832877]
- Updated dependencies [7001d2a]
- Updated dependencies [f8e0e29]
- Updated dependencies [944bb5a]
- Updated dependencies [d018a77]
- Updated dependencies [902db9a]
- Updated dependencies [5924062]
- Updated dependencies [ac61f88]
- Updated dependencies [bfdd489]
- Updated dependencies [b6f785d]
  - @originals/sdk@5.0.0
  - @originals/vh@0.2.0
  - @originals/auth@4.0.1

## 0.2.1

### Patch Changes

- ec5e355: Fix #825: `applyStatus()`'s confirmed-evidence bookkeeper could pair a fresh `confirmedBlockHeight` with a stale `confirmedBlockHash` left over from a different, older block, when a "confirmed" evidence write supplied a new height but omitted the hash.

  Height and hash describe one block identity and must never drift out of sync with each other. The function already cleared a stale height when a fresh hash proved the identity changed; it now symmetrically clears a stale hash when a fresh height proves the identity changed and this read has no hash opinion. Without this, a later, fully correct read of that same block could be misdetected as a same-height reorg that never happened (a spurious `inscribe_reorg_reconfirmed` money-log event), and the mismatched pair was exposed externally via `GET /api/btc/inscribe`.

- 03c275c: Close a crash window in `OriginalsStore.saveBytes` that let a different signed-in user silently overwrite another user's durable hosted DID resource (#690).

  `saveBytes` wrote resource bytes, then the content-type sidecar, then the `.owner` ownership marker as three independent, non-atomic writes. A process crash between the bytes write and the owner write left bytes on disk with no owner marker; the ownership check then read a missing marker as "unclaimed," so the next `saveBytes` call for that key from **any** other user passed the check and overwrote the first user's bytes.

  - The `.owner` marker is now the sole ownership commit point and is created atomically (write-temp, fsync, exclusive `link`) _before_ any resource bytes are written, never after. A crash between the claim and the bytes write leaves a resumable, still-protected in-progress write — never orphaned bytes a stranger can claim.
  - If a key's resource bytes exist with no owner marker (e.g. data written before this fix, or disk corruption), the store now fails closed with a new `INCONSISTENT_OWNERSHIP` error (mapped to HTTP 409) for every caller, including the original writer, rather than treating the key as unclaimed.
  - Resource bytes, the content-type sidecar, and the per-user JSON index are now all written with the same atomic write-temp/fsync/rename/fsync-dir pattern already used by `inscriptions-store.ts`, instead of a direct `writeFileSync`.

- 92373bb: Return the persisted confirmation state when a concurrent inscription-list request wins the confirmation update, so recovery does not leave a confirmed Original displaying as pending.
- 3c130cd: Fix `POST /api/btc/inscribe` regressing a `confirmed`-but-not-yet-`retired` signed commit+reveal pair's stored status when resubmitted (#755).
- 31dd008: Fix two independent causes of a stale `settled: true`/`confirmed` report for a Bitcoin inscription (#777).

  The `supersededPending` reconciliation pass only ever handled positive evidence on a superseded pair's own commit (reclaim the outpoint once it confirms). A negative read was a silent no-op, so a record that reached `status: 'confirmed'` and was later superseded by a rival kept reporting `confirmed`/`settled: true` indefinitely, even after its own commit stopped confirming on a deeper reorg. The pass now demotes such a record to `reveal_broadcast` on real negative evidence, via a CAS-guarded write that keeps `superseded: true` (this pair already lost the outpoint race, so a negative read must never reclaim or reinstate it) and can't clobber fresher confirmation evidence a concurrent pass wrote while this pass's own lookup was in flight.

  Independently, the inscriptions list mapper computed `settled` as `retired === true || confirmations >= RECOVERY_CONFIRMATIONS` — an `OR` that let a `confirmed` record whose on-disk confirmations already met the threshold (from an earlier pass, or the shared per-poll lookup budget not yet reaching its turn) report `settled: true` while `retired` was still `false` and its recovery hex was still on disk, disagreeing with the resubmission path's `settled: rec.retired === true` for the exact same record. `settled` now tracks `retired` alone.

- 013a6fe: **`createDIDWithTurnkey` and `buildUserWebVHDid` no longer bake an empty-string `controller` into every verification method (#804).** Both called `OriginalsSDK.createDIDOriginal()` with `controller: ''` on each entry in `verificationMethods`, because the DID being minted isn't known until creation completes and the SDK's input type required `controller` up front. `didwebvh-ts` passes that value straight through instead of filling it in itself, so every verification method in the resulting DID document — and everywhere that document is published or resolved — carried a literal empty string instead of the DID.

  - `CreateDIDOriginalOptions`/`UpdateDIDOriginalOptions` (`@originals/sdk`) now accept a `VerificationMethodInput` shape whose `controller` is optional. Omitting it lets `didwebvh-ts` derive the correct value; the returned `DIDDocument`'s `VerificationMethod.controller` is unaffected and remains required.
  - `createDIDWithTurnkey` (`@originals/auth`) and `buildUserWebVHDid` (`@originals/landing`) now omit `controller` entirely instead of passing `''`.

- 6fefad4: **Explore now independently re-verifies an Original's accepted Bitcoin publication from public inputs, with no session required (#527).**

  `/explore/<did>` previously verified only the hosted resource bytes, the did:webvh log, and the CEL controller history — a real gap for any Original that had already migrated on-sat, since the site's own Bitcoin read path (`/api/btc/sat-snapshot/:sat`) was signed-in-only. A genuinely cold-start visitor could not confirm the one claim that matters most: that this Original is actually inscribed on Bitcoin.

  The public catalogue now surfaces the sat (`PublishedOriginal.sat`) once an Original's signed history has migrated to `did:btco`. A new unauthenticated, independently rate-limited route (`GET /api/explore/sat-snapshot/:sat`) exposes read-only sat-snapshot access — never funding, signing or broadcast capability, and never the authenticated money-path proxy — bounded to a configured Bitcoin provider and satoshi-number validation. The Explore detail page uses it to run `sdk.lifecycle.resolveAssetFromSat` against a fresh provider snapshot in the visitor's own browser, then binds the accepted result to the SAME asset id and controller the CEL/WebVH checks already verified, so a resolvable-but-unrelated sat cannot read as proof of this Original. A fourth "btco" check (only present when the Original has actually migrated) joins the existing hash/log/cel checks, and the sat is shown in the public provenance panel.

- 770200a: Fix `POST /api/btc/inscribe/rebroadcast`'s F1 recovery guard (re-push an evicted commit before retrying the reveal) reading a stale status snapshot, so it never fired on its first call for a record that had never previously broadcast (#793).

  The guard checked the call's original record snapshot, taken before the same call's own commit-broadcast branch could move that record from `signed` to `commit_broadcast`. When a record started at `signed` and this one call successfully broadcast the commit but the reveal then failed with a missing-inputs error, the guard's `status === 'signed'` snapshot never matched `commit_broadcast`/`reveal_broadcast`, so the commit was never re-pushed and the reveal was left un-retried — even though the on-disk record was, by then, genuinely past `signed`. A second, identical manual retry worked, because by then the freshly-loaded snapshot already reflected the transition.

  The guard now reads the already concurrency-checked snapshot taken immediately after the reveal broadcast attempt, so it sees this same call's own status transition instead of the value read before it.

- 6674386: Fix two TOCTOU races (#677, #694) where a background/concurrent reconciliation pass could clobber another pass's result for the same inscription record.

  `bitcoin-reconciliation.ts`'s reorg-demotion decision read the top-of-function record snapshot instead of the fresh per-record read taken just before its own provider round trip, so a record confirmed by a concurrent `reconcileUser` call (an overlapping poll, or the background sweep) mid-pass could be left incorrectly reporting `confirmed` on stale reorg evidence instead of being demoted. `inscription-completion-sweep.ts` had the mirror-image bug: it wrote `reveal_broadcast` unconditionally after its own status lookup/broadcast, which could regress a record a concurrent pass had already confirmed or retired.

  - `InscriptionsStore` gains `trySetStatus`: a guarded status transition that only writes if the record's on-disk `status`/`retired`/`superseded` still match what the caller last observed, returning whether the write applied. Both files now use it wherever a status decision follows an `await`, so a concurrent pass's result is never silently overwritten.
  - `bitcoin-reconciliation.ts`'s `liveStuck`/`liveUnconfirmed` passes now read the fresh per-record snapshot throughout (not the stale top-of-pass one) and write through `trySetStatus`.
  - `inscription-completion-sweep.ts` now refuses to advance a record that raced out from under it, logging a new `inscription_sweep_raced` money event instead of clobbering the concurrent result.

- b2961dc: Fix a TOCTOU race (#762) in `POST /api/btc/inscribe`'s rival-confirmation check: it wrote the rival's status with an unguarded `setStatus` after awaiting `provider.getTransactionStatus`, so a concurrent reconciliation pass that legitimately confirmed the same rival (with real confirmation depth/block evidence) while that lookup was in flight could have its `'confirmed'` status silently downgraded back to `'commit_broadcast'`, wiping its confirmations.

  The write now goes through the existing guarded `trySetStatus`, expecting the still-`'signed'` state this branch already observed, matching the pattern used for the same defect class elsewhere in this codebase (#758/#694/#677). On a CAS miss no retry is needed: the fresh provider result still proves the rival won the outpoint, so the request keeps refusing with 409 while leaving the concurrent pass's newer state untouched.

- 26754b8: Fix a TOCTOU race (#758) where the `supersededPending` reconciliation pass could clobber a concurrent pass's result for the same inscription record.

  The pass reads a record, awaits a provider status lookup, reclaims the winning pair's outpoint, then awaits a reveal broadcast before deciding the record's final status — but it wrote that decision with a bare `setStatus` instead of the guarded `trySetStatus` every sibling pass (`liveStuck`, `liveUnconfirmed`) already uses after its own awaits (#677/#709). A concurrent pass (an overlapping poll, or the background sweep) that confirmed or retired the same record while either await was in flight got silently overwritten by this pass's own stale decision.

  The record is now re-checked after the status-lookup await before reclaiming, and the terminal write after the reveal-broadcast await goes through `trySetStatus` against the fresh post-reclaim snapshot (`reclaimOutpoint` clears `superseded`, so that snapshot — not the pre-reclaim one — is what a concurrent pass must still match). The reclaim itself (rival retirement, winner reinstated) still always applies; only the terminal status write is now guarded.

- 3b584a0: **Manual inscription recovery now survives a provider outage and a concurrent retirement without corrupting state (#705).**

  `POST /api/btc/inscribe/rebroadcast` used to fold a transient `getTransactionStatus` failure into the same path as an explicit reorg, so a provider hiccup could demote an already-`confirmed` inscription and trigger a redundant re-broadcast. The automatic reconciliation poll already preserved the last observed state on an outage; the manual endpoint had no equivalent guard.

  The endpoint also acted on a single snapshot of the record read before the status lookup, unchanged across every subsequent broadcast. A concurrent reconciliation/sweep pass that retired the same record mid-flight (its funding outpoint's rival just won and confirmed) could be overwritten by a stale decision, leaving a retired, hex-less row stamped with a live, non-terminal status that later reconciliation permanently ignores.

  The status read is now three explicit outcomes (confirmed / explicitly unconfirmed / unavailable), only explicit evidence can demote a confirmed record, and the record is re-read after the lookup so every mutating decision acts on current store state.

- 75617cb: **Hosted WebVH publication now distinguishes an adapter-asserted read-back from an independently confirmed one** (#601).

  `publishToWeb`/`publishPreparedToWeb` read the newly written DID log back through the same `storageAdapter` that wrote it, so a private or in-memory adapter satisfied the publication contract exactly as well as a genuinely public HTTPS host — nothing distinguished the two, and a fresh `resolveAssetFromWeb` call reused that same adapter rather than an independent fetch.

  - `PublishedWebAsset` gains `hostingEvidence: 'adapter-asserted' | 'independently-verified'`, defaulting to `'adapter-asserted'` — today's actual behavior, now labeled honestly instead of implying public reachability.
  - New SDK options `publicReachability` (a check that fetches the advertised URL through a path other than the configured storage adapter) and `requirePublicReachability` (fail the publish, with the prepared publication preserved for retry, when that independent check cannot confirm the exact log that was just written).
  - New export `fetchPublicReachabilityCheck`, a ready-made `publicReachability` implementation using a real HTTPS GET.

  Both options remain opt-in for SDK callers. The landing app requires independent reachability for anonymous and signed-in publication, including cold recovery before saving an account record or deleting its retry wrapper. The default checker omits credentials and cached responses, refuses redirects, and caps streamed responses at 2 MiB with a ten-second deadline. Missing required checker configuration is rejected before any writes; a failed check after upload preserves the exact prepared publication for retry. Separating the publication-host capability from the general `storageAdapter` contract remains follow-on work.

- c0bb031: **`cachedOrdinalLookup` no longer permanently memoizes a stale "no inscriptions" verdict (#859).**

  The per-outpoint ordinal classification cache treated every answer as permanently valid, on the reasoning that an unspent output's inscription set can't change. That's true of the on-chain fact, but not of the ord indexer's _report_ of it: ord is known to lag behind the UTXO indexer that feeds the same deposit/inscribe polling. If the first classification query for an outpoint landed before ord had processed the block containing its inscription reveal, the wrong "clean" answer was cached forever — even after the indexer caught up — leaving a 546-sat inscribed output eligible to be pulled in as a funding top-up and burned as fees.

  The cache now treats the two verdicts asymmetrically: a positive (inscribed) result is still cached permanently, since that fact cannot un-happen while the output stays unspent, but an empty/"clean" result is only trusted for a bounded TTL (5 minutes by default) before being re-verified against the index. A lookup failure still isn't cached either way.

- e099862: **Money path: `POST /api/btc/inscribe` now verifies where the value actually goes, not just where it's declared to go (#493 M07).**

  The server-side re-check added for #493 validated transaction shape and destination — input set, output count, change/reveal script — but never how much value came in, so a signer with custody of the funding key could shrink or drop the commit's change output, or shrink the reveal's own output, and let the difference become miner fee undetected.

  The route now independently re-derives the true value of every declared funding outpoint from the deposit indexer (never the client-declared `value`), and requires the commit's outputs plus a bounded fee to account for the full independently-verified input total. A commit that omits its change output must be justified by a genuine sub-dust surplus; anything larger is refused. The same fee bound now also applies to the reveal's own output, using its cryptographically-bound input value.

  Funding values come from transaction-ID-verified raw previous transactions at the bound deposit address, so spent outputs remain verifiable during recovery. Amounts are summed as integers. Cached approval requires the exact retained signed pair, including witness bytes; concurrent submissions recheck that pair inside the persistence lock. Legacy records must pass verification before their approval is persisted.

- c08a0a8: **Recovery reliability: cache fee-estimator outages briefly, and stop the deposit sweep from silently aging out an address it keeps checking (#496).**

  `currentFeeRate` now remembers a failed estimate for a short window (10s) instead of clearing its single-flight slot on rejection with no backoff. During a real estimator outage, every one of a creator's polls used to issue a fresh RPC against a dependency that was already down; now a poll inside the window gets the same fail-closed error without re-asking the estimator, and a poll past the window is a genuine retry.

  `recordDepositRead` used to skip its write whenever the reported balance was unchanged, with no ceiling on how stale that could get. That froze the persisted `lastRead.at` at the last actual balance _change_ rather than the last time anyone checked — and the balance-sweep's 24h drop-out rule reads exactly that timestamp. An idle, zero-balance address that the sweep kept re-reading every hour could still silently age out of the sweep, because each of those unchanged re-reads was a no-op. A write now lands at least once an hour even when nothing changed, so an address still being actively checked never freezes into a false "nobody has looked in 24h" reading.

  Three other follow-ups filed alongside these in #496 — durable-store write failures surfacing distinctly from a provider outage, a per-pass reconciliation read floor for later categories, and the automatic list-poll recovering a stranded commit without a manual "Finish inscription" click — are already covered by the current reconciliation implementation; this closes the two that were not.

- a800665: Normalize `/api/btc/fee`'s confirmation-target cache key so the 60s fee cache and single-flight dedupe actually work (#771).

  `currentFeeRate()` cached fee estimates keyed by the raw, client-supplied `blocks` number, but `QuickNodeProvider.estimateFee` normalizes that argument to `Math.max(1, Math.floor(blocks))` before making the actual RPC call. Requests whose `blocks` values floor to the same target (e.g. `1`, `1.1`, `1.9999`, `-5`) are functionally identical upstream requests, but each previously got its own cache entry, its own in-flight slot, and its own real QuickNode RPC call — defeating the documented "one estimate per confirmation target per 60s" contract. The success cache (`feeCache`) also had no eviction at all, unlike the adjacent failure cache, so it grew for the life of the process.

  - `currentFeeRate` now normalizes `blocks` to the exact provider-side target before any cache/in-flight lookup, so equivalent requests share one cache entry, one in-flight request, and one failure-cache entry.
  - The success cache now uses the existing `createExpiringCache` helper (already used for the failure cache) instead of an immortal `Map`, so expired entries are actually swept rather than only shadowed by a timestamp check.
  - `POST /api/btc/fee` now rejects a non-finite `blocks` value (e.g. `1e400`, which is valid JSON syntax that overflows to `Infinity`) with `400 bad_request` before any estimator call, instead of letting it reach the estimator.

- f491108: Fix `isAuthorizedReinscription` failing closed on a legitimate reinscription when the configured `OrdinalsProvider` reports the satpoint's txid in a different (but still valid) hex case than the caller's declared identity (#811).

  `isAuthorizedReinscription` compared `resolveSat`'s pass-through of the raw provider snapshot's `ownership.satpoint` verbatim against a locally-built, only-partially-lowercased expected satpoint. `ownership.satpoint` carries no casing contract of its own, so a provider spelling the reveal txid in different hex case than `input.identity.txid` made an otherwise fully authorized, correctly-placed CEL continuation rejected as "wrong sat." Both sides are now normalized with the existing `normalizeSatpoint` helper, mirroring the sibling sites already fixed by #751.

- 63e9c0d: Fix a redundant fsync'd write on every reconciliation poll of a confirmed-but-unsettled inscription (#742).

  `bitcoin-reconciliation.ts`'s `liveUnconfirmed` write-skip check compared a confirming poll's raw `blockHeight`/`blockHash` against the stored record, instead of the EFFECTIVE block identity a write would actually produce. `QuickNodeProvider.getTransactionStatus` resolves `blockHeight` via a separate best-effort RPC call that can legitimately come back omitted on any given poll even while `blockHash`/`confirmations` are unchanged — that omission read as "changed" and triggered a synchronous `openSync`/`writeSync`/`fsyncSync` write on essentially every 15s poll for the entire recovery window, up to the six-confirmation floor. Stored confirmation evidence itself stayed correct throughout (`applyStatus`'s sticky-field handling already preserves it), so this was a performance defect, not a data-loss one.

  The write-skip check now derives the same effective next height/hash `applyStatus` would produce before comparing, so an omitted-but-unchanged field is a no-op again.

- 34403f4: Fix `POST /api/auth/verify-otp` returning a permanently dead `verificationToken` when the request omitted a client-held `publicKey` (#708).

  `verifyEmailAuth` documents a server-side fallback: when no client `publicKey` is supplied, it generates an ephemeral P-256 keypair itself and returns the resulting `privateKey` in its result — explicitly for server-only callers, since that private key should never transit an HTTP response. The landing route never returned this `privateKey` field, but it also ignored which case it was in and always echoed back `verificationToken`/`publicKey` regardless of who generated the keypair, so the server-fallback path silently handed the caller a token bound to a public key whose matching private key it never received, while still reporting `verified: true`.

  `verifyOtp` now only includes `verificationToken`/`publicKey` in the response when the request itself supplied a client-held `publicKey` (the case where the token is safe to return, since the caller already holds the matching private key). Otherwise it reports cookie-auth only — the session cookie still authenticates the caller either way.

- 0330f30: Fix `isAlreadyKnownTxError` failing to recognize Bitcoin Core >=28.0's rewritten RPC -27 ("already in chain/mempool") rejection message (#889).

  `ALREADY_KNOWN_TX_ERRORS` only matched Core's pre-28.0 wording ("transaction already in block chain"). Core 28.0 rewrote that message to "Transaction outputs already in utxo set" (bitcoin/bitcoin#30212), which is what this repo's own regtest evidence (Core 31.1) and QuickNode actually emit — so a rebroadcast of an already-mined transaction was misread as a real failure, permanently sticking a record at `commit_broadcast` and 502ing the manual Finish-button recovery meant to rescue exactly that case. `isAlreadyKnownTxError` now checks the RPC -27 error code first (stable across Core versions) before falling back to prose matching, and adds the new wording as a fallback for providers that only expose a message. Fixed in both `apps/landing/server/bitcoin.ts` and the mirrored `packages/sdk/src/bitcoin/inscription-recovery.ts`.

- 2e0fa64: Repoint the footer's "Protocol specification" link at the new versioned
  `specs/README.md` manifest instead of the now-historical
  `ORIGINALS_PROTOCOL_SPECIFICATION.md`. No behavior change.
- 1fe4860: Fix `POST /api/btc/inscribe` broadcasting a resubmitted commit/reveal pair while leaving its funding outpoint with zero live records (#874).

  When a rebuilt rival pair superseded an original, never-broadcast pair on the same funding outpoint, and that rival later failed to broadcast and was itself superseded by a resubmission of the original pair's exact bytes, nothing ever cleared the original pair's own stale `superseded: true` flag — `store.create` is a no-op for an already-persisted `commitTxId`. The subsequent guarded status-write CAS then silently failed (its `superseded: false` expectation never matched), so a real, successful commit broadcast was reported back as the stale `'signed'` status, and both the original and the rival ended up `superseded`, leaving the outpoint with no live record and no double-spend/conflict protection until the commit's first confirmation self-healed it via reconciliation.

  The `inscribe` handler now reinstates (clears `superseded`) the resubmitted record itself, alongside superseding its rival, mirroring the paired supersede/reinstate pattern `reclaimOutpoint` already uses in `bitcoin-reconciliation.ts`.

- 29290f7: Remove `deriveDid`, `AssetState.didCel` and the deprecated `expectedDid`
  verification option from the CEL 2 / SDK 4 asset identity surface; use
  `deriveAssetId`, `state.assetId`/`state.aliases` and `expectedAssetId` instead.
  Rename `parseAssetDid` to `parseAssetAlias`, and its result's discriminator
  from `method` to `layer` (`'cel' | 'webvh' | 'btco'`), since the `cel` layer
  is not a claim that Originals implements a DID method. Old SDK 3 envelope
  reading, signed history, hosted paths and inscriptions are unchanged.
- 2cbf8f2: Fix `POST /api/btc/inscribe` accepting a resubmission of an already-`retired` signed commit+reveal pair (#693).

  Previously, resubmitting the exact same signed bytes for a commit that had already settled — a plausible ambiguous-acknowledgement retry, where the client never saw the original response — was silently reprocessed: the mismatch check treated the retired record's cleared `signedCommitHex`/`revealTxHex` as "no mismatch", so the request fell through into a full re-broadcast that regressed the record's status from `confirmed` back to `reveal_broadcast` while leaving `retired: true` set. That internally-inconsistent combination permanently excluded the record from reconciliation, and the manual `/rebroadcast` endpoint then falsely reported the (in fact fully confirmed) inscription as terminal/`not_recoverable`.

  - A resubmission whose `commitTxId` matches an already-`retired`, settled (`status: 'confirmed'`) record returns the recorded settlement result idempotently — no re-broadcast, no economics/ordinal re-check, and no state write — but only once the resubmitted reveal has passed the same fresh signature verification (`validateInscriptionReveal`) every submission does, and its bytes match a new persisted `signedPairDigest` (a SHA-256 of the exact signed commit+reveal hex, including witness data, captured at creation and retained across retirement). `commitTxId`/`revealTxId` alone exclude witness bytes and so cannot prove exact identity once the retired record's own hex is gone; the digest closes that gap for records created going forward, with legacy rows predating this field falling back to id-only matching.
  - A resubmission matching a `retired` record that never settled here (a terminally-dead superseded loser whose funding outpoint a different, confirmed pair already won) is refused outright (`commit_retired`, 409) instead of being reprocessed.
  - The same retirement check — including the digest and settled-vs-terminal decision — is re-applied inside the per-user submission lock, covering the case where reconciliation confirms and retires the record concurrently while this request's own economics/ordinal checks are in flight.

- 628a4a7: Fix `POST /api/btc/inscribe` durably regressing an already `reveal_broadcast` signed commit+reveal pair's stored status to `commit_broadcast` when a resubmission's redundant reveal re-push fails with a transient, non-"already known" error (#865).
- 3f61fee: **Explore's public Bitcoin verification no longer reports a legitimately rotated Original as unverified (#782).**

  `evaluateBtcoCheck` required the _current_ on-sat controller to exactly equal the controller frozen in the hosted webvh CEL log at the `webvh → btco` migration boundary. Per CLAUDE.md, "Rotation retires the outgoing key; holding or reacquiring the sat does not restore its authority" — a controller rotation signed after anchoring to Bitcoin is normal, protocol-authorized state evolution, not evidence of a broken binding. Any Original that rotated its controller post-anchor failed this check identically to the "unrelated sat" case, giving a public visitor no way to tell a legitimate rotation from actual fraud.

  The controller comparison is removed. The check now verifies `resolution.status === 'accepted'`, the asset identity binding (`sameAssetIdentity`, unchanged), and `state.active` — the same anti-substitution guard the surrounding code already relied on, since the resolver is independently pinned to the expected asset id.

- fdd5478: Define an explicit settlement policy for confirmed Bitcoin inscriptions (#567).

  Durable inscription state only recorded the broadcast phase — it never persisted inclusion block height or distinguished confirmed-but-unsettled from settled, so a reorg-then-reconfirm that landed in a different block was indistinguishable from uninterrupted confirmation.

  - `GET /api/btc/inscribe` and the manual rebroadcast route now report `settled`, `confirmations`, `confirmedBlockHeight`, and `confirmedBlockHash` on confirmed records, instead of a bare `status: 'confirmed'` that could mean either.
  - The six-confirmation retention/settlement threshold is now an explicit, configurable policy (`recoveryConfirmations` / `BTC_RECOVERY_CONFIRMATIONS`) that can only be raised, never lowered below six.
  - A reconfirmation whose block identity differs from the one last observed — evidence of a reorg, including an ordinary one-block reorg that replaces the block at the SAME height — is recorded even when an earlier poll never saw the intervening unconfirmed state, and logged as a new `inscribe_reorg_reconfirmed` money-log event.

- 237355a: **Landing demo: the Source picker now accepts any bytes, not just PNG/SVG/text (#540).**

  `readAssetFile()` previously rejected any upload outside PNG/SVG/plain-text as `wrong-type`, and further gated PNG uploads on an exact magic-byte match — contradicting #540's own acceptance criterion, "Accept any bytes in the Source picker." It now accepts any non-empty file up to the existing 32 KiB cap and publishes the bytes verbatim, preserving a usable content type (the browser's `file.type`, an extension-based guess for formats browsers commonly leave blank, or `application/octet-stream`). The file input's restrictive `accept` attribute is removed, and the composer preview shows a generic placeholder instead of garbled bytes for uploads that are neither text nor an image.

- 3f61fee: **Explore's "Verified" badge no longer reads verified before the Bitcoin check has actually resolved (#767).**

  `ExploreOriginal` published the fast local hash/log/cel checks into state as soon as they resolved, then appended the Bitcoin (`"btco"`) check separately once its own (potentially slow) network round-trip completed. Since the badge is computed as `checks.every((check) => check.ok)`, a migrated Original rendered a ✓ "Hosted history and primary file verified" badge for the entire duration of that Bitcoin lookup, even though the one claim the badge exists to prove had not been checked yet — and could subsequently resolve to failed.

  The effect now accumulates the full check batch, including the Bitcoin check when applicable, and publishes it to state exactly once. This keeps the page in its existing "checking" pending state until every applicable check has actually run, so the badge is never shown ahead of the evidence for it.

- 31fd7aa: Fix #812: the unattended inscription-completion sweep's real production path was capped at 10 distinct users per pass, undermining the guarantee its retired dedicated module (`inscription-completion-sweep.ts`, written for #545) was tested against but never wired into `serve.ts`.

  Both of `serve.ts`'s actual triggers (per-block and hourly fallback) call `bitcoin-reconciliation.ts`'s `sweepInscriptions`, which already reconciles a confirmed-commit/stuck-reveal record per user (the `liveStuck` category) but hard-capped its per-pass budget at 10 distinct sub-org ids — well under the retired module's 25-candidate design target — so a batch of stranded reveals spanning more than 10 distinct users converged only over additional hourly/per-block cycles instead of in one pass.

  - `sweepInscriptions`'s per-pass budget is now a configurable `sweepBudget` (default 25, matching the retired module's intent).
  - The shared reconciliation path now logs the unattended reveal push (`inscription_sweep_completed`) and any failed push (`inscription_sweep_push_failed`) to the money log, preserving the "every push, skip and failure is reconstructable from the money log alone" guarantee the retired module documented.
  - The now-dead `inscription-completion-sweep.ts` module, its dedicated test, and the `pendingRevealBroadcasts` store method that existed only to serve it are removed.

- Updated dependencies [5679c89]
- Updated dependencies [37e9468]
- Updated dependencies [335abad]
- Updated dependencies [a136520]
- Updated dependencies [fdd5478]
- Updated dependencies [66a9944]
- Updated dependencies [820f38c]
- Updated dependencies [d1a26af]
- Updated dependencies [42cad62]
- Updated dependencies [339c91a]
- Updated dependencies [06d1c46]
- Updated dependencies [5ca171e]
- Updated dependencies [2cb1f4f]
- Updated dependencies [12f605e]
- Updated dependencies [041cb9b]
- Updated dependencies [335469a]
- Updated dependencies [b210e71]
- Updated dependencies [013a6fe]
- Updated dependencies [d813344]
- Updated dependencies [b545475]
- Updated dependencies [ff2d1b3]
- Updated dependencies [8f02af6]
- Updated dependencies [0e32a48]
- Updated dependencies [4fd2969]
- Updated dependencies [c7a203e]
- Updated dependencies [a7d202b]
- Updated dependencies [bc129c7]
- Updated dependencies [46337ab]
- Updated dependencies [3d28934]
- Updated dependencies [5dfc23c]
- Updated dependencies [b4f135d]
- Updated dependencies [11c28f3]
- Updated dependencies [038895a]
- Updated dependencies [dd84574]
- Updated dependencies [730f295]
- Updated dependencies [d29a9d5]
- Updated dependencies [ac36070]
- Updated dependencies [da6b08e]
- Updated dependencies [75617cb]
- Updated dependencies [9755861]
- Updated dependencies [24bfe5d]
- Updated dependencies [a4a71f8]
- Updated dependencies [b1fd4c8]
- Updated dependencies [1dc28aa]
- Updated dependencies [81cee2d]
- Updated dependencies [80ccadf]
- Updated dependencies [cda2abb]
- Updated dependencies [e7a8fd1]
- Updated dependencies [7781ab8]
- Updated dependencies [077de93]
- Updated dependencies [1e57416]
- Updated dependencies [6bf9f2d]
- Updated dependencies [1ad78a0]
- Updated dependencies [de27b01]
- Updated dependencies [5058a34]
- Updated dependencies [9b618c1]
- Updated dependencies [e6845d1]
- Updated dependencies [e5d05ea]
- Updated dependencies [0d30394]
- Updated dependencies [dca3854]
- Updated dependencies [0330f30]
- Updated dependencies [60443e3]
- Updated dependencies [bb60bde]
- Updated dependencies [29290f7]
- Updated dependencies [fa89b5b]
- Updated dependencies [1ee9941]
- Updated dependencies [ab68c2a]
- Updated dependencies [32625b5]
- Updated dependencies [139d9be]
- Updated dependencies [568db50]
- Updated dependencies [3ed7af1]
- Updated dependencies [5d84970]
- Updated dependencies [9d770cd]
- Updated dependencies [5cf9837]
- Updated dependencies [8710817]
- Updated dependencies [af7051f]
- Updated dependencies [244cae1]
- Updated dependencies [75f31c2]
- Updated dependencies [eb8869e]
- Updated dependencies [8705bfc]
- Updated dependencies [131e1ae]
- Updated dependencies [64b2d19]
- Updated dependencies [c70b789]
- Updated dependencies [902de9c]
- Updated dependencies [e9b354a]
- Updated dependencies [09968d0]
- Updated dependencies [0c68847]
- Updated dependencies [5042f63]
- Updated dependencies [38fbaf4]
- Updated dependencies [669e2b3]
- Updated dependencies [810ec9a]
- Updated dependencies [3479bb8]
- Updated dependencies [ca4a221]
- Updated dependencies [b9ed515]
- Updated dependencies [b16ca13]
- Updated dependencies [67891d3]
- Updated dependencies [320b8e2]
- Updated dependencies [594be92]
- Updated dependencies [f246be0]
- Updated dependencies [5153d0d]
  - @originals/auth@4.0.0
  - @originals/sdk@4.0.0

## 0.2.0

### Minor Changes

- a88841b: **The demo names what it actually draws.**

  The MEDIUM control offered Artwork / Music / Writing / Photograph / Dataset, but the renderer mapped those five labels onto three shapes — and Artwork and Photograph were byte-identical. Picking "Photograph" drew vector orbits. A label the picture cannot keep is worse than no label.

  MEDIUM is now STYLE, named for what each one draws: **Orbits**, **Constellation**, **Radial Bars**, **Dot Grid**. Every style renders differently, and a test asserts no two produce the same picture.

  The title is now generated too, from the same (style, nonce) seed as the artwork — so one Regenerate moves the name and the picture together, and a visitor lands on a titled piece instead of a placeholder asking them to invent one. A **New name** button re-rolls it; typing your own still works.

  The picture is now seeded by style and nonce alone rather than by the title, so typing a name no longer reshuffles the art underneath you. The title still reaches the hashed bytes through the SVG's `<title>` element, so what you type is still what gets signed.

  `metadata.json` carries `style` where it carried `medium`. Readers accept either, so assets published before the rename — including the first real mainnet Original — keep rendering their label.

- a88841b: **The demo's asset can be your file or your words, not only generated art.**

  A Source picker offers three ways to make the asset's bytes:

  - **Generate** — the existing generative artwork, unchanged.
  - **Upload** — bring your own SVG or plain text file, up to 32 KB.
  - **Write** — type or paste raw text straight into the page.

  All three travel the same `did:cel → did:webvh → did:btco` lifecycle, and in every case the bytes published are exactly the bytes supplied — verbatim, not normalised or re-wrapped.

  **SVG and text only, deliberately.** `AssetResource.content` is a `string` and the SDK hashes it as `TextEncoder().encode(content)`, so there is no binary path: a PNG would either corrupt or have to be re-encoded into something whose hash no longer belongs to the user's file. Carrying real binary is an SDK change and belongs with the 3.0.0 API-freeze work, not here.

  **32 KB cap.** Inscription pays by the byte — witness data is roughly a vbyte per four bytes — so 32 KB is about 8,000 vB, a cost a creator can actually cover. A larger cap would let someone build an asset they can never afford to put on Bitcoin.

  Uploaded SVG is safe to host: the store already serves every stored object with `nosniff`, `default-src 'none'; sandbox` and `content-disposition: attachment`, so attacker-supplied markup cannot execute from this origin, and SVG rendered in an `<img>` cannot script either.

  `DemoEngine.create`/`update` now take an `AssetSource` (bytes, media type, filename); a bare string remains shorthand for generated SVG artwork, so existing callers are unchanged.

- c78a1a4: Complete confirmed inscriptions when Bitcoin block notifications arrive, with automatic WebSocket reconnection and serialized startup/hourly fallback passes.
- d7da21e: Make CEL 3 the default asset lifecycle. Publish verified resource bytes with a separate WebVH method log, resolve Bitcoin identities from complete fresh sat evidence, and construct full boundary or accepted-head delta inscriptions. Persist exact signed commit/reveal pairs before broadcast and resume ambiguous submissions without creating a new identity or transaction pair. The landing creator uses the same public APIs and retains prepared publications across reloads.

  Breaking: require an explicit hosted domain and an application-controlled signer; remove previous asset/manifest and holder-authorized mutation semantics. Controller rotation, possession and observed chain state are separate. See packages/sdk/V3.md and the CEL 3 profile specifications for migration and provider requirements.

- 272feb8: **The did:webvh host is pinned to one canonical domain, not inherited from the visitor.**

  `demoHost()` fell back to `window.location.host`, so whichever hostname a visitor arrived on was written into their DID — and a `did:webvh` domain cannot be changed after publication. Railway keeps its generated `*.up.railway.app` hostname reachable alongside a custom domain, so the wrong host was one bookmark away, permanently.

  Three changes, all keyed on `VITE_WEBVH_HOST`:

  - **Required on mainnet, named at boot.** `validateConfig` reports an unset or malformed `VITE_WEBVH_HOST` when `BTC_NETWORK=mainnet`, alongside the existing contract; a value carrying a scheme, port or path — or any uppercase — is rejected, since the DID embeds it verbatim and `URL` lowercases every host the server parses. Warn-only until `CONFIG_STRICT=1`, like every other rule.
  - **A canonical-host redirect.** `buildFetch` takes a `canonicalHost` and 301s document requests arriving on any other host. `/api/*` is exempt: a 301 on a PUT is not safely replayable, and a platform probe must not chase a redirect to find a healthy process. Unset in dev and tests, where nothing redirects.
  - **Documented as the permanent value it is**, with a pre-mainnet check that greps the built bundle rather than trusting the dashboard — Vite deletes the branch entirely when the var is absent at build time, so its presence in the chunk is the only evidence it was baked.

- 5f8492e: **The server now finishes a confirmed-commit inscription without waiting for a browser tab.**

  Measured on mainnet: a commit confirmed at 07:00Z and its reveal was not broadcast until 04:45Z the next day — **21.7 hours** — because reveal recovery ran only on the `/me` list poll, and the creator had closed the page. Nothing was wrong with the reveal; it was signed and persisted the whole time. The hourly server sweep could see the record but only warned about it.

  For a creator with a tab open that is slow. For a stranger who closes the tab it is spent money and no inscription, permanently: there is no email, no notification, and no other path back.

  The hourly sweep now completes what it safely can. For each record at `commit_broadcast` whose commit is confirmed on-chain, it broadcasts the persisted reveal through the same idempotent path the manual "Finish inscription" button uses.

  Three rules it holds to, since this spends real funds with nobody present:

  - **An unconfirmed commit is left alone.** The reveal spends the commit's output 0, so pushing early is a guaranteed rejection.
  - **An already-known transaction counts as success.** The client poll may push the same reveal at the same moment; both sides racing to finish one inscription is the expected case, and the record still advances so it is not swept again every hour.
  - **A failed push does not advance the record.** Claiming `reveal_broadcast` for a reveal that never landed would hide it from this sweep forever.

  Every push, skip and failure goes to the money log under four new events, disclosed on the privacy page — a test enforces that the disclosure lists exactly the events the code can emit.

### Patch Changes

- cef3e49: **Show the funding transaction while an inscription is still finishing.**

  Between broadcasting the commit and the reveal confirming, the page said the inscription would "finish shortly" and named the satoshi — and gave nothing else. No transaction id, no link, nowhere to look. At the one moment a creator has just spent real money, the step went quiet, which reads as nothing having happened.

  The commit-only view now carries the **funding transaction id, linked to a block explorer**, the fee rate it paid, a line stating the inscription transaction is already signed and broadcasts on its own, and a link to Your Originals, which the surrounding copy already told people to check but never linked.

  Every value shown was already in `DemoAssetState.inscription` — this was a display gap, not missing data. The explorer URL goes through the same helper as the completed view, so a simulated run still offers no link to a transaction that does not exist, and nothing here claims the inscription has landed.

- a6ba756: **The notes under the pipeline were unstyled, and titles could change without the art.**

  `.demo-inscribe-note` had no CSS rule at all — not a wrong one, none. Nine call sites used it (the mock disclaimer, the sign-in prompt, the deposit and session notes), so all nine rendered as raw `<p>`: body-sized, default margins, full-strength colour. They read as page copy that had escaped its card and collided with the panels above and below. Only `.demo-sim-note` carried a rule, contributing a dashed left border and no type styling — the stray vertical line. These are asides about the step, and are now typed like the other asides.

  **A new name now arrives with new art, and only then.** The "New name" button rolled a title from a random nonce, so a name could change while the picture stayed put — the two came apart, which is the opposite of the intent. The button is gone. Regenerating, or changing style, re-rolls the title _provided it is still the one that `(style, nonce)` generates_. That check needs no dirty flag, never overwrites a title the visitor typed, and recognises a restored title as generated again after Discard.

  Start over now takes a fresh name with its fresh artwork instead of carrying the previous run's title, and resets the source to Generate — an upload from the last run is not a clean slate.

- 6590578: **Fix: authenticate the signing bootstrap with Turnkey's attested stamp.**

  Signing failed on every real-network sign-in with:

  ```
  Turnkey error 16: could not find public key in organization or its parent
  organization ... PUBLIC_KEY_NOT_FOUND
  ```

  thrown at the request stamp, not the body. The bootstrap called the `otp_login`
  activity stamped with the browser's session key — a credential Turnkey has
  never seen, because logging in is what installs it. The request could not
  authenticate by construction.

  Turnkey's own SDK does not use that activity here. For a credential-less
  sub-org it configures an _attested_ stamper from the verification token and
  calls `stamp_login`. The verification token is Turnkey's own signed artifact
  from verify-otp, so it authenticates a request from an org that holds no
  credential yet — which is precisely the moment this runs.

  The bootstrap now does the same: `X-Stamp-Attested` carrying the token, the
  bound public key, and a DER signature over the exact request body, exchanged at
  `/public/v1/submit/stamp_login`. Reproduced from `@turnkey/core` rather than
  depended on, since that package pulls ethers, viem and WalletConnect into a
  landing bundle.

- 099bd44: **Fix: refuse a verification token bound to a key this browser does not hold (#494).**

  The signing bootstrap took the `public_key` claim out of the verification token relayed by our own server and used it verbatim as the STAMP_LOGIN `publicKey` and the attested stamp's `publicKey`, never comparing it with the public half of the non-extractable key this browser actually holds. A dishonest relay could therefore have its own key installed as the 12-hour session credential on the victim's sub-org, and the victim would have seen only the generic "signing is unavailable" copy.

  `stampLoginToSession` now throws `BoundKeyMismatchError` before anything is signed or sent when the token's bound key differs from the browser's, and the browser's own key is always the session public key. The auth provider maps that one error to its own notice, shown in the existing unavailable panel in place of the generic body, so the person is told the refusal was deliberate and asked not to send BTC.

- 2333f27: **Fix: a commit-only broadcast is no longer reported as an inscription.**

  On the first real mainnet inscription the site said "inscribed" and offered an
  explorer link to a reveal txid that returned 404.

  The server had answered `status: 'commit_broadcast'` — the commit was on the
  network, the reveal had not propagated, and the recovery sweep still owed the
  creator an inscription. The server distinguishes the two outcomes and the
  provider types them, but the SDK discards `submitInscription`'s return value,
  so nothing downstream could tell them apart and every 200 rendered as done.

  The provider now records what the submit achieved and the demo says it plainly:
  the commit is on the network, the reveal follows automatically once it
  confirms, nothing is stuck and nothing more is owed.

- 3b2c1db: Reframe the landing page for creators — the dependency-free slice of the 2026-08 punch list.

  The page's first screen was library marketing: an install command above the fold, "Run the live demo" as the primary CTA, and a nav that sent "Get started" clicks to npm instructions. The hero now speaks to the person the page is for — eyebrow "Anchored on Bitcoin · Yours even if we disappear", headline "Proof you made it. Carved into Bitcoin.", primary CTA "Make your first Original" (interim target `#demo` until the creator-app upload flow ships) — and the install command gives way to a quiet "See one that already exists" link to the First Light section. Nav follows: "Live demo" → "Try it", "Start" → `#demo`.

  The Developers section keeps its headline, subhead, bullets and install command, but the 60-line inline quickstart and events snippet are replaced by one line and a link to the GitHub README, taking the hand-rolled syntax highlighter with them. A new content test pins the CTA targets and the no-inline-quickstart rule.

  Copy that would claim more than the product does today — deleting the inscribe step's "coming soon", creator-pays cost rows, First Light's did:btco completion — is deliberately left for the Bitcoin build plan and creator-app v1.

- 67bc822: **Tell creators when their deposit is underpriced — and typecheck the server.**

  A deposit paying below the going rate sits in the mempool with nothing on
  screen to say why. Working that out meant opening a block explorer.

  The deposit screen now shows the pending payment's fee rate against what the
  network is clearing, and what to do about it. It is deliberately **not** a
  button: replace-by-fee re-signs the original inputs, and those belong to
  whatever wallet the creator paid from — not their Turnkey wallet — so the app
  cannot replace that transaction. Only the sending wallet can. Offering an
  action we cannot perform is the same defect as telling someone to sign in again
  when signing in is what failed.

  Where it can help is the arithmetic. BIP-125 requires a replacement to pay for
  its own bandwidth on top of the original fee, so the floor is
  `originalFee + vsize` — roughly triple a 1 sat/vB fee — and a small nudge is
  rejected outright. The suggested rate clears both that floor and the network
  rate, and the copy says to take the increase from change rather than from the
  deposit amount.

  Also adds `server/` to the landing typecheck. It was excluded, so the entire
  money path — every route that moves a stranger's BTC — was unchecked. Adding it
  required only Bun's types; there were no existing errors. It immediately caught
  a call to an undefined function in this very change.

- 8bd8328: **Deposit screen: pay first, read second — plus a QR and a copy button.**

  The amount was stated, then five paragraphs of disclosure, then the address.
  Someone who had already decided to pay had to read ~250 words of terms to
  reach the string they needed — which is how a person learns to scroll past
  terms rather than read them.

  Now the action comes first: amount, address, copy button, and a scannable
  BIP-21 QR in one block. Below it, the substance of the two money risks (no
  withdraw or refund, no reversing a broadcast fee) in a form that needs no
  click. Below that, the full R27 text — complete and unedited — in a `<details>`
  on the same screen.

  Nothing was deleted and nothing moved off the page. A test asserts every line
  of the disclosure contract is still rendered, and that the short lines are
  additions rather than replacements.

  Also: the deposit address had no copy button, on the one screen in the app
  where a string has to be exact because real money depends on it, while three
  other screens had one. The `bitcoin:` link carries the address and the exact
  amount, so paying involves no transcription at all.

- 7c76f9b: **Landing: say what durable did:webvh hosting actually buys, instead of "hosted for keeps".**

  Durability was settled at backups-only (#520). The publish step's `temporaryNote` told an anonymous visitor their log would be "hosted for keeps" once signed in, a promise the deploy cannot make. It now states only what the deploy delivers today: an own path on a persistent volume, kept for as long as this service runs. The scheduled backup is recorded in `apps/landing/DEPLOY.md` as a pre-mainnet item that is not yet enabled, so the copy does not claim it.

  The lifecycle timeline now states the did:btco distinction rather than implying it: once inscribed, the reveal metadata carries the whole signed log, so an inscribed Original's provenance survives even this service, while a log that stops at did:webvh lasts only as long as this service hosts it.

- e6cbcb0: Make editing an Original fluent: change the title and the artwork is regenerated from it.

  The title and medium fields were frozen the moment an asset was created, so the only route to a new version was a "Revise artwork" button that shuffled a hidden nonce — new art, but nothing you chose. The form is now the edit surface for the whole life of the asset: retitle it and the preview regenerates live, then **Commit update** signs it into the log. The shuffle button stays as a second route to fresh art. The form locks only while an operation is in flight, or once inscribed (that append costs sats).

  Pending-edit detection now compares the artwork **bytes** against the bytes in the log rather than tracking the nonce, so any route to new artwork counts — and typing the title back to its committed value correctly clears the pending state instead of leaving a phantom revision. Discard restores the committed title, medium and artwork together.

  Fixes an incoherence in the first pass at this: `metadata.json` embeds the title, the medium **and** the artwork's `sha256`, but only `artwork.svg` was being revised — so after an edit the asset's own metadata described a title and bytes it no longer carried. An edit now revises both resources, and genesis `created` is preserved (it records when the asset was made, not when it was last touched). The metadata blob is built by one shared function for genesis and every revision, so the two shapes cannot drift.

  No-op edits stay out of the log: committing without changing anything appends nothing, since `addResourceVersion` refuses a version identical to its predecessor.

- a8fe507: **Fix: the page claims first publication, and names the index its Bitcoin reads depend on.**

  Two overclaims, from the protocol design review.

  **"Proof you made it" is not what the protocol proves.** It proves that a key signed this content hash, that Bitcoin timestamped that signature, and that this key anchored this log first. Nothing binds the key to a person, and identity is the hash of the genesis event — so someone can pull a file off Twitter, mint it, inscribe first, and hold a proof that verifies exactly as green as the creator's, and earlier. The protocol has no answer to that and cannot have one.

  Priority of publication is the real claim, and it sells fine. The headline, page title, meta description, hero subhead and Why headline now say first publication and timestamping rather than authorship.

  **"Anyone can verify the whole chain — without trusting you, us, or any platform" was false.** Every on-chain fact in the verify path — which inscriptions sit on a sat, their block heights, their content — comes from an Ordinals indexer. There is no header chain and no SPV anywhere in it, so a dishonest index can hide the newest anchor, hide a competing earlier anchoring, or misreport heights, all undetectably.

  The provenance card now separates the two halves: the signature checks are genuinely trustless and say so, and the Bitcoin reads name the index they depend on. Stated plainly rather than softened into "decentralized infrastructure".

  **"If we vanish tomorrow, your provenance still verifies" was true only sometimes** — for an inscribed asset whose log someone kept. A pre-anchor asset is bytes on this host and dies with it. The claim is now conditioned on both, and points at the export.

  The protocol section also says which of the three method names are actually standards: `did:webvh` and `did:btco` are registered DID methods, `did:cel` is ours and is not.

  Tests pin the shape of each claim rather than its wording, so a future copy pass can rewrite freely but not back into any of them.

- c6adafe: **Fix: the Bitcoin funding account is found instead of re-created every sign-in.**

  Every sign-in after the first failed with:

  ```
  create_wallet_account {"code":6,"message":"path already exists in wallet account …"}
  ```

  `ensureBitcoinFundingAccount` looked for the existing account by reading
  `wallet.accounts` off `getWallets`. Turnkey's `v1Wallet` has no `accounts`
  field — it returns wallet metadata only, and accounts come from
  `getWalletAccounts`. So the lookup was always `undefined`, the account was
  never found, and the first sign-in created it while every later one tried to
  create the same BIP-32 path again.

  The path is fixed, so re-reading returns the same address a previous session
  created — which matters, because a creator may already have BTC sitting at it.

  Also made genuinely idempotent rather than only claiming to be: if creation
  reports the path already exists, that is itself proof the account is there, so
  it re-reads and returns it rather than failing a sign-in over an account that
  already works. And the network-prefix check now covers a re-read account, not
  just a freshly created one.

- f201f93: **The hero pipeline drops the DID method names.**

  Each node in the hero's did:cel → did:webvh → did:btco pipeline carried two labels: the mono method name and, under it, the layer's role. A first-time visitor was meeting three DID method names before anything the page had explained. The hero now shows only the role line — Private draft, Public discovery, Bitcoin ownership — via a new `showNames` prop on `Pipeline`, off in the hero and on everywhere else, so the demo's pipeline is unchanged. On narrow screens, where the pipeline previously hid the role and kept the name, the role stays visible when the names are off so each node still has a label.

- 071b898: **A dry run of the inscription path that never broadcasts (#526).**

  `bun run dry-run:inscription` (`scripts/dry-run-inscription.ts`) builds and signs a commit and reveal pair through the code that ships: the server's deposit, fee, sat, prevtx and inscribe routes, the browser's provider and signer wrappers, and the SDK's commit and reveal builders. The provider underneath rejects every broadcast-shaped call and the broadcast route is not reachable, so the inscribe route runs every invariant, persists the pair, and stops at the broadcast step. With `QUICKNODE_ENDPOINT` it reads mainnet; without one it runs the mock provider over a fixture deposit.

  The record prints both raw transactions, the live fee estimate and the 1.5x quote against what the pair actually pays, every confirmed output at the address with its ordinal classification and whether it was selected, the reveal key with a freshness proof, the sat's path to the deposit address, and a pass/fail checklist with a one-line judgement. A local key stands in for the Turnkey API call when `DRY_RUN_WIF` is set; without it the commit stays unsigned and the verdict is INCOMPLETE, never PASS.

- 42c68ff: **Fix: the signing bootstrap now says which step failed, at error level.**

  Three unrelated subsystems failed into one catch — the browser's IndexedDB key,
  Turnkey's OTP_LOGIN, and the Bitcoin funding account — and all three reported
  the same `console.warn`. Warn is hidden by the default "Errors" console filter,
  which is the filter in use when someone is debugging a broken page, so the one
  line explaining the failure was the one line they could not see.

  It now reports at error level and names the step and the origin (fresh sign-in
  vs. restore-on-reload), with the error object passed through unflattened so
  Turnkey's own fields stay inspectable.

  Also closes the last silent path: on a real-network build, a missing browser
  key or a missing `verificationToken` returned early with signing left at
  `'none'`, which renders "sign in again to get one" for a browser that just did
  — the same defect as the gate, one layer earlier, and reporting nothing at all.
  Both now report and set `unavailable`.

- 39a95e1: **Fix: the page clipped itself on phones, and the inscribe estimate quoted below its own numbers.**

  _Horizontal overflow at phone widths._ At 375px the demo card rendered 457px of content inside its own 325px shell, and `.demo-shell`'s `overflow: hidden` sliced the right-hand end off every line in it — step copy, buttons, the resolved DID log, the event entries. At 320px the whole page also scrolled sideways by 44px.

  One root cause in four places: a bare `1fr` grid track is `minmax(auto, 1fr)`, whose floor is the content's min-content width. Every desktop rule in this app already used `minmax(0, …)`; the mobile fallbacks were left as `1fr`, so a single unbreakable identifier set a floor no phone viewport could satisfy. `.demo-body`, `.example-shell`, `.footer-inner` and `.footer-columns` are fixed, the columns get `min-width: 0`, and the prose carrying raw `did:webvh`/`did:key` strings (`.cel-entry-summary`, `.cel-entry-proof`) now wraps. The footer was the page-scroll on its own: two 150px column floors plus a 40px gap demand 340px inside the 272px a 320px viewport leaves.

  Three narrow-phone concessions under one `≤420px` block: the asset artwork stacks above the form instead of beside it (side by side left the title input 78px wide at 320px), the controls gutter drops 24px → 16px, and the event-log tab strip scrolls in one row rather than being clipped.

  Verified by rendering at 320, 375 and 414, both idle and after Create → Publish: no horizontal page scroll and no clipped content at any width. `scripts/viewport.mjs` is that check, wired into `landing:ci` beside the existing smoke and TTI gates; it fails on the parent commit and passes on the fix.

  _The inscribe cost line._ It rounded its own figures down — the estimator produces 4,055 sats at 1 sat/vB and 18,089 at 5, and the copy said "around 4,000" and "18,000", quoting a creator 55 and 89 sats under what they would actually be asked for. Now 4,100 and 18,100, and the tests assert the direction (never below the estimator, within one 100-sat step of it) instead of pinning the strings. The line also sat directly above a button labelled "Run the simulation", so it read as that button's price; it moves below the button and now says plainly that the simulation is free and the price is for inscribing for real. Dropping "quoted live when you sign in" also removes a promise mock builds could not keep, since `demoTier('off', …).real` is false for every visitor there.

  No change to the estimator, the fee logic, or any figure it produces.

- d9a2938: **Money path: the server now verifies what it used to take on trust from the browser (#493).**

  `POST /api/btc/inscribe` classifies every declared funding outpoint for inscriptions itself and refuses to broadcast a commit that would spend an inscribed sat, or one it cannot classify — the fail-closed ordinal property no longer rests in the browser alone. It also asserts where the money goes: the commit's change output and the reveal's output must both pay `changeAddress`, and `changeAddress` must be the deposit address bound to the account.

  `GET /api/btc/deposit` says when its ordinal check was partial: an address holding more outputs than one poll can classify now reports `ordinalCheck: 'partial'` with the count of unchecked outputs, instead of `'ok'` over a silently truncated set. The page explains why the explorer balance reads higher.

  The deposit poll now sends a `contentBytes` hint sized from the media, metadata and CEL log that will actually be inscribed, so the quote no longer defaults to 8,000 bytes and under-funds a larger asset after the creator has already deposited.

- 67bc822: **Fix: attach the previous transaction Turnkey requires to sign the commit.**

  The first real mainnet inscription failed at signing:

  ```
  sign_transaction code 3: input 0 is missing non_witness_utxo for
  SegWit v0 input; provide both witness_utxo and non_witness_utxo
  ```

  BIP-143 does not need the full previous transaction to compute a SegWit v0
  sighash, so the SDK's commit builder attaches only `witnessUtxo`. Turnkey
  requires it anyway — the defence against the fee-inflation attack on remote
  signers, which otherwise learn the input's true value only from the party
  asking for a signature.

  The browser now fetches each funding input's previous transaction and attaches
  it before signing, and **verifies** rather than trusts it: the bytes must hash
  to the txid the PSBT names, and the output being spent must match the
  `witnessUtxo` already in the PSBT in both amount and script. A mismatch is
  refused, not signed.

  The lookup goes through `GET /api/btc/prevtx`, which is scoped to the caller's
  own bound deposit address rather than being a general transaction proxy, and
  keeps a creator's funding txids away from a public indexer tied to their IP.

- 800f181: **Fix: OTP_LOGIN sent a DER signature where Turnkey verifies raw IEEE-P1363.**

  Signing never worked on a real network build. Turnkey verifies OTP_LOGIN's
  `clientSignature` over a raw (IEEE-P1363) P-256 signature — `@turnkey/core`
  passes `SignatureFormat.Raw` explicitly — but every Turnkey stamper defaults to
  DER, and the browser client called `sign(message)` with no format. Turnkey
  rejected the signature, the session bootstrap threw, and the user was left
  signed in but unable to inscribe.

  Nothing local could catch it: both encodings are plain hex strings, so the
  types, the build, and the test suite all passed. The suite's fake signer
  returned `'deadbeef'`, which is neither shape.

  The encoding is now pinned by `OTP_LOGIN_SIGNATURE_FORMAT` and passed
  explicitly, and `otpLoginToSession` refuses a non-raw signature before the
  network call, naming DER when it sees it — so a regression fails locally with
  its cause in the message rather than as an opaque bootstrap failure in
  production.

- c140d67: **Three landing fixes: the demo's payoff step, the page title, and a price a signed-out visitor can see.**

  _The did:webvh payoff rendered unstyled._ The block that appears after Publish carried five class names — `demo-resolved`, `-head`, `-badge`, `-link`, `-note` — and none of them existed in `demo.css`. With no rules the spans butted together ("for nowresolved ✓", "Open the signed DID loghttps://…") and the log URL, one unbreakable did:webvh slug with no space or hyphen to break at, ran 71px out of the left column and across the divider into the event-log panel at 1280. It now gets the card treatment the revise panel beside it already had, the status drops to its own line rather than sitting next to a two-line heading, and the slug wraps inside its column. `demo-resolved-badge` is shared with the deposit heading, which was unstyled for the same reason.

  _The tab and the search snippet still sold an SDK._ `site.title` and `site.description` were the only copy the creator repositioning never reached — "Originals SDK — Provenance that survives the internet" over a description ending in did:cel → did:webvh → did:btco. That is the string in the browser tab, the Google result and every link preview, and it was a package listing in front of a page whose hero reads "Proof you made it. Carved into Bitcoin." Both are rewritten in the voice the hero and Why Originals already use, at 50 and 149 characters.

  _No price appeared anywhere until you signed in._ The Protocol table's "BTC fees / One-time network fees" names a category; the only real figure lives in the deposit panel, behind sign-in. The inscribe step now carries the estimate for anyone the deposit route will never quote — a signed-out visitor, or any visitor on a deploy with real Bitcoin off. The figures are `estimateInscriptionCostSats`, the server's own deposit quote, at the shape that route actually prices for this client: 4,055 sats at 1 sat/vB and 18,089 at 5. Its multiplier is a live mempool reading, so the copy says the exact amount is quoted live and rounds rather than pretending to four figures — and it keeps the deposit copy's two hard facts, that this is a one-time on-chain fee the creator pays and that none of it is refundable. Tests re-derive both numbers from the estimator instead of pinning the strings.

  Also fixes the Deploy API Docs workflow, which had failed on every push to main since `@originals/cel` was split out: typedoc typechecks `packages/sdk/src`, whose `@originals/cel` imports resolve through that package's `exports` to `./dist`, so on a runner that had only run `bun install` all 200 of them were TS2307 and typedoc exited 3. The job now builds the workspace packages first, as ci.yml's ESM job already did. No published package changes from that part.

- a8fe507: **Fix: `/context` serves the JSON-LD context instead of the SPA.**

  Every credential the SDK issues names `https://originals.build/context` in its `@context`. That URL returned `index.html` under `content-type: text/html`, so a conformant verifier's document loader had nothing to load and refused the credential. Any Originals credential was unprocessable outside this repo.

  Our own stack never noticed, and could not have: `packages/sdk/src/utils/serialization.ts` short-circuits those URLs with a bundled copy and never makes the request. The break survived to production with every test green.

  The route now answers with `application/ld+json`, ahead of the SPA fallback that used to catch it. Three details that matter:

  - The bytes are imported from `packages/sdk/src/contexts/originals.json` — the same module the SDK verifies against — rather than copied, so the hosted document cannot drift from the one credentials are actually checked with.
  - CORS is open. Without `access-control-allow-origin`, the route would be fixed for servers and still broken for any browser-based verifier.
  - It is host-agnostic, so the pichu/cleffa/magby context URLs in `types/network.ts` are satisfied by the same handler.

  Tests assert what a foreign loader checks: the media type, that the body parses as JSON-LD, CORS and its preflight, HEAD, and that the served document equals the SDK's copy read independently from disk.

  `/vocab` is still the SPA. `@vocab` is an IRI prefix that loaders never dereference, so no credential depends on it.

- 449ac28: **Fix: a failed signing bootstrap no longer tells the user to sign in again.**

  A signed-in browser with no signing client fell through to one message — "sign
  in again to get one" — whether it had never minted a key or had just tried and
  failed. In the second case that instruction is unactionable: signing in is
  exactly what failed, so following it loops.

  `SigningStatus` gains `'unavailable'`, set by both catch paths that mean "we
  tried and could not" (restore-on-reload and the post-OTP bootstrap). It renders
  its own message — signing is down on our end, re-authenticating will not fix
  it, the Original and any deposited BTC are untouched — and deliberately offers
  no re-auth button, since offering the action that just failed is the defect.

  `'none'` and `'expired'` are unchanged: there, signing in again is the remedy.

- d7da21e: Carry forward release-review safeguards: require durable deployed storage and one
  writer per data directory, require explicit playground publication domains, and
  audit the dependency tree in CI.
- 778931d: **Stop linking a reveal transaction that has not been broadcast.**

  An Original's detail page linked `revealTxId` to a block explorer unconditionally. The commit and reveal are both signed and persisted _before_ either is broadcast, so that id exists long before the transaction does — and while a commit is still confirming, the link is a 404 handed to someone who has just paid.

  Hit on a live mainnet run, moments after an inscription was submitted.

  `inscriptionStatus` cannot answer this: it is written `'pending'` at inscribe time whichever transaction went out. The four-state broadcast status was already fetched client-side from `GET /api/btc/inscribe`, but `withLiveInscriptionStatus` used it only to upgrade rows to `'confirmed'` and discarded the rest. It now carries `revealBroadcast` through as well.

  With that, the page links only what exists: the **reveal** once it is broadcast or confirmed, otherwise the **funding transaction**, which is genuinely on the network and is the thing worth watching. The reveal's id is still shown — with a line saying it is signed, saved, and goes out once the funding transaction confirms.

- ca08a25: Update @turnkey/sdk-server to 8.3.0.
- 70ca9cd: Update @turnkey/sdk-browser to 8.3.0.
- d7da21e: Make CEL 3 the default SDK asset API, with serialized mutations, byte-bound resource
  versions, explicit draft recovery, matching public types, and a local-only CLI.
  Remove previous asset writers/verifiers from the SDK entry points and preserve
  standalone identity utilities. The landing creator uses the same CEL 3 public
  asset and publication contracts.
- e718ad4: Preserve resource bytes throughout the SDK and add the CEL 3 core and a real local regtest journey.

  **SDK migration:** runtime resource content is now `Uint8Array`; creation inputs still accept text and encode it once as UTF-8. Decode returned text explicitly with `TextDecoder`, and call `asset.serialize()` before JSON serialization. AssetEnvelope version 2 encodes inline content as canonical base64; the loader still reads version-1 UTF-8 envelopes and emits version 2 on serialization. Hashes, sizes, publication and inscription use the original bytes. The SDK also exports an explicit loopback-only `RegtestProvider` and resolves btco asset and DID reads through the verified asset path.

  **CEL core:** add `@originals/cel/v3` and the root `celV3` namespace for the selected CCG application profile, with strict JSON/CBOR encoding, Data Integrity signatures, one controller-history verifier and an on-sat snapshot fold. Existing package-root APIs remain available. The SDK mutation APIs, WebVH publisher, Bitcoin writer and live regtest journey still use the preceding CEL representation; migrating those callers is separate work.

  **Landing:** preserve uploaded bytes through hosting and inscription, and persist signed commit/reveal pairs before broadcast so retries can recover from rejected reveals, lost commit responses and early reorganizations. Retire recovery records after six confirmations; this is an operational retention policy, not a finality guarantee. Add a disposable local regtest journey covering those recovery paths.

- f6bcc39: **Feature: finish a published Original that never reached Bitcoin, instead of re-running the demo.**

  A published Original that was never inscribed showed on `/me` with no way to inscribe it, and the detail page had no Bitcoin action at all — so the creator re-ran the demo and ended up with a second, different `did:webvh` Original.

  Closing that gap turned out to be a custody problem, not a UI one. An Original is a CEL, every lifecycle step appends a signed event to it, and the key that signed those events was minted by `createAsset` into the DemoEngine's in-memory Map and destroyed with the tab. Verified before writing anything: after create + publish in Chromium, `localStorage` is empty while the CEL genesis controller reads `did:key:z6Mkks2HT…`. Nothing could sign a later `migrate` event, so no button could have worked.

  Turnkey already provisions two `CURVE_ED25519` accounts per sub-org that nothing signed with. Ed25519 is what CEL requires, and Turnkey custody is what a browser-local seed is not: it comes back with the session on any device. A signed-in creator's Originals are now authored by that key from genesis onward, passed per-call so `Demo.tsx` is untouched — and `publish`/`inscribe` must use the same key, because pre-anchor the CEL accepts only its current controller as signer.

  `/me` and `/me/<did>` now offer "Inscribe on Bitcoin" for a row that was never built. It rebuilds the asset from the artifacts the Original hosts (`hostedAssetEnvelope` → `loadAsset`, verifying the signed chain, resource-to-genesis binding and DID-doc cross-checks fail-closed) and hands it to the existing `engine.inscribe({ funding })` — that path is not forked. Funding comes from the app's own `GET /api/btc/deposit` and the same `selectFundingUtxos` the demo uses; no fee estimation or selection rule is reimplemented here, and it refuses before building anything if the deposit does not cover the quote.

  Finish and Inscribe are decided by one shared selector and never both appear on a row: rebuilding over signed, paid-for transactions would strand that spend.

  **One limitation, stated plainly.** Originals created _before_ this change answer to a controller key that only ever existed in one tab and is gone. They cannot be inscribed, by anyone, on any device — the action is disabled for them with copy that says so rather than implying another device would help, and says what remains true: their history stays signed, verifiable and hosted. Only Originals created from now on are resumable.

- acff3a3: **Turnkey signing was rejected outright on Ed25519 keys.**

  `turnkeySignBytes` sent `hashFunction: 'HASH_FUNCTION_NO_OP'`. Turnkey refuses that combination:

  ```
  cannot use hash function NoOp to produce ed25519 signature
  ```

  Ed25519 takes the message itself and hashes internally as part of the signature scheme, so there is no pre-hash slot to declare as a no-op — that enum belongs to the ECDSA curves, where a caller may hand over a digest. The correct value is `HASH_FUNCTION_NOT_APPLICABLE`, which expresses the same intent the code always had: the SDK owns canonicalization, and Turnkey signs the given bytes verbatim.

  This is the one place Turnkey actually signs, so it blocked **every** Turnkey-authored signature: creating an Original on the deployed landing page, and signing a user's `did:webvh` log.

  The existing test captured the call's parameters but never asserted `hashFunction`, so a local stub accepted a value the real API rejects. It now asserts it.

- **Fix: the shipped "First Light" example's credential no longer verifies — regenerated.**

  The landing page's whole claim is that the visitor's browser re-checks the example rather than trusting the page. Since 2026-07-26 it had been rendering "Credential signature did not verify" to every visitor.

  Cause: the example was minted 2026-07-15, and #445 then added `migratedTo`, `resourceId`, `fromLayer`, `toLayer` and `migratedAt` to `contexts/originals.json` — the exact five terms this credential's `credentialSubject` uses. Before that change `@vocab` absorbed them into `…/vocab#X`; after it they expand to `Originals:X`. `eddsa-rdfc-2022` signs over the RDF canonicalization of the _expanded_ document, so the signing bytes changed and the existing signature stopped verifying. #445's "no signature impact" note held for credentials signed and verified against the same context version, but not for ones already signed.

  The example is regenerated with the current SDK, and `verifyExample()` now has a test asserting every check passes — the gap that let this ship, since all three checks fail _softly_ into a red row rather than throwing.

  Worth noting for consumers generally: changing a JSON-LD context that credentials reference by URL invalidates signatures over already-issued credentials.

- Let the SDK's layer-agnostic CEL copy through the durable host-key guard, so `did:cel` resolves from storage for signed-in users.

  `LifecycleManager.persistCelArtifacts` writes two copies after genesis and after every append: the webvh-hosted `<host>/<path>/cel.json`, and `cel/<did:cel digest>.json` — the conventional key `DIDManager.resolveDID`'s `did:cel` branch reads back. `isWebvhArtifactKey` only recognised `…/did.jsonl`, `…/cel.json` and `…/resources/<multibase>`, so the second key was rejected as `forbidden_path` (403), swallowed as a `cel:host-failed` warning. On the durable path that copy never landed and `did:cel` never resolved from storage. (The anonymous ephemeral host has no key guard, so only signed-in users were affected.)

  The allowance is tight: exactly two segments, the first literally `cel`, the second `u<base64url>.json`. `serve()` keys on `${url.host}${url.pathname}`, so this key is only reachable as host `cel` plus `/<digest>.json` — it cannot name a path on the app's own origin, which is the static-asset shadowing the guard exists to prevent.

- Show the asset's real Cryptographic Event Log in the live demo, replacing the SDK emitter-event stream.

  The demo's first tab streamed `asset:created` / `resource:published` / `asset:migrated` — app-level notifications the SDK emits to your code. Those are not the provenance record. The asset **is** its CEL, and the landing page never showed it: the signed chain only appeared on the authenticated `/me/<did>` page.

  The tab now renders the log itself, built entry by entry as the pipeline runs: each event's type, a plain-English gloss of what its signed body asserts, the `did:key` that signed it, its proof value, and — drawn _between_ entries, because it is entry N's claim about entry N-1 — the `previousEvent` digest that chains them. Entries are accented by destination layer, matching the pipeline above.

  `DemoAssetState` gains a `celLog` field, read defensively from `OriginalsAsset.celLog` so an unexpected shape degrades to an empty chain rather than breaking a lifecycle step.

- Fix `/me/<did>` verification going red on every Original that was inscribed on Bitcoin.

  `verifyOriginal` resolved the CEL through `resolveDidCel` with no `ordinalsProvider`. Inscribing appends a `migrate`/`btco` event carrying a `bitcoin-ordinals-2024` witness proof, which `verifyEventLog` fails closed on without one — so the check reported `CEL event chain did not verify` and the page showed "Verification incomplete", even though nothing was wrong with the chain. No provider can fix this in the browser: this origin proxies `/api/btc/sat|fee|broadcast`, not inscription lookups, so `HttpOrdinalsProvider.getInscriptionById` rejects by design.

  The check now verifies the chain with `verifyEventLog` directly, and when the _only_ failures are anchor lookups on events **after** the `did:webvh` migrate, it re-verifies the log up to that migrate — which is exactly the claim the page makes (genesis → this `did:webvh`) — and says how much it proved: `2 of 4 signed events verified → did:cel:… · the Bitcoin anchor needs an on-chain lookup this page can't make`. A tampered genesis, a bad signature, or an error on an earlier event still fails the check. A CEL whose migrate targets a different DID is now called out separately rather than being conflated with "could not be fetched".

- Let the demo revise an asset after creating it — a real signed `update` event appended to its event log.

  Once an asset exists, a **Revise artwork** control regenerates the SVG and **Commit update** calls `asset.addResourceVersion(...)`, which appends a signed `update` event chaining the new bytes to the version before them. Revisions stack, and each one shows up in the Event log panel alongside `create` and `migrate` — the chain visibly grows rather than just the preview image changing.

  Revising works at `did:cel` (free and offline, nothing hosted yet) and at `did:webvh`: the SDK now hosts the new bytes before it signs, so a published revision is fetchable at the URL its DID implies and earlier versions stay resolvable. An **inscribed** asset is refused with a stated reason — that append writes a new inscription on its satoshi, which is a paid on-chain operation rather than a demo click.

  While a regenerated preview is uncommitted it is badged `not in the log yet`, Publish is disabled (publishing then would publish bytes other than the ones on screen), and a Discard control restores the committed artwork. Revising is modelled as a flag rather than a lifecycle phase, since it is authorship _at_ the current layer and never moves the asset on; the pipeline holds its current stage instead of lighting up the layer the asset hasn't reached.

  Also fixes a latent bug this surfaced: `DemoAssetState` was read out of `asset.resources` **by index**, but `addResourceVersion` _appends_ a new version rather than replacing the old one — so the Resource tab and the `/me` summary hash would have stayed pinned to genesis after any revision. The snapshot now selects the newest version of each logical resource by id, and reports `resource.version`.

- Updated dependencies [d7da21e]
- Updated dependencies [d7da21e]
- Updated dependencies [a8fe507]
- Updated dependencies [d7da21e]
- Updated dependencies [d7da21e]
- Updated dependencies [d7da21e]
- Updated dependencies [09ce651]
- Updated dependencies [ca08a25]
- Updated dependencies [d7da21e]
- Updated dependencies [71c81f3]
- Updated dependencies [6e6bc3d]
- Updated dependencies [6e6bc3d]
- Updated dependencies [e718ad4]
- Updated dependencies [d7da21e]
- Updated dependencies [6e6bc3d]
- Updated dependencies [08b9f17]
- Updated dependencies [6e6bc3d]
- Updated dependencies [acff3a3]
- Updated dependencies
- Updated dependencies
- Updated dependencies
- Updated dependencies
- Updated dependencies
- Updated dependencies
- Updated dependencies
- Updated dependencies
- Updated dependencies
- Updated dependencies
- Updated dependencies
  - @originals/sdk@3.0.0
  - @originals/auth@3.0.0

## 0.1.3-next.2

### Patch Changes

- 2c931ca: Let the SDK's layer-agnostic CEL copy through the durable host-key guard, so `did:cel` resolves from storage for signed-in users.

  `LifecycleManager.persistCelArtifacts` writes two copies after genesis and after every append: the webvh-hosted `<host>/<path>/cel.json`, and `cel/<did:cel digest>.json` — the conventional key `DIDManager.resolveDID`'s `did:cel` branch reads back. `isWebvhArtifactKey` only recognised `…/did.jsonl`, `…/cel.json` and `…/resources/<multibase>`, so the second key was rejected as `forbidden_path` (403), swallowed as a `cel:host-failed` warning. On the durable path that copy never landed and `did:cel` never resolved from storage. (The anonymous ephemeral host has no key guard, so only signed-in users were affected.)

  The allowance is tight: exactly two segments, the first literally `cel`, the second `u<base64url>.json`. `serve()` keys on `${url.host}${url.pathname}`, so this key is only reachable as host `cel` plus `/<digest>.json` — it cannot name a path on the app's own origin, which is the static-asset shadowing the guard exists to prevent.

- 2c931ca: Fix `/me/<did>` verification going red on every Original that was inscribed on Bitcoin.

  `verifyOriginal` resolved the CEL through `resolveDidCel` with no `ordinalsProvider`. Inscribing appends a `migrate`/`btco` event carrying a `bitcoin-ordinals-2024` witness proof, which `verifyEventLog` fails closed on without one — so the check reported `CEL event chain did not verify` and the page showed "Verification incomplete", even though nothing was wrong with the chain. No provider can fix this in the browser: this origin proxies `/api/btc/sat|fee|broadcast`, not inscription lookups, so `HttpOrdinalsProvider.getInscriptionById` rejects by design.

  The check now verifies the chain with `verifyEventLog` directly, and when the _only_ failures are anchor lookups on events **after** the `did:webvh` migrate, it re-verifies the log up to that migrate — which is exactly the claim the page makes (genesis → this `did:webvh`) — and says how much it proved: `2 of 4 signed events verified → did:cel:… · the Bitcoin anchor needs an on-chain lookup this page can't make`. A tampered genesis, a bad signature, or an error on an earlier event still fails the check. A CEL whose migrate targets a different DID is now called out separately rather than being conflated with "could not be fetched".

- c9f0842: Let the demo revise an asset after creating it — a real signed `update` event appended to its event log.

  Once an asset exists, a **Revise artwork** control regenerates the SVG and **Commit update** calls `asset.addResourceVersion(...)`, which appends a signed `update` event chaining the new bytes to the version before them. Revisions stack, and each one shows up in the Event log panel alongside `create` and `migrate` — the chain visibly grows rather than just the preview image changing.

  Revising works at `did:cel` (free and offline, nothing hosted yet) and at `did:webvh`: the SDK now hosts the new bytes before it signs, so a published revision is fetchable at the URL its DID implies and earlier versions stay resolvable. An **inscribed** asset is refused with a stated reason — that append writes a new inscription on its satoshi, which is a paid on-chain operation rather than a demo click.

  While a regenerated preview is uncommitted it is badged `not in the log yet`, Publish is disabled (publishing then would publish bytes other than the ones on screen), and a Discard control restores the committed artwork. Revising is modelled as a flag rather than a lifecycle phase, since it is authorship _at_ the current layer and never moves the asset on; the pipeline holds its current stage instead of lighting up the layer the asset hasn't reached.

  Also fixes a latent bug this surfaced: `DemoAssetState` was read out of `asset.resources` **by index**, but `addResourceVersion` _appends_ a new version rather than replacing the old one — so the Resource tab and the `/me` summary hash would have stayed pinned to genesis after any revision. The snapshot now selects the newest version of each logical resource by id, and reports `resource.version`.

- Updated dependencies [5f0788f]
- Updated dependencies [c9f0842]
  - @originals/sdk@3.0.0-next.1

## 0.1.3-next.1

### Patch Changes

- 1b8717a: Show the asset's real Cryptographic Event Log in the live demo, replacing the SDK emitter-event stream.

  The demo's first tab streamed `asset:created` / `resource:published` / `asset:migrated` — app-level notifications the SDK emits to your code. Those are not the provenance record. The asset **is** its CEL, and the landing page never showed it: the signed chain only appeared on the authenticated `/me/<did>` page.

  The tab now renders the log itself, built entry by entry as the pipeline runs: each event's type, a plain-English gloss of what its signed body asserts, the `did:key` that signed it, its proof value, and — drawn _between_ entries, because it is entry N's claim about entry N-1 — the `previousEvent` digest that chains them. Entries are accented by destination layer, matching the pipeline above.

  `DemoAssetState` gains a `celLog` field, read defensively from `OriginalsAsset.celLog` so an unexpected shape degrades to an empty chain rather than breaking a lifecycle step.

## 0.1.3-next.0

### Patch Changes

- 71e5f19: **Fix: the shipped "First Light" example's credential no longer verifies — regenerated.**

  The landing page's whole claim is that the visitor's browser re-checks the example rather than trusting the page. Since 2026-07-26 it had been rendering "Credential signature did not verify" to every visitor.

  Cause: the example was minted 2026-07-15, and #445 then added `migratedTo`, `resourceId`, `fromLayer`, `toLayer` and `migratedAt` to `contexts/originals.json` — the exact five terms this credential's `credentialSubject` uses. Before that change `@vocab` absorbed them into `…/vocab#X`; after it they expand to `Originals:X`. `eddsa-rdfc-2022` signs over the RDF canonicalization of the _expanded_ document, so the signing bytes changed and the existing signature stopped verifying. #445's "no signature impact" note held for credentials signed and verified against the same context version, but not for ones already signed.

  The example is regenerated with the current SDK, and `verifyExample()` now has a test asserting every check passes — the gap that let this ship, since all three checks fail _softly_ into a red row rather than throwing.

  Worth noting for consumers generally: changing a JSON-LD context that credentials reference by URL invalidates signatures over already-issued credentials.

- Updated dependencies [18fb3bf]
- Updated dependencies [636417c]
- Updated dependencies [ae9f8cb]
- Updated dependencies [5e89cba]
- Updated dependencies [00d0c07]
- Updated dependencies [ae9f8cb]
- Updated dependencies [0d241bc]
- Updated dependencies [636417c]
- Updated dependencies [ed327d9]
  - @originals/sdk@3.0.0-next.0
  - @originals/auth@3.0.0-next.0

## 0.1.2

### Patch Changes

- Updated dependencies [99dfa90]
  - @originals/sdk@2.1.0

## 0.1.1

### Patch Changes

- 76d0116: Warn loudly at boot when durable Originals will not persist. On a deployed instance (Railway markers / `NODE_ENV=production`) with the auth API enabled but `ORIGINALS_DATA_DIR` unset, the server now logs the resolved durable dir and a prominent warning that signed-in users' Originals are being written to an ephemeral container path and will be lost on redeploy. Warn-not-throw: the anonymous demo and Track-A did:webvh hosting still run without durable storage.
- 1e9c77f: Add Railway deploy config for the landing page (#330): `railway.json` builds the workspace (SDK + auth via turbo) then the Vite SPA, and `apps/landing/serve.ts` is a small Bun static server (SPA fallback, path-traversal guard, binds `0.0.0.0:$PORT`).
- 7384c60: Landing production server (`apps/landing/serve.ts`) now serves the SPA **and** mounts the `/api` auth routes in the same process when Turnkey env (`TURNKEY_*` + `JWT_SECRET`) is set, so the Railway deploy supports Sign-in same-origin. Without that env it serves static only and `/api/*` returns a clear JSON 404 instead of SPA-falling-back to `index.html` (which made the client parse HTML as JSON — "Unexpected token '<'").
- c579e07: Fix header nav links being dead on the `/me` (Your Originals) route. The nav renders on every route, but its in-page section anchors (`#why`, `#demo`, `#protocol`, `#developers`, and the wordmark's `#top`) had no target when those sections weren't mounted — so on `/me` only the JS-driven buttons (Sign out, Your Originals) responded. A shared `goToSection()` now routes home first when off `/`, then smooth-scrolls to the section once it mounts (and smooth-scrolls in place when already on `/`).
- e78c309: Harden the durable Originals host routes (issues surfaced by review of #431's merged code):

  - **Namespace pre-squat blocked.** `hostPut` now rejects a write to a `user-<slug>` path segment that isn't the caller's own, so an authenticated user can no longer claim another user's predictable publisher DID path (`user-<victim>/did.jsonl`) before them and lock them out. Asset paths are hash-derived (not `user-`-prefixed) and remain guarded by the store's first-writer-wins owner sidecar. The `webvh.ts` doc now describes the enforcement accurately.
  - **Malformed URL → 400, not 500.** A crafted percent-encoding (`%GG`) made `decodeURIComponent` throw an uncaught `URIError` (500). Both `hostPut` and `hostGet` now decode via a guarded helper and return a clean 400.
  - Removed a stray empty changeset (`red-dots-grab.md`).

- 75cfba7: Fix a production outage where every request to `originals.build/` (pathname `/`) returned 500 with `EISDIR: illegal operation on a directory, read`. The durable Originals `serve()`/`read()` mapped a directory-resolving key (e.g. `<host>/` for `/`, which exists once anything is hosted) through `readFileSync`, throwing `EISDIR` and crashing the request instead of falling through to the SPA. Both now guard with `statSync(path).isFile()` inside a try/catch (also closing the `existsSync`→`stat` TOCTOU), so a directory or vanished key is a clean miss/404.
- Updated dependencies [9d3c682]
- Updated dependencies [6ef2c47]
- Updated dependencies [cf78590]
- Updated dependencies [c23eeef]
- Updated dependencies [fca65b5]
- Updated dependencies [d5ebec2]
- Updated dependencies [db8beba]
- Updated dependencies [db8beba]
- Updated dependencies [fbaf69a]
- Updated dependencies [6bb75c1]
- Updated dependencies [784d0ea]
- Updated dependencies [37e8730]
- Updated dependencies [d0d88e9]
- Updated dependencies [06490bb]
- Updated dependencies [8f73929]
- Updated dependencies [e845cb7]
- Updated dependencies [49cf1d5]
- Updated dependencies [0e6674a]
- Updated dependencies [73eac12]
- Updated dependencies [e236aee]
- Updated dependencies [b1c05f0]
- Updated dependencies [15faa98]
- Updated dependencies [20df4be]
- Updated dependencies [7d02dc8]
- Updated dependencies [a07ff36]
- Updated dependencies [dbe3f10]
- Updated dependencies [0e6674a]
- Updated dependencies [dbe3f10]
- Updated dependencies [9e61052]
- Updated dependencies [122139b]
- Updated dependencies [a4e440f]
- Updated dependencies [9dddc24]
- Updated dependencies [e571787]
- Updated dependencies [ae15309]
- Updated dependencies [06644c5]
- Updated dependencies [a546db1]
- Updated dependencies [2443dc2]
- Updated dependencies [88d6eac]
- Updated dependencies [5981ec2]
- Updated dependencies [cb16f02]
- Updated dependencies [be4c5b6]
- Updated dependencies [f10e112]
- Updated dependencies [a546db1]
- Updated dependencies [7f4c42d]
  - @originals/sdk@2.0.0
  - @originals/auth@2.0.0
