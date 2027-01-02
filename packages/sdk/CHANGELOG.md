# @originals/sdk

## 7.0.0

### Major Changes

- 82d9136: did:og on Bitcoin, following spec #102 (D24).

  - **Holder output.** A sat read and a report's holder now carry the output as `{address, outpoint}`. When two reads at the evidence tip put a named did:btco author or editor sat in the same output as the anchoring sat, the report includes a `signer-sat-with-holder` diagnostic (P5.13). It fails neither check.
  - **Earlier anchors.** An earlier anchoring publication of the same Original on another sat that cannot be decided now fails the transfer check. The default check is unchanged.
  - **Buyers.** `@originals/vh/og` adds `verifyOriginalForBuyer` and buyer classification with a visit budget. `@originals/sdk/og` adds `checkBuyer` and `originals-og buyer`. When the budget runs out, the result is unavailable: there is no partial report and no new report status.
  - **Writer.** Before broadcasting, `originals-og anchor` checks where the final transaction sends each did:btco signer's sat. If that routing can't be established, it stops. A known shared output needs a separate confirmation: the code printed with the warning, typed back. `--yes` and "yes" never give it. A commit that an earlier SDK version submitted is never continued by this version.

  Changes existing callers may notice:

  - `@originals/vh/og` types: `MergedSat.holder`, `SatRead.holder`, `PresentationWarning.missing` and `AnchoredEvaluator` have new shapes.
  - `verifyOriginal` throws `BuyerVerificationUnavailableError` when the earlier claims supplied exceed the buyer classification budget.
  - `@originals/sdk/og`: `OrdExplorer.output()` may return `inscriptions: null`. `readSatEvidence()` returns the new holder shape. `describeTransferCheck()` on a stored report that has a `bitcoin` section without `undecidedEarlierAnchors` (written before this version) says `unavailable` until the Original is verified again.

### Minor Changes

- d93e225: did:og: check a did:webvh alias for an existing Original from logs signed elsewhere (P3.6, P14.29).

  `@originals/vh/og` adds `checkAliasUpdate`, `aliasCheckpoint` and `prepareAliasEntry`, and exports `gatherEvidence`. The check confirms four things: the signed entry extends the exact checkpoint, the existing author key signed it, it changes nothing but the alias list, and the alias's did:webvh log points back through `alsoKnownAs`. Anchored Originals are refused (P9.10). `@originals/sdk/og` adds `bundleEvidence`, `aliasSigningRequest`, `inspectBundle` and `checkBundleAlias`, plus `originals-og alias <inspect|unsigned|verify>`. None of these takes a key or signs anything, and a verified result is not a hosted alias.

- b63e9a7: Report whether the selected did:og checkpoint is active or deactivated and display deactivation alongside the CLI transfer verdict (P7.18, P7.22).
- 6524009: A first Original now needs nothing from `@originals/vh`: `createLocalAuthor` and `restoreLocalAuthor` make and restore an author DID on this device, `isVerified` gives the `originals verify` verdict, and `OriginalsError` and the report and author types are exported from `@originals/sdk`. The README has a tested quick start (create, edit, export, verify) and ORIGINALS.md has diagrams of the whole workflow. The landing app now uses the SDK's `createLocalAuthor`.
- b56a9ef: TSP 1.0 direct mode for Multikey did:webvh handoff: new `@originals/tsp`, optional `tsp` transport on WebVH create/update, and opt-in host inbox POST routes. Published documents stay Multikey-only (no JsonWebKey2020 emission).

### Patch Changes

- 29b3f60: Lint with `@eslint/js` 10. Its recommended set adds `no-useless-assignment`
  and `preserve-caught-error`: dead initial values before a `try` that assigns
  on every path are removed, and errors rethrown from a `catch` now carry the
  caught error as `cause`. Messages and error types are unchanged.
- 36dbe70: Warn before anchoring when the body to be inscribed is an author's HTML or SVG preview, as well as when the full version is active content (P9.18, P9.30).
- Updated dependencies [29b3f60]
- Updated dependencies [82d9136]
- Updated dependencies [fba1511]
- Updated dependencies [d93e225]
- Updated dependencies [b63e9a7]
- Updated dependencies [b56a9ef]
- Updated dependencies [41b3904]
  - @originals/vh@0.6.0
  - @originals/tsp@0.2.0

## 6.2.0

### Minor Changes

- fd15702: Signed Bitcoin previews, built to originals-spec PR 64 (`940c6d4`, open;
  owner decision, 18 November 2026; P9.17, P9.18, P9.30, P14.5, P14.10,
  P14.12, P14.13). By default an inscription's body is a preview of the
  version its last entry names, at most 8,192 bytes, which that entry signs in
  its asset state's `preview` member (`{mediaType, size, digest}`, PROVISIONAL
  name and shape).

  - `@originals/vh`: the `preview` member and its rules (only from the
    anchoring entry on; 1 to 8,192 bytes; `image/webp` for an `image/` version;
    a new version names a new preview or none, the same version keeps its
    parent's or none; editors per P5.16). The Bitcoin verifier checks the body
    against the named preview, or with none against the version or no body
    (`SatInscription.noBody`); an empty body is a body. New ignored reasons
    `body-not-the-preview`, `content-type-without-body` and `names-a-delegate`
    (delegates rejected, PROVISIONAL); `Placed.body` says what each accepted
    inscription carries. A preview never counts as the version's bytes, is not
    in the derived DID document, and a carried file is never made from one
    (`CARRIER_PREVIEW`).
  - `@originals/sdk`: `anchor`, `edit` and `deactivate` take `body: "preview" |
"full"` and, for a non-image version, the author's `preview`; for an image
    version the SDK generates a deterministic WebP preview with one scalar WASM
    libwebp in browsers and Node (`generateImagePreview`; PNG, JPEG, WebP, AVIF,
    GIF and SVG; codecs loaded only when a preview is made;
    `configurePreviewCodecs` for SVG in a browser). The commit reports the
    preview or why none (`CommitResult.preview`). `prepareEntryInscription`
    inscribes the preview, or with none no body (no ord body push), or the full
    version with `body: "full"`, which an entry committed with `body: "full"`
    keeps (`chosenBody`, the store's optional `putBodyChoice`;
    `BODY_CHOICE_CONFLICT`); its notice says which, what the pair costs and what
    Bitcoin will not hold (`notice.body`, `notice.cost`, `pair.cost`). `waitForFeeRate` is an
    optional, caller-driven wait for a lower fee rate. The sat reader reports an
    inscription with no body (`noBody`). Packages never carry a preview.
  - Behaviour change: an entry naming no preview is inscribed with no body
    unless `body: "full"` is passed; an entry after the anchor is no longer
    refused for a large version unless the full version is chosen.
  - `@originals/host`: the account library reads a hosted copy of an anchored
    Original against its sat with the host's sat reader, since such a copy read
    without Bitcoin evidence yields only the entries before its anchoring entry
    (P7.14, C12-297); without a reader, or when the read fails, the row shows
    the Original as it was before anchoring and says its later versions are not
    checked, instead of listing it as needing recovery.

- 874555b: Carried logs and the P14.13 entry limit, built to originals-spec PR 64
  (`940c6d4`, open), which keeps both after the owner withdrew EVM anchoring
  on 18 November 2026. Bitcoin is the only anchor.

  - Carried logs (P7.11–P7.16, P14.14–P14.17; PROVISIONAL): `readCarriedFile`,
    `writeCarriedFile`, `carriedDisclosure`, `locateCarrier` and
    `removeCarrier` in `@originals/vh/originals`, and `carry`,
    `carriedDisclosure`, `readCarried` and `importCarried` on the SDK. A file
    carries its Original's log in a trailer, a text block in a comment or a
    JSON member. A reader resolves signer DIDs only on an explicit
    `resolveSigners` opt-in, which applies to that single read: there is no
    standing opt-in, and importing never counts as one (P7.13). A carried log
    with no anchoring entry is a historical checkpoint; an anchored Original's
    state comes from its sat, never from the carried copy (P7.14). The
    text-block writer places a block only where the version's own parser reads
    it as a comment, and refuses a syntax it has no parser for (`no-parser`,
    P14.16).
  - Breaking: the 65,536-byte entry limit is measured over the entry's JCS form
    in UTF-8 in every format (P14.13), not over the stored line. `verifyLog` no
    longer takes `lineBytes`, and `parseLog` no longer records line sizes. A
    stored line within 65,536 bytes whose JCS form is over it is now rejected.
  - `@originals/sdk`: the SDK refuses to sign an entry over the limit (P14.13).
    One over it even with the shortest proof fails with `ENTRY_TOO_LARGE`
    (`limit-exceeded`) before the signer is asked; before, it was signed and
    then refused (`COMMIT_VERIFICATION_FAILED`), which still happens only when
    the actual proof takes it over.
  - `@originals/sdk`: a package is a copy not read from the anchor (P7.1,
    P7.14). `load` of an anchored Original's package without `bitcoin`
    evidence reports `bitcoin-evidence-missing` and verifies at most the
    entries before the first anchoring entry; before, it verified the whole
    log. `LoadedEvidence.notCheckedAgainstAnchor` lists the anchoring entry and
    later ones. `import`, and the Bitcoin writer's own check of its committed
    log, still verify the copy whole, never current without the anchor (P7.5,
    P9.18).

- 0d1a2b3: `@originals/sdk/og` and the `originals-og` command: anchor a new did:og
  Original on Bitcoin. It creates a did:webvh author (default
  `did:webvh:<SCID>:originals.build:authors:<name>`), prints its `did.jsonl` and
  the URL to serve it at and waits until it resolves; builds and signs the
  genesis and anchoring entries with the P9.30 body mode; shows a taproot
  funding address and exact amount; after the funding output confirms, finds
  the sat, signs the anchoring entry for it and checks the local copy (P9.18);
  broadcasts the commit and reveals through mempool.space or Bitcoin Core with
  no pointer; and reads everything back from an ord explorer to compute the
  report from exactly the P9.18 evidence set, writing `last-run.json`.
  `@originals/vh/og` gains `verifyLocalCopy` (P9.18).
- 1fdd945: did:og inscriptions carry no signer DID histories (originals-spec D22).
  Inscription metadata is `{entries, part?}`; a legacy `signers` member is
  ignored and never used as evidence only in a mainnet inscription at or below
  block 977,150, and anywhere else makes the metadata invalid. did:vh and did:webvh signers of inscribed
  entries come from a resolved log in the evidence set and are checked at the
  version each entry names: every supplied log that verifies in full is evidence and
  one that fails anywhere is none; a missing log gives `signer-history-missing`,
  and logs that do not hold the named version (short, or a fork)
  `signer-version-missing`, leaving the anchor `undetermined` or the
  inscription `unverifiable`, never accepted. `originals-og anchor verify`
  fetches the author's `did.jsonl` (no redirects) and supplies it, warns beside
  the report when the newest version removes the key or deactivates the DID,
  and waits for the required depth at the ord explorer's own tip.
- 3edd470: did:og: `presentationWarnings(report)` returns the warnings to show beside a
  report, never part of it (originals-spec P9.16, T9-153): an earlier
  anchoring publication of the Original on another sat that could not be
  checked, with its inscription and what evidence is missing.
  `originals-og anchor verify` lists them under `warnings`, and keeps the
  author log from a run in which it verified and held the named versions,
  supplying it beside the served log on later runs (P7.8, T7-079).
- b021bd3: Parent Originals: authority from a parent, pinned (originals-spec #66,
  `a2b5013`: P5.24–P5.27). The member names stay PROVISIONAL (P14.5, D4).

  - `@originals/vh`: an optional `asset.parent`, `{did, versionId}`, set at
    genesis. Every entry's pin is checked against the parent's log and never
    goes backwards or to another branch. An editor entry may rely on a grant in
    the parent's `editors` at its pin; one grant, direct or inherited, allows
    the whole change. `verifyOriginal` takes `parents` evidence. Without it a
    child is incomplete. The report adds `grants` (direct or inherited, with
    the parent version) and `parentAuthority`, and labels entries
    historically authorized only once the parent's latest state no longer
    grants them (P5.26). Inscribed child entries pin no older than the
    anchored parent's accepted head (P5.27). Builders take `parent`, `pin`
    and, for an editor, the `inherited` grant. `ORIGINALS_LIMITS.parents` is 8.
    The VH-Log engine's editor `lists` hook now receives the entry context.
  - `@originals/sdk`: `create({ parent })` and `edit({ pin })`, which by
    default advances to the newest parent version held, with an editor's
    inherited grant found in the held parent log. Packages carry
    `parents/<sha256(did)>/did.jsonl` through the highest pin, with its
    signers, or list a `{ kind: "parent", did, versionId }` missing item.
    `load` and `import` verify against them.

- b6f626e: Partial evidence packages for incremental uploads, built in.

  - `package(did, { omitResources: { throughVersion?, digests? } })` leaves out
    the bytes of the first `throughVersion` resource versions and of versions
    whose digest is listed, unless a packaged version names the same bytes. It
    lists each one as a missing resource item, and the manifest says `partial`
    (P7.4, P14.10). The result is byte-identical to the hand-rolled
    read-delete-write of a complete package, but it is never built at full
    size: at 25 versions of 680 KB, 0.7 MB instead of 17 MB, in 140 ms instead
    of 290 ms.
  - `import(zip, { requireResources: true })` accepts a partial package only
    when this store already holds every version it leaves out, each matching
    its digest. It refuses packaged bytes that do not match. Both checks cover
    every resource version of the imported log, whatever checkpoint the
    manifest names, and run before anything is stored: `RESOURCES_NOT_HELD`
    (`unavailable-bytes`, with `details.missing`) and
    `RESOURCE_DIGEST_MISMATCH` (`invalid-evidence`).
  - `import` of a history this store already holds (`already-current`) or a
    prefix of it (`kept-newer-local`) now keeps the packaged bytes the held log
    names, each only under its matching digest. This is content availability
    only; no verification outcome changes (P7.3).
  - `import(zip, { original })` refuses a package for another Original
    (`IMPORT_REJECTED`).
  - Leaving bytes out changes nothing else that verifies (P7.3).
  - `package` and `import` reject an options value that is not an object,
    unknown option names (own or inherited) and mistyped values such as
    `requireResources: "true"` (`INPUT_INVALID`).

- 4619848: Scoped grants are checked before anyone is asked to sign (P5.28, P5.29,
  P5.24). `edit`, `prepareEdit`, `sign`, `cosign` and `finalizeDraft` find the
  grant an editor entry relies on, as the verifier does (direct first, then
  inherited at the pin), and check the resource change against its `paths` or
  `items` scope with the draft's and the store's bytes.

  - Outside the scope: refused as `SCOPE_OUTSIDE` (`outside-grant`), naming the
    paths or operations in `details.outside`; nothing is signed. Before, the
    entry was signed and then refused as `COMMIT_VERIFICATION_FAILED`
    (`invalid-evidence`).
  - Not checkable (bytes not held, an unknown scope type, a media type with no
    view): refused as `SCOPE_UNCHECKED` (`incomplete-evidence`) unless
    `EditInput.uncheckedScope: "allow"`. A candidate signed that way carries
    `scope: { status: "unchecked" }` and is never committed or submitted by
    this SDK, which cannot verify it.

- 1aad0f3: Scoped grants (originals-spec #66, `a2b5013`: P5.28, P5.29, P14.23). The
  member names stay PROVISIONAL (P14.5, D4).

  - `@originals/vh`: an editor grant's optional `scope`, never with
    `resource: false`. A scope-type registry with `paths` (P14.23 patterns:
    `checkPathPattern`, `matchPathPattern`) and `items` (`add`, `edit`,
    `remove`), checked over a media type's path or item view
    (`MediaTypeView`, `ScopeViews`, `checkScopeChange`). A view may read
    objects the version references and report missing ones. The defaults are
    the code tree's path view (`application/vnd.originals.code-tree+json`,
    reading only changed subtrees, digests over mode and content) and a
    reference item view (`application/vnd.originals.items+json`). An unknown
    type, a missing view or missing bytes is `SCOPE_UNCHECKED`, incomplete and
    unverifiable after the anchor; a change outside is `SCOPE_OUTSIDE`. The
    report adds `grants[].scope` and `scopeObjects`.
  - `@originals/sdk`: verification reads the objects scope checks need from
    the store. Packages carry them, or list `{ kind: "object", digest }`
    missing items.
  - `@originals/code`: path grants reuse the vh pattern matcher and code tree
    constants instead of a copy.

- 900ed2a: Add `@originals/sdk/did`, a browser entry for DIDs that needs no bundler shims.

  - It exports `createDIDOriginal`, `updateDIDOriginal`,
    `prepareDIDDataForSigning` and `verifyDIDSignature`, plus the identity
    shape originals.build mints:
    - `createWebvhIdentity` / `ensureWebvhIdentity`: `#key-0` is the identity
      and update key, `#key-1` the authorship key. It refuses an authorship key
      that is the update key (P5.11).
    - `identityFromLog`: keeps the genesis DID after a move (P5.14).
    - `createWebvhAlias`, `aliasFromLog`.
    - `localWebvhSigner`, `userPathSegment`, `aliasPathSegment`.
  - A Vite app that imports only this entry, `@originals/sdk/originals` and
    `@originals/vh/*` builds with no shims and runs in Chromium. CI checks this
    with `verify:browser-bundle`. The root `@originals/sdk` still reaches
    `fs`, `path` and `fs/promises`.
  - The did:webvh input rules (domain, paths, update keys) moved to
    `did/webvh-rules`. The modules they came from re-export them, so nothing
    changes for callers.
  - `didwebvh-ts` is imported once, statically.
  - `@originals/vh/fetch` loads `node:https` and `node:dns/promises` by a name
    bundlers do not follow. A browser bundle no longer warns that they were
    externalized; they still load only when `safeFetch`'s Node defaults run.

- 1eb52a9: Shared-host saves carry a child Original's parent evidence (P5.24–P5.27,
  P7.1, P14.10; originals-spec #66). Before this a host refused every entry of
  a child Original as incomplete, because the submission carried no parent log.

  - `@originals/sdk`: `Submission.parents` (`[{ did, log }]`, nearest first)
    holds each parent's log through the highest pin, as a package carries it,
    and `identities` adds the parents' signers' DID histories. `submit` fills
    both from the store; `encodeSubmission` sends `parents` only for a child.
    `retrieveHosted` and `loadPublished` read a hosted child's
    `parents/<sha256(did)>/did.jsonl` files and the parents' signers.
  - `@originals/host`: the submit route parses `parents` (at most 8, the
    nesting limit, 8 MiB each; PROVISIONAL) and verifies the entry with the
    parent log it holds or a submitted one that extends it, which it then
    stores. A diverging parent log is refused (`parent_evidence_conflict`), a
    parent the child does not name too (`parent_not_named`). Without the
    parent's log through the pin the entry is refused as incomplete
    (`PARENT_EVIDENCE_MISSING`, `PARENT_VERSION_MISSING`), never accepted; an
    entry relying on an inherited grant the held parent log has revoked is
    refused as historically authorized only (P5.26). An editor named by a
    grant in a hosted parent log may call. The hosted layout gains
    `parents/<64 hex>/did.jsonl`, which an owner's upload may only extend
    (`parent_log_not_extending`). The identity bound rises to 128 to cover
    signer sets and parents' signers.

- 296a969: Signer sets (originals-spec #66, `a2b5013`: P5.19–P5.23, P5.30, D8; owner
  decision of 19 November 2026, reversing S8). An Original can be governed by a
  set of DIDs with a threshold instead of one author. Single-author Originals
  are unchanged, byte for byte. The member names stay PROVISIONAL (P14.5, D4).
  The conformance registry is re-pinned to `a2b5013`, with its 40 new rows
  registered as C12-382 to C12-421.

  - `@originals/vh`: the asset's optional `authors: {threshold, dids}`
    (`checkAuthors`, `ORIGINALS_LIMITS.authors` = 32). An entry's `author` is an
    array of signer references exactly when its asset has `authors`, with one
    proof per signer in the same order. Genesis is signed by every member; an
    author entry by the parent's threshold of the parent's members plus every
    added member; a single-author Original converts when the author and every
    new member sign. A member is never the Original's own did:vh, an alias or
    its anchoring sat. P5.8 holds per identity; P7.9 currency holds by
    threshold, and every signer of an inscribed set entry must pass P9.15 at
    its inscription (P5.23). The derived DID document's `controller` is
    the member array. Builders take `authors` and `sign: EntrySigner[]`;
    `cosignEntry` and `finalizeEntry` collect proofs in any order. The report
    adds `signedBy` and `identityEvidence.authors`; for a set Original the
    single-author `identityEvidence` fields are null.
    `EntryState.author` is now `AuthorRef | AuthorRef[]`: use `authorRefsOf`
    or `signersOf` to read it.
  - `@originals/sdk`: `create({ authors: { threshold, members }, signers })`,
    and `edit`, `deactivate`, `publish`, `anchor` and `reconcile` take a set
    Original's signer references and `signers`. A draft flow for signers who
    are not all present: `prepare*`, `cosign(draft, signer)`, then
    `commitDraft(draft)` (or `finalizeDraft` for a shared host). Each signer is
    shown the entry as itself, with `summary.signers` and `summary.authors`.
    Evidence packages carry every signing member's DID history.
  - `@originals/host`: shared-host saves check every signer of a set entry, and
    a member's account may save.
  - `@originals/code`: code Originals stay single-author until the code profile
    moves onto signer sets (plan 050 §5, step 3): a set Original as a repo or
    branch is refused (`SIGNER_SET_UNSUPPORTED`), never read as one author.

- e5a3e3d: Stop re-hashing resource bytes the store already checked when it stored them.

  - `verifyOriginal` takes `checked(digest) → size | undefined`: held resource
    versions whose bytes were checked against their digest when stored (P4.3)
    and have not changed since. Each such version is reported `verified` when
    that size matches its descriptor and `mismatch` otherwise, exactly as if
    its bytes had been supplied. Supplied bytes and bytes from an anchoring sat
    take precedence and are still hashed.
  - `OriginalsStore.checkedResource?(digest)` is optional. A store may
    implement it only if its bytes cannot change outside it.
    - `MemoryStore` hashes bytes when they are put and reports only those that
      matched. It keeps real copies (also of a Node `Buffer`, whose `slice`
      would share the caller's memory) in private fields and hands out only
      copies, so they never change. A subclass or patch that replaces its
      `getResource` gets no answers unless it implements `checkedResource`
      itself; an answer must cover exactly the bytes `getResource` serves, so a
      wrapper serving other bytes must not forward the wrapped store's.
    - `FileStore` does not implement it: a file can change with no change to
      its size, times or inode (a shared writable mapping), so no cheap check
      proves it unchanged. Its bytes are read and hashed on every verification,
      with native SHA-256.
    - The SDK passes checked sizes to verification instead of reading and
      hashing every stored version on every `get`, `prepareEdit` and `sign`.

  Owner decision, 9 November 2026: bytes checked when stored count as checked.
  Reports are the same as from a store without the capability. Together with
  the native SHA-256 and signature-cache changes, an edit at 100 versions of a
  680 KB resource drops from 1710 ms to 31 ms in Bun, and from 682 ms to 24 ms
  in headless Chromium.

- 0f4790b: Add browser-safe helpers for web apps to `@originals/sdk/originals`.
  Easel, Commission Desk and the landing each wrote their own copies of these.

  - `hostedFetch({ origin?, hosts?, fetch?, cache? })`: a `HostedFetch` over the
    platform's `fetch`. Without `origin` it reads only from the `hosts` the
    caller vouches for (`FETCH_HOST_NOT_ALLOWED`), since a browser cannot check
    what a name resolves to. PROVISIONAL (P8.5): listing a host is the caller
    vouching for it, an exception the spec does not grant yet. `origin` drops
    the URL's host and stands for one fixed upstream host. It refuses as `safeFetch` does: `FETCH_URL`,
    `FETCH_SCHEME`, `FETCH_PRIVATE_ADDRESS` (an IP-literal host that is not
    public, or `localhost`, checked without DNS; P8.5), `FETCH_IP_LITERAL`
    (a public IP-literal host, which P8.5 also refuses), `FETCH_REDIRECT`
    (redirects are never followed), `FETCH_STATUS`, `FETCH_TOO_LARGE`,
    `FETCH_TIMEOUT` (`timeoutMs`, covering headers and body), `FETCH_ABORTED`
    and `FETCH_FAILED`, all `unavailable-bytes`. It sends no credentials and
    skips the HTTP cache. With `origin` (local development) only the URL's
    path and query are set on that origin, which is trusted as given.
  - `httpSharedHost({ sdk, aliasDid, read, send?, submitBase? })`: a
    `SharedHost` for an `@originals/host` instance. Also `encodeSubmission`
    (the submit route's wire format), `readHostAnswer`, `SubmitRefusedError`
    and `siteKeyOf`.
  - `webvhAlias(aliases)` and `aliasSegment(original)`, which returns the
    `o-<scid16>` path segment.
  - `uploadOrder(path)` and `publicationUploads(sdk, did, alias)`.
  - `blockingReasons(reasons)` and `INFORMATIONAL_REASONS`. `not-anchored` is
    informational for a valid, unanchored Original (P7.10).

  `ORIGINALS.md` documents these helpers and the `sync`-on-open pattern for
  apps that keep their own copy beside a shared host.

### Patch Changes

- 874555b: Fixes found while closing section 12 rows:

  - `@originals/vh`: an asset state whose `aliases` list the same DID twice is
    rejected (`STATE_ALIASES`, P14.5; C12-299).
  - `@originals/sdk`: `keySigner` refuses input that is not a well-formed
    Originals entry (P5.11; C12-302): an entry with members other than
    `versionId`, `versionTime`, `parameters` and `state`, or one that already
    carries a proof; a `versionTime` that is not P14.2's; parameters other than
    P14.1 allows, or a null parameter value; and a state with undefined
    members, a malformed author or editor reference, asset or resource
    descriptor, an alias of another DID method, or transitions that do not name
    the resource's version (P14.4–P14.6). Before, it signed such entries.
  - `@originals/sdk`: a did:btco signer's history is read from Bitcoin and is
    never packaged, so a package no longer lists it as a missing item and can
    be complete (P7.1, P14.10; C12-298).

- 2a41ca4: `hostedResourceLimit` (SDK option, and an option of `hostedFiles`) may lower the 64 MiB cap on a resource version that is published or sent to a shared host, never raise it (P8.5, P14.13). The cap tests no longer materialise and hash more than 64 MiB.
- f5de8cd: Hash resource versions with the platform's native SHA-256.

  - `@originals/vh` adds `sha256Async`, `sha256MultihashAsync`,
    `resourceDigestAsync`, `bytesView` (a fresh view over exactly a
    Uint8Array's memory, from any realm, built from its internal slots: no
    own property such as `length`, `byteLength`, `buffer` or `slice` is
    consulted, and nothing is copied) and `snapshotBytes` (a private copy of
    that view). Supplied bytes are size-checked before any copy is made. They use WebCrypto (`crypto.subtle.digest`) for
    inputs of 16 KiB and up, and noble otherwise or where WebCrypto is missing
    or refuses the input. The digest is SHA-256 either way, so every value is
    byte-identical to `resourceDigest`. The bytes are read when it is called:
    an input WebCrypto hashes is copied first, so changing it afterwards does
    not change the digest.
  - `verifyOriginal` checks supplied resource bytes with it (P4.3). Every
    version's bytes are looked up and read before any digest is awaited, and
    everything the report reads from its options alongside them is read before
    it too; the digests are awaited where the aliases already were. Reports are
    unchanged: the same `verified`, `missing` and `mismatch` per version and the
    same reasons. Native hashing adds at most 64 MiB of memory per
    verification, counting each version twice (the private copy and
    WebCrypto's own); past that, versions are hashed with noble from a view,
    without a copy, as before.
  - `@originals/sdk` hashes packaged bytes, imported bytes, pending and
    refused drafts' bytes and `resourceBytes` with it. Each takes a private copy
    of the bytes a store or host hands over when it reads them, at every size,
    hashes that copy and returns, archives or keeps exactly it: a store that
    reuses its buffer afterwards changes neither the answer nor the bytes.
    `prepareCreate` and `prepareEdit` hash the caller's new resource
    synchronously, as before, so they read their input exactly as they did; both
    keep a private copy of the caller's bytes (a real copy, also of a Node
    `Buffer`). `@originals/host` checks shared-save resources with it.

  Contract (owner decision, 10 November 2026): a caller must not change the
  options, inputs or stored buffers it hands to `verifyOriginal` or an SDK
  call until that call settles. A change made while hashing runs may or may
  not be seen. Bytes the SDK archives, keeps or returns are always exactly the
  bytes it hashed.

  With 25 versions of a 680 KB resource, an edit drops from 281 ms to 119 ms
  and `get` from 135 ms to 59 ms (Bun, `packages/sdk/scripts/bench-originals.ts`).

- 037d167: `generateImagePreview` reports `failed` only for the image's own faults. A codec instance that throws, for any reason, is discarded. WASM memory running out, a WASM trap, or any other error is retried on a fresh instance after explicit waits (`PREVIEW_CODEC_RETRY_DELAYS_MS`: 250 ms, 1 s, 4 s; `configurePreviewCodecs({ retryDelaysMs })`). An error counts as the image's only when it recurs identically on a fresh instance. Memory that stays short throws `limit-exceeded` `PREVIEW_RUNTIME_EXHAUSTED`, and errors that differ on every fresh instance throw `PREVIEW_RUNTIME_FAULT`, so no caller silently names no preview. An AVIF is sized from its `meta`/`iprp`/`ipco` `ispe` properties only.
- a0153f0: Compute evidence package CRC-32s three times faster.

  `crc32`, run over every entry when a package is written (`package`) and read
  (`load`, `import`), now processes eight bytes per step (slicing-by-8). The
  values are the same as before, so archives are byte-identical (P14.10) and a
  corrupted entry is still refused (`ARCHIVE_CRC`). For 25 resource versions of
  680 KB, the CRCs drop from 44 ms to 14 ms on each write and each read.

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
- Updated dependencies [f5de8cd]
- Updated dependencies [b021bd3]
- Updated dependencies [1aad0f3]
- Updated dependencies [900ed2a]
- Updated dependencies [ebc6308]
- Updated dependencies [296a969]
- Updated dependencies [e5a3e3d]
  - @originals/vh@0.5.0

## 6.1.0

### Minor Changes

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

## 6.0.0

### Major Changes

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

- Updated dependencies [7aeaf54]
  - @originals/vh@0.4.0

## 5.1.0

### Minor Changes

- 194f7ab: Chain order decides after an unverifiable inscription (P9.15, P9.13; originals-spec #51, merged at master `19d3e82a0`). While an inscription extending the accepted head is unverifiable, a later publication extending that head, or any waiting publication, directly or through others, is ignored as `waiting-for-earlier-unverifiable` with `waitingOn`; each candidate is judged in full first, so one that would be rejected on its own is rejected, and one unverifiable itself is listed in `unverifiable` as well. Once the earlier one verifies it is accepted, or rejected and the next considered. BREAKING: `anchoring.headChange` is `{ previous, current, verified, resolved, unverified, vanished }` and reports any move of the head caused by an inscription's verifiability or a reorganization; the result stays current and carries the notice `head-changed` (a reorganization that drops the retained head is still `authoritative-source-changed`). `RetainedAnchor` keeps `unverifiable` and `accepted` inscription ids. An inscription whose signer version is unverifiable but which fails any check not depending on it is rejected (`VerifyOptions.unauthorized` lets a profile run those checks); a did:vh or did:webvh versionId that is malformed, numbered below 1, past the 1,000-version limit or after a deactivated version is `AUTHOR_VERSION_IMPOSSIBLE`, with or without the signer's history and in the anchoring inscription too, where a version held under another versionId is `AUTHOR_VERSION_NOT_IN_HISTORY`. A did:btco read gap is missing evidence only for entries that depend on it (P5.13). `report.notices` (`head-changed`, `unverifiable-inscriptions`, `publications-waiting`) accompanies a current result (section 7): the CLI's verdict line (`verdictLine`, `noticeLines`) and the landing's anchoring status and panel name each listed inscription, and the writer's `wait-for-evidence` carries `waitingOn` for its own waiting pair.
- 989665c: Signer DID freshness follows the owner decision of 23 Oct 2026 (P7.8, P5.14; originals-spec #51, merged at master `19d3e82a0`): a log establishes freshness only when the DID's own witnesses approve its latest version, and a did:webvh log fetched from a location only if that version's `id` also names the location (a did:vh log or one from an evidence package is judged by its witnesses alone). A log whose latest version names another location is still used, and the SDK also asks there (P5.14). `Freshness` is now `"established" | "not-established" | "stale"` (`"retrieved"` is gone: retrieval alone establishes nothing). `identityEvidence.obtained` and each editor's `obtained` state `{ location, obtainedAt, source, latestVersionId, witnessed }`, `validAsOf.signers[]` carry `location`, and `AuthorVersion.witnessed` is set from the DID log's witness proofs. `describeFreshness(did, evidence)` states in plain words where and when the history was obtained and, unless freshness is established, that the DID may have a newer version (for example one that removes a key) that the verifier has not seen; the `originals verify` text output and the landing's example show it.
- 65d3a8a: After the anchor, an inscription signed by a did:btco whose sat was read in full through it, naming a versionId that is not one of that DID's versions, is `invalid-entry` (`AUTHOR_VERSION_NOT_IN_HISTORY`, P5.13), not `later-inscription-unverifiable`; unverifiable stays for histories that are unavailable or not read through the inscription (P9.15; owner decision, 23 Oct 2026; originals-spec #51, merged at master `19d3e82a0`). The retained anchor lists the inscriptions reported unverifiable (`RetainedAnchor.unverifiable`, kept by both stores); when the head later moves because one of them is resolved, `anchoring.headChange` reports it (see the chain-order changeset for its final shape) with the notice `head-changed`, once, instead of changing the head silently.
- 0dc1980: Evidence manifests follow P14.10 (the ZIP name limit and writer-only header rules as worded in originals-spec #51, merged at master `19d3e82a0`): each missing item has exactly `{ kind: "resource", resource, version, digest, versionId }` or `{ kind: "identity", did, role }` with `role` (`author` | `editor`) required (`MissingItem` makes `role` non-optional; anything else is `EVIDENCE_MANIFEST`). The landing host lists each signer DID history it does not hold as an identity item instead of judging completeness from resources alone. ZIP archive names are limited to 255 UTF-8 bytes (was UTF-16 code units) for reading and writing.
- 1ff1939: Review of the originals-spec #51 work. While an earlier inscription blocks, each later candidate is judged in full: one that would be rejected on its own is rejected, one unverifiable itself is listed in `unverifiable` as well as waiting. A malformed did:vh or did:webvh versionId, or one numbered below 1, is `AUTHOR_VERSION_IMPOSSIBLE`, and the limit and after-deactivation rules apply in the anchoring inscription too. A did:btco gap counts only for a DID that signed an entry depending on it. A head change from an inscription's verifiability keeps the result current and adds the notice `head-changed`; `headChange.vanished` reports blockers a reorganization removed, and the retained anchor keeps accepted inscription ids (`RetainedAnchor.accepted`). `IdentityObtained.movedTo` and `movedLog` report a log whose latest version names another location (than where it was fetched, or for a copy from a package or host, than the identity DID), and the SDK asks there; a host's snapshot is a copy like a package, so the P7.8 location rule does not apply to it and a witnessed one establishes freshness. The evidence reader rejects a non-UTF-8 local-header name as `ARCHIVE_PATH` and an entry with no Unix mode. The CLI verdict line names its notices (`verdictLine`, `noticeLines`), and the landing's anchoring panel lists each unverifiable and waiting inscription.

### Patch Changes

- ae19f3c: Originals asset entries are held to section 14's exact members (P14.1, P14.4, P14.8; P14.8's explicit wording is originals-spec #51, merged at master `19d3e82a0`): parameters are exactly `method` and `scid` at genesis, `{"deactivated": true}` for a deactivation and `{}` otherwise (`PARAMETER_MEMBERS`; `ttl`, `watchers`, `witness: {}`, `deactivated: false` and a repeated `method` were accepted before), and an entry proof has exactly `type`, `cryptosuite`, `verificationMethod`, `proofPurpose` and `proofValue` (`PROOF_MEMBERS`; `created`, `expires`, `id`, `domain`, `challenge`, `nonce`, `previousProof` and `@context` are rejected). did:webvh and did:vh signer logs are unaffected.
- fdb4ea4: Originals asset logs and inscription bodies follow section 14's form (P14.2, P14.3; the reader rules as worded in originals-spec #51, merged at master `19d3e82a0`): `versionTime` must end in `Z` (no `+00:00`) with at most three fractional digits; each line is compact JSON ending in a single LF, so a missing final LF, CRLF or whitespace between tokens is rejected (`LOG_LINE_FORMAT`; an inscription body is `undecodable`); and a number whose exact decimal value as written has magnitude greater than 2^53 − 1 is rejected (`JSON_UNSAFE_NUMBER`; `9007199254740991.4` included, judged on the text), as is any negative zero. did:vh and did:webvh signer and alias logs, and plain VH-Log, are unaffected. `verifyLogText` takes `compactLines`, `compactLineError` is exported, and a specialisation's `versionTime` takes `utc: "Z"`.
- 230855f: The SDK follows originals-spec #51 (merged at master `19d3e82a0`; owner decisions of 23 October 2026), and the repository pins that master: the earliest-entry location asked first for a moved identity, and where a verified log's latest version points (P5.14), `submitted-unobserved` beside `pending-bitcoin-acceptance` (P9.18), a delegated or encoded did:btco inscription judged by its own metadata (P5.13, P14.12), a grant in the author entry that adds the resource (P5.15), and a name counted in UTF-16 code units (P14.5). The conformance registry is re-pinned to the 189-row table, C12-180 to C12-189 added.
- Updated dependencies [194f7ab]
- Updated dependencies [989665c]
- Updated dependencies [65d3a8a]
- Updated dependencies [ae19f3c]
- Updated dependencies [fdb4ea4]
- Updated dependencies [1ff1939]
- Updated dependencies [230855f]
  - @originals/vh@0.3.0

## 5.0.0

### Major Changes

- 1e8e1a5: Delete the CEL 3 asset implementation and every earlier format (plan 011, PR 5). `@originals/cel` is removed from the repository, along with the SDK's `./cel`, `./v3` and `./asset-envelope` subpaths, the `originals-cel` CLI, `LifecycleManager`, `OriginalsAsset`, the migration subsystem and did:cel resolution. The root `OriginalsSDK` is now the Originals Protocol workflow from `@originals/sdk/originals`, and the did:webvh identity operations (`createDIDOriginal`, `updateDIDOriginal`, `verifyDIDSignature`, `prepareDIDDataForSigning`, `createOriginal`, `updateOriginal`) are exported as plain functions. The DID, credential, storage, Bitcoin, provider and crypto utilities stay, with their shared helpers (`StructuredError` from `@originals/vh`, Multikey, encoding, CBOR, satoshi validation, telemetry, `SatSnapshot` and the Bitcoin Core validators) now owned by the SDK. The byte-signer interface is exported as `ByteSigner`. `@originals/auth` calls the identity functions directly; its API is unchanged.
- ac61f88: did:btco resolution follows the did:btco method v0.2.0 (plan 011 PR 9c; owner decision Q15). A did:btco's DID document is its inscription's CBOR metadata, versions follow chain order and deactivation is a `deactivated: true` document; the earlier content-based convention (document as inscription content, a 🔥 marker) is no longer read. `DIDManager` resolves did:btco only through an `ordinalsProvider` with `getSatSnapshot` (RegtestProvider, QuickNodeProvider, OrdMockProvider); a `bitcoinRpcUrl` alone now refuses with `ORD_PROVIDER_REQUIRED`. New `btcoDidInscription` and `btcoDidDeactivationInscription` build v0.2.0 inscriptions. `mode: 'current'` reads a did:btco again, a read whose chain tip moved is unresolvable, and a read of another network fails with `BTCO_NETWORK_MISMATCH`. The internal content-fetch adapters are removed. The resolver uses the Originals verifier's strict did:btco grammar (`parseBtcoDid` agrees with `parseBtcoAlias`), builds the verifier's `SatEvidence` through `satEvidence` (each inscription placed by the sat and network the index reports, the index named by the new `index` option), so an inscription the index reports on another sat or network is not a version, and a placement reported inconsistently is `unresolvable` rather than a stale latest version. `satEvidence` accepts any `clock` with `at`. A delegated or encoded inscription on the DID's sat keeps its own CBOR metadata, which the sat reader reads: it is a version candidate (P5.13, PROVISIONAL), and without metadata it is not a version and does not fail resolution; an inscription whose metadata the sat reader did not read (past its byte budget) makes resolution `unresolvable`, since it could be a newer version.

### Minor Changes

- 596562c: Anchored Originals, verifier side (plan 011 PR 9a; plan 012). Asset states may list one did:btco alias: the anchoring entry, after which the sat never changes. `verifyOriginal` takes Bitcoin evidence (`SatEvidence`) and assembles the log from the anchoring sat: the anchoring inscription carries the whole log through the anchoring entry and every later one a single entry (P9.17), so `log` is optional with `bitcoin` and a copy is only compared; placement comes from each index's report, compared across indexes (P9.10, P9.11); the anchor, conflicting anchors and changes of anchor (P9.16), accepted, ignored and disputed inscriptions, author checks at inscription time (P9.15), and a provisional ownership report naming the indexes used. After anchoring no did:webvh alias may be added, replaced or re-added. The SDK adds `anchor`, a reorg-aware `InscriptionClock` (batched header reads, a `ClockStore` for restarts with `fileClockStore` in `@originals/sdk/originals/fs`, request budgets and cancellation), `satEvidence` (one read per named `index`), stores that retain the reported anchor, and Bitcoin evidence for `get` and `load`; the sat reader records block timestamps. The sat reader no longer fails on an inscription the sat's holder can add: a delegated or encoded one is reported observed but unsupported, a body past the byte budget observed but unread (`SatInscription.unsupported`; the verifier ignores or rejects it with a reason, P9.12, P9.14), and its request budget scales with the inscriptions listed (`SatSnapshotBudget.maxListedInscriptions`, `maxContentBytes`; past `maxInscriptions` bodies, later inscriptions are observed but unread); its errors carry a section 6 category. `InscriptionClock` refuses a block it holds once the chain has orphaned it, re-reads the parent of a block given without `prev`, and requires `prev` from a batched source (`BLOCK_PARENT_REQUIRED`).
- 74fb2de: Writing anchored Originals to Bitcoin (plan 011 PR 10; plan 012), in the new `@originals/sdk/originals/bitcoin` entry. `prepareEntryInscription` inscribes an Original's head entry on its anchoring sat through the sat inscription builder (the first funding UTXO must hold the sat, so only its holder can extend the Original, and the head must be the next entry Bitcoin can accept); `submitPreparedInscriptionOnSat` and `resumeInscriptionOnSat` give durable submission and same-pair retries; `readAnchored` reads the sat back, refusing a read of another network, so the published boundary is what Bitcoin shows, never pending intent. Committed entries Bitcoin does not show yet are caught up in order: `nextPendingEntry` compares the committed local head with the accepted Bitcoin head and lists the entries between them; `prepareEntryInscription` prepares the next of them by default, inscribing the stored signed line verbatim (an explicit `versionId` that is not next is `HEAD_NOT_NEXT`, and a caught-up Original is `NOTHING_TO_INSCRIBE`); and `catchUp` re-reads Bitcoin and the recorded pairs to return one step (`prepare`, `resume`, `wait-for-confirmation` or `done`), so a pending publication is resumed or waited on rather than prepared twice, an entry Bitcoin already accepted is never inscribed again, and each accepted entry lands in a later block. Verified end to end on Bitcoin Core 31.1 and ord 0.29.0 regtest. `catchUp` no longer needs `recoveryIds` when the recovery store can `list()` its records (the optional new `InscriptionRecoveryStore.list`); `fileRecoveryStore(dir)` in `@originals/sdk/originals/fs` is a durable one, one atomically written file per pair, and the regtest restart journey kills a writer between commit and reveal and resumes the identical pair from it in a fresh process (#975). Anchoring follows spec `a432aa67` (P9.17, P9.18): until Bitcoin shows the anchor, the inscription is the whole stored log from genesis through the anchoring entry (exact stored lines; `pair.carries`), then one entry per inscription; a body over 350,000 bytes is refused (`ANCHORING_LOG_TOO_LARGE`, also by `sdk.anchor` before committing; `INSCRIPTION_TOO_LARGE`). Before building a pair the writer verifies the stored log through the entry and every signer's identity evidence, author and editors (`ANCHORING_NOT_VERIFIED`, `ENTRY_NOT_VERIFIED`), and returns `offChain`: the resource bytes and did:vh/did:webvh signer DID histories Bitcoin will not hold. `readAnchored`, `nextPendingEntry` and `catchUp` label a broadcast anchor `publication: "pending-bitcoin-acceptance"` until Bitcoin shows it (pass `recoveryStore` to `readAnchored`). Every read names its index (`index`, now required). `transferHandoff` exports, for the recipient of the anchoring sat, the evidence the sender holds, and `verifyHandoff` checks it against the sat. Editor entries are inscribed like author entries. `OriginalsSDK.committedLog(did)` returns the stored log, unverified. Recovery is checked as strictly as preparation: `catchUp` verifies the log through the entry again before saying `resume` (P9.18) and otherwise returns `refused` (nothing sent; `commit` says how far the pair got and `ifRevealed` whether Bitcoin would ignore its reveal), and `resumeEntryInscription` resumes only the pair `catchUp` chose. A pair can still land only while the sat read shows the sat in its funding input or its own outputs, before the anchor is accepted as after; among several the one furthest along wins, then the lowest recovery id. `pending-bitcoin-acceptance` now requires the pair to be observed (confirmed, or in the node's mempool via the new optional `inMempool` on `getTransactionStatus`, reported by `RegtestProvider` and, for mempool entries, `QuickNodeProvider`); a pair submitted but not observed is `submitted-unobserved`. A broadcast pair the node reports in neither its mempool nor the chain is resumed as the same pair; indexes that disagree (`unverified`) give `wait-for-bitcoin`, never a second anchor. Each recovery record is validated (its declared txids must match its bytes) and a damaged one is skipped and listed in `recoveryIssues`, never blocking other Originals. `prepareEntryInscription` takes the recovery store and refuses `PAIR_IN_FLIGHT` while a pair for the same entry can still land, unless `replaces` names it (P9.6); `replaces` from `catchUp` lists only inscriptions Bitcoin ignored for good, not ones unconfirmed or disputed. Second review: reads take further independent indexes (`indexes: [{ provider, index }]`, P9.10), compared so that a disagreement is `unverified` and `catchUp` waits for Bitcoin; `prepareEntryInscription` requires `recoveryStore` (pass `null` to skip the in-flight guard deliberately; the result says `inFlightGuard`); the new `submitEntryInscription` re-checks that the entry is still next, that no other pair can land and that the log verifies through it before the first broadcast (P9.18). `submitPreparedInscriptionOnSat` and `resumeInscriptionOnSat`, re-exported here, are the unchecked low-level calls: they broadcast stored bytes without any Originals check; prefer `submitEntryInscription` and `resumeEntryInscription`. `transferHandoff(sdk, did, options)` runs through the head Bitcoin accepts by default (`{ through: "committed" }` or `{ checkpoint }` otherwise), and `verifyHandoff` takes the sat the recipient received (`expectedSat`) and refuses a package for another (`HANDOFF_SAT_MISMATCH`). `submitted-unobserved` is PROVISIONAL, stricter than P9.18's single pending label. Third review: one disagreement guard covers every step that can broadcast: `catchUp` says `wait-for-bitcoin` (now with `holders`, the outputs the indexes name when they disagree on the sat's holder) before looking at any recorded pair, so a pair the sat may have left is never labelled `resume`, and `prepareEntryInscription` and `submitEntryInscription` refuse `INDEXES_DISAGREE` (P9.10). `submitEntryInscription` refuses a pair whose funding input no longer holds the sat (`SAT_MOVED`; `SAT_HOLDER_UNKNOWN` when neither the sat read nor the funding output shows it) and honours the `replaces` the pair was prepared with (`pair.replaces`). `transferHandoff` called without options refuses `SAT_READ_REQUIRED` instead of throwing a TypeError.
- c008e66: did:btco author DIDs (plan 011 PR 9b; P5.13, did:btco method v0.2.0; spec a432). `AuthorDidEvidence` may carry Bitcoin reads of the DID's sat (one per index) instead of a log; versions are inscriptions the index places on the DID's sat number and network whose strict CBOR metadata is the DID document, in chain order, with terminal deactivation; a disputed placement stops the history with `AUTHOR_PLACEMENT_DISPUTED`. For an anchored Original, the did:btco version an entry names must precede the inscription carrying it (or the anchoring inscription, for an entry before the anchor), else `author-version-not-yet-in-effect`; the state is the latest version before the inscription, and the key must hold at both. An Original cannot anchor to its author's own sat, and entries may not name an older author version. Adds `encodeCbor`/`decodeCbor`, `ChainPosition`, `checkBeforeAnchor`; `SatInscription`, `SatEvidence`, `chainOrder` and `readSat` move to the did:btco module (still exported). Packages list a did:btco author as missing identity evidence.
- 6317ece: Editors (Originals spec P5.15–P5.18, a432aa6). The author grants editors in the asset state (`editors: [{ did, name, metadata, resources }]`, PROVISIONAL names) and grants, narrows or revokes them with author entries; an editor signs its own entries with its own DID through `sdk.edit(did, { parent, editor, signer, ... })`, checked against the grant in the parent's state, with the parent's author reference, empty parameters and only the content the grant allows. Only author entries change grants, aliases, lifecycle or parameters, or create, anchor or deactivate. Reports list each editor's identity evidence and freshness in `identityEvidence.editors`; P7.9 and per-signer version order apply to editor keys. Evidence packages carry every signer's DID history (`missing` identity items gain `role`). New error category `outside-grant`. Signing requests name the signer (`summary.signer`) and carry `display` text from the new `describeEntry`; `keySigner` gains `confirm` and refuses summaries that misstate the entry. `EditInput.author` is optional for editor edits. `ORIGINALS_LIMITS.editors` caps grants.
- c68fac7: Author DID rotation, freshness and forks (plan 011, PR 6). `verifyOriginal` accepts other copies of the asset log and the retained versionIds for the Original and its author DIDs, and reports `assetFreshness`, a stale author DID history, an unresolved `fork` and the versionIds to `retain` (P7.6, P7.8, P6.6). The SDK store retains the highest verified versionIds and keeps diverging branches, so older prefixes are stale and forks stay visible and non-current until anchoring (owner decision Q5). Import no longer replaces stored author evidence with an older history. `OriginalsStore` gains `getRetained`, `putRetained`, `putBranch` and `getBranches`.
- 11bb93f: Hosted publication (plan 011, PR 7b). Asset states may list one did:webvh alias, confirmed only in both directions (P3.6); `verifyOriginal` reports `aliases`, and `verifyOriginalByAlias` resolves through one. New `@originals/vh/fetch` retrieves files SSRF-safely (HTTPS only, no redirects, public addresses only, size and time caps). The SDK adds `publish`, `hostedFiles`, the public reader `loadPublished` (exact-snapshot verification, P9.1) and `servingHeaders` (P9.7).
- 08913a8: Content availability and signer identity continuity (Originals spec a432aa6). Missing resource bytes, current or historical, no longer fail verification: they are reported as unavailable content in `resources` and `current` excludes them; supplied bytes that fail their digest still fail (P7.3, P7.4, P9.18). `loadPublished().verified` and the `originals verify` command follow. A did:webvh author that moves under did:webvh portability keeps its genesis DID as its identity (P5.14): author binding checks the verification method against the DID document `id` at the named version, histories must verify from the identity DID's genesis with the same SCID, and `alsoKnownAs`, another SCID, redirects or a method change never count. The SDK's new `identityFetch` option retrieves a moved identity's log from the location in the latest entry's verification method (no redirects); identity freshness gains the PROVISIONAL value `retrieved`, and `AuthorDidEvidence` gains `retrievedFrom`.
- 3f9a365: An Original may have up to 256 resources at any one time, up from 64 (`ORIGINALS_LIMITS.resources`; P14.13, owner decision of 21 October 2026 in spec PR #50 (open)). The other limits are unchanged and, like it, no longer provisional.
- 47752a0: Anchored Originals check each did:vh or did:webvh signer against the newest version of its DID the verifier knows of (originals-spec #47, merged at master 1039c471c; P7.8, P9.15). An entry inscribed after that version is checked against it, not reported as incomplete identity evidence; an entry before or at the anchor naming a version with no verified copy is incomplete identity evidence; after the anchor it is reported in `anchoring.unverifiable` (`later-inscription-unverifiable`) and never downgrades the accepted head (P9.12), or is `invalid-entry` (`AUTHOR_VERSION_NOT_IN_HISTORY`) when it names a verified version number under another id. `assetFreshness.status` is `anchored` for a log Bitcoin decided, and `validAsOf.signers` states each version relied on with `obtainedAt` and `source`. The SDK uses the newest of a package's or host's, configured and stored signer evidence, compared by verified versionIds; evidence that diverges is an identity fork. Anchoring does not require did:btco signers.
- e900d43: The author can add and remove resources (originals-spec #49, master 1039c471c; P4.1, P4.4, P5.15, P5.16, P14.4, P14.5). `edit` adds a resource for a new id (with its `mediaType`), appended after the existing ones at version 1, and removes resources with `remove: [id]` while one remains; `prepareUpdateOriginal` takes the same `resources` and `remove`, and `usedResourceIds`. An editor entry never adds or removes a resource (`outside-grant`, `EDITOR_AUTHOR_ONLY`). A resourceID is never used again in an Original, even after removal (`invalid-evidence`, `STATE_RESOURCE_REUSED`); a removed resource must leave every grant (`STATE_EDITORS`). Transitions give `from: null` for an added resource and `to: null` for a removed one, the resulting resources first and then the removed ones in their previous order. A removed resource's earlier versions stay in reports, packages and hosted snapshots. The signer display names additions and removals. `STATE_RESOURCE_SET` now means only a reordering, an empty resource set or a removal of an unknown id. BREAKING (types): `Transition.to` is `string | null`; `EntryContext` (the VH-Log engine's specialisation context) carries `history`.
- dcee1fc: Signer DID evidence is chosen by verified versionIds, never by bytes: of a package's or host's, the configured and the stored evidence, the one with the newest verified version is used, and its versionId is compared against as retained; evidence that diverges is an identity fork (AUTHOR_DID_FORK, incomplete identity evidence) (P7.8, P7.9; originals-spec #47). Entry size is the UTF-8 byte length of the stored line on every path: `verifyLog` takes the stored sizes (`lineBytes`) and entries parsed with `parseLog` carry theirs; an entry with no stored line is measured as its JCS line (P14.13; PROVISIONAL, section 14). `publish`, `hostedFiles` and a shared-host `submit` refuse a resource larger than the 64 MiB fetch cap with `limit-exceeded` `RESOURCE_OVER_FETCH_LIMIT` naming it; `assertHostable` is exported (P8.5, P14.13).
- cef01ce: Add `@originals/sdk/originals`, the Originals Protocol local workflow (plan 011, PR 4). It provides create (or an unsigned draft), edit with an explicit parent, deactivate, commit with identical-retry detection, ZIP evidence packages with load and import, a durable `FileStore` (`@originals/sdk/originals/fs`), the `keySigner` contract, and an `originals` CLI that verifies packages offline. `@originals/vh` gains unsigned `prepare*` builders. `@originals/vh` becomes a public package (owner decision Q11).
- 840d011: Shared-host saves (P6.7, P6.8). The SDK adds `sign` (a verified candidate against the exact parent, not yet history), `submit` (send it to a `SharedHost`; commit locally only once the host accepts or already accepted it), `refused`, `sync` and `reconcile`. A stale-parent refusal keeps the draft and the signed candidate, labelled `refused`, beside the log; the SDK never commits, packages, publishes or submits it again, and `reconcile` has the caller's signer sign the caller's reconciled change against the host's verified new head. Stores add `putRefused`/`getRefused`/`dropRefused`; `retrieveHosted` reads a hosted snapshot unverified for a host's `accepted`.

  The landing host adds `POST /api/originals/submit/<site key>`: byte-identical retries return their checkpoint and the current head, otherwise only an entry extending the accepted head and verifying under the profile is accepted, in one serialized compare-and-replace per Original, with bytes stored before the head is published. A stale parent is a 409 naming the head. The signed entry authorizes the change; the caller must be the namespace owner or an account whose landing did:webvh the head state names as author or granted editor, and any other caller gets a 403 before its body is read (owner decision of 22 October 2026; P5.15). A hosted asset log can no longer be replaced by one that does not extend it. The engine saves published Originals through the host (still behind `hostedPublication`, off).

- 1832877: Unanchored Originals are never current (Originals spec master 051049d8b, originals-spec #46; P7.9, P7.10, P6.5). BREAKING: `verifyOriginal` no longer takes `freshness`, `Freshness` loses `asserted`, and `current` is always false for an Original that is not anchored, with `not-anchored` first in `reasons`. Reports gain `validAsOf` (`{ checkpoint, signers: [{ did, role, versionId, obtainedAt, source }] }`, null when the checkpoint does not verify or the Original is forked) and `historicallyAuthorizedOnly` (each entry whose key the signer's latest DID state no longer lists, by a deactivated editor DID, or after the author DID's deactivation; reason `historically-authorized-only`), which replace the `head-key-not-in-latest-*`, `editor-did-deactivated` and `*-freshness-not-established` reasons. `AuthorDidEvidence` gains `obtainedAt` and `source`, which the SDK stamps for evidence it obtains. The SDK drops its `freshness` option, `OriginalView` gains `validAsOf`, and `originals verify` drops `--freshness` and prints what the result is valid as of. A grant naming the Original's own did:vh or one of its aliases is rejected (P5.15). The landing's shared-host submit route refuses an entry that is historically authorized only (`422 entry_historically_authorized_only`) instead of one that would not be current.
- d018a77: Wire format per section 14 of the Originals spec (originals-spec #48, merged at master 1039c471c; PROVISIONAL). BREAKING: evidence packages and hosted snapshots keep signer DID histories under `signers/<hex sha256 of the DID>/` (`signerPath`, replacing `authorPath`) and carry no `asset/did-witness.json`, since asset logs have no witnesses (P9.8); the old `authors/` directory and an asset witness file are rejected (`EVIDENCE_LAYOUT`), with no legacy reading. `verifyOriginal` drops `witnessFile`, `EvidenceContents` drops `witness` and `StoredOriginal`/`CommitUpdate` drop `witness`. An entry's size is the UTF-8 byte length of its stored line without the line feed, at most 65,536 (P7.7, P14.13), in the log engine, the hosted retrieval plan and SDK commits, which fail with `limit-exceeded`. Hosted retrieval caps one resource at 64 MiB (`FETCH_LIMITS.maxResourceBytes`, `RetrievalLimits.maxResourceBytes`, P8.5), separately from the 16 MiB log-file cap. The landing's hosted layout follows, and the First Light example package is regenerated.
- 902db9a: The Bitcoin writer treats an inscription it cannot verify for want of the signer DID version it names (`later-inscription-unverifiable`) as not settled (P9.12, P9.15, P5.6): `catchUp` returns the new step `wait-for-evidence` (with `signer` and `signerVersionId`) instead of preparing a replacement for it, and preparing another pair for that entry is refused as `PAIR_IN_FLIGHT` unless `replaces` names it (P9.6). With the evidence supplied, the same inscription is accepted.

### Patch Changes

- f17156d: Add the landing's Originals anchoring and reinscription flow behind the disabled bitcoinAnchoring flag, with browser-authorized signing and durable retry. Make the SDK Bitcoin writer entry point browser safe, and patch vulnerable tooling dependencies.
- 135154b: The Bitcoin values are decided (owner decisions of 21 October 2026; spec PR #50 (open); P9.5, P9.10, P9.17, P14.12): an inscription counts at one confirmation on every network, mainnet included, with its depth reported; the media type `application/vnd.originals.vh+jsonl`, the 350,000-byte inscription body limit and the did:btco network prefixes `sig:`, `test:` and `reg:` are no longer provisional. The did:btco method does not yet define the prefixes; they are proposed upstream as decentralized-identity/labs-ordinals-plus#4. No behaviour changes.
- 75bbca5: Restore saved Originals and local drafts after refresh through an account-scoped library, verified evidence import/export and safe resumption of uncertain Bitcoin submissions. Keep hosted evidence privately discoverable without publication gates, and prevent optional retrieval timeouts from swallowing the whole-operation deadline.
- bfdd489: `commit` (and so `edit`, `deactivate` and `publish`) called without a usable signer now fails with an `OriginalsError` (`unauthorized-key`, `SIGNER_REQUIRED`) instead of a `TypeError`, and writes nothing. Found by the local release acceptance run (#976): an imported Original edited with no author key.
- Updated dependencies [a861a1c]
- Updated dependencies [135154b]
- Updated dependencies [596562c]
- Updated dependencies [c008e66]
- Updated dependencies [6317ece]
- Updated dependencies [c68fac7]
- Updated dependencies [11bb93f]
- Updated dependencies [08913a8]
- Updated dependencies [3f9a365]
- Updated dependencies [47752a0]
- Updated dependencies [216d6d0]
- Updated dependencies [a4a7283]
- Updated dependencies [e900d43]
- Updated dependencies [dcee1fc]
- Updated dependencies [cef01ce]
- Updated dependencies [1832877]
- Updated dependencies [7001d2a]
- Updated dependencies [f8e0e29]
- Updated dependencies [944bb5a]
- Updated dependencies [d018a77]
- Updated dependencies [b6f785d]
  - @originals/vh@0.2.0

## 4.0.0

### Major Changes

- 335abad: **BREAKING (security): legacy `data.did` genesis events now bind authority to the create-event signer.** `verifyEventLog`'s legacy compatibility path — a genesis event that embeds the asset DID directly in `data.did`, rather than deriving it from `data.controller` — trusted the create event's signer on first use whenever `data.did` named a non-self-certifying DID (`did:webvh`, `did:web`, an old-scheme `did:cel` string, ...). Because `expectedDid` matching on that path is plain string equality against the embedded `data.did`, a forger could copy any victim's `data.did` into a freshly self-signed genesis and produce a log that "backs" the victim's identifier under the attacker's own key.

  Legacy `data.did` now binds exactly like `data.controller` already does: a self-certifying `data.did` (`did:key`) requires the create event's signing key to be embedded in it; a non-self-certifying `data.did` requires the create proof's `verificationMethod` to name that exact DID, with the configured resolver vouching for the signing key. There is no trust-on-first-use fallback left on this path. A genesis that carries both a legacy `data.did` and a `data.controller` is now rejected outright as an ambiguous shape.

  **Pre-existing legacy logs whose genesis names a non-self-certifying `data.did` that the create-event key does not (and cannot, via a resolver) authenticate no longer verify.** Logs whose `data.did` is self-certifying (`did:key`), or whose create proof's `verificationMethod` genuinely names the declared `data.did` under a working resolver, are unaffected. `DIDManager.resolveDID`/`resolveDidCel` inherit the fix — they delegate to `verifyEventLog`.

- 5ca171e: Name Originals with `did:cel:<SCID>` derived from the SHA-256 genesis
  commitment. Continue reading the interim `ni:` identity spelling. `asset.id` and `state.assetId`
  use this identity; newly serialized asset envelopes use version 4 and `assetId`.
  Retain strict reading of version-3 envelopes and the former application-specific
  `did:cel` alias, without changing signed history, hosted paths or inscriptions.
  The CEL wire format remains version 3. See the SDK 4 migration guide.
- 335469a: Use `did:cel:<SCID>` as the public Originals history identifier. Keep the
  placeholder-derived genesis SCID, signing, and event-link hashes unchanged.
  Read existing `ni:` IDs in version-4 envelopes and signed migration/WebVH
  bindings, normalizing the public ID without rewriting signed data. Version-3
  envelopes retain their did-only contract. Envelope fields and versions do not
  change, and removed legacy API names are not restored.

  The landing app also discovers retained ni-keyed publication records and restores
  ni-keyed anonymous authorship backups using their original authenticated-data
  binding. Existing ciphertext and signed artifacts are not rewritten.

- d813344: Expose `resourceAvailability` on an accepted `resolveAssetFromSat`/`AssetResolution`
  result: a per-historical-resource-version `"bitcoin-inline" | "referenced"` label
  naming whether that version's bytes are recoverable from the accepted Bitcoin
  inscriptions alone, or depend on a separate off-chain host. Each Bitcoin publication selects one resource body to inline; resources with a
  matching media type and digest may share those bytes. A multi-resource asset commonly has
  both labels at once; `"referenced"` is the expected, by-design state for the rest,
  not a defect.

  The core sat result also reports current-resource availability. Both layers use the same media-type/digest matching rule and shared record shape; historical versions remain explicit at the SDK level.

  The new required fields on exported resolution results can affect callers constructing result literals.

- 8f02af6: **`credentialStatus` arrays no longer bypass revocation/status checking** (#592).

  VCDM 2.0 permits `credentialStatus` to be a single object or an array of them. Every status-checking path — `Verifier.checkCredentialStatus` / `verifyCredential`, the multi-sig verification path (both in `Verifier` and `MultiSigManager`), and `CredentialManager.verifyCredentialWithStatus` — read it as a singleton (`(vc.credentialStatus as BitstringStatusListEntry)?.type`), so an array-shaped value read `.type` as `undefined` and skipped status checking entirely, including the existing fail-closed "no resolver configured" branch. A credential whose `credentialStatus` was wrapped in a one-element array verified as not-revoked regardless of its actual status.

  - Added `credentialStatusEntries()` (`packages/sdk/src/vc/credentialStatus.ts`), the single normalization helper every status-checking path now reads `credentialStatus` through instead of casting it to a singleton.
  - Every declared entry is evaluated, not just the first: a mix of a clean entry and a revoked/unsupported one still fails the credential.
  - An entry whose `type` is not `BitstringStatusListEntry` now fails closed with an explicit "unsupported credentialStatus type" error instead of being silently ignored — previously true for a singleton unsupported type too, not only for arrays.
  - `CredentialManager`'s revoke/suspend/check-status management methods (which take one caller-supplied status list) now require the credential to declare exactly one `credentialStatus` entry, rejecting an array rather than guessing which entry to act on.
  - A malformed array element (not an object, or with no string `type`) now fails the credential closed with an explicit "malformed credentialStatus entry" error instead of risking an unhandled `TypeError`.
  - `CredentialManager.verifyCredentialWithStatus`'s `statusListCredential` parameter now also accepts an array, so entries that reference different status lists (e.g. separate revocation and suspension lists) can each be matched to the list they actually name and verified in one call; single-credential callers are unaffected.

  `VerifiableCredential.credentialStatus` is now typed `CredentialStatus | CredentialStatus[]`. Breaking because a credential that previously verified only because its declared status was unreachable through the old singleton cast — array-shaped, or a singleton of an unsupported type — no longer verifies.

- bc129c7: **Verifier proof-purpose authorization no longer confuses verification methods that merely share a URL fragment** (#593, audit finding H05).

  `Verifier.checkProofPurpose` (used by `verifyCredential` and `verifyPresentation`, and by `CredentialManager`'s Data Integrity path) checked whether a proof's `verificationMethod` was listed under the DID document's `assertionMethod`/`authentication` relationship by comparing URL **fragments only**. A relationship entry naming a completely different, foreign DID — e.g. `did:example:other#key-1` — could authorize an unrelated proof key `did:example:issuer#key-1` purely because the fragments matched.

  - Relationship entries are now resolved to a complete DID URL the same way DID Core resolves relative references (`#key-1` → `${didDocument.id}#key-1`; an already-absolute entry is used as-is), then compared as full DID URLs. A foreign absolute entry sharing only a fragment no longer authorizes an unrelated key.
  - When the verification method's DID document fails to resolve, authorization now fails closed instead of silently reporting `verified: true` — for every DID method except the self-certifying `did:key`, which publishes no separate relationship document by design and continues to rely on the controller binding and signature check that already run.

  Credentials/presentations relying on the old fragment-only match to pass — including any relying on an unresolvable non-`did:key` relationship document silently succeeding — may now fail verification, as intended.

- 46337ab: New genesis events carry a self-certifying history identifier in `previousEvent`.
  Derive the SCID from the full JCS genesis template with that position set to
  `"{SCID}"`, using CEL's existing SHA-256 multihash and base64url multibase.
  Verify it independently before accepting the genesis. The `did:cel:` asset ID wraps
  this commitment; subsequent event links still hash the final published event.
  Historical signed genesis events without `previousEvent` retain their identities.

  `signEvent` now fills an absent or placeholder genesis `previousEvent` before
  signing. Callers must use the returned event when hashing or checking proofs,
  and derive history identity with `deriveAssetId` instead of `eventDigest`.
  `deriveScid` and `verifyScid` are available from the CEL profile exports.

- 077de93: **BBS+ selective disclosure (`bbs-2023`) is parked and disabled end to end** (#591).

  A holder could derive a BBS proof that hid `validUntil` and `credentialStatus`, and the verifier read the missing fields as "no policy" and returned `verified: true` for an expired, status-bearing credential. Closing that needs a mandatory-disclosure profile enforced at issuance, and credentials already issued with permissive pointers cannot be repaired by changing issuance. Rather than ship a verifier that guesses which disclosures a proof was allowed to omit, the suite is removed.

  - `DataIntegrityProofManager.createProof` throws `Cryptosuite bbs-2023 is disabled` and `verifyProof` returns `verified: false` with that error for any `bbs-2023` proof, base or derived. `Verifier.verifyCredential` and `CredentialManager.verifyCredential` inherit the rejection, so no previously issued BBS credential verifies.
  - **Removed:** `BBSCryptosuiteManager`, `BBSCryptosuiteUtils`, `BBSProofOptions`, `BBSDeriveOptions`, `BBSVerifyOptions`, `SelectiveDisclosureOptions`, `DerivedProofResult`, `CredentialManager.prepareSelectiveDisclosure`, `CredentialManager.deriveSelectiveProof`, the `mandatoryPointers` / `publicKey` fields of `ProofOptions`, and the `expectedChallenge` / `expectedDomain` / `expectedPresentationHeader` / `expectedController` options of `Verifier.verifyCredential`, which only the BBS suite honoured. `Verifier.verifyPresentation` keeps its own `expectedChallenge` / `expectedDomain` checks.
  - **Removed dependency:** `@digitalbazaar/bbs-signatures`. `Bls12381G2Signer` and the `Bls12381G2` multikey codec stay; they are generic key utilities.

  `eddsa-rdfc-2022` is the only credential cryptosuite. The code is retained in git history for when a disclosure profile exists.

- 60443e3: **Data Integrity proof-chain options are no longer silently ignored** (#604).

  `ProofOptions.previousProof` and a multi-proof array were accepted by the public Data Integrity API but never actually checked as a chain: `EdDSACryptosuiteManager` dropped `previousProof` when creating a proof, and `Verifier.verifyCredential`/`verifyPresentation` verified only `proof[0]` of an array while implying the whole credential/presentation was checked. A caller could believe a chained or multi-proof approval was verified when only a single, independent signature was.

  - `DataIntegrityProofManager.createProof` now throws `ProofOptions.previousProof is not supported` instead of silently dropping it.
  - `Verifier.verifyCredential` and `verifyPresentation` now return `verified: false` for a credential/presentation with more than one proof, directing callers to `verifyCredentialMultiSig()` (which has its own threshold policy, not proof chaining) instead of silently checking only the first proof.
  - `Verifier.verifyCredential` and `verifyPresentation` now return `verified: false` when the selected proof declares `previousProof`, since no code verifies that dependency.
  - `EdDSACryptosuiteManager.createProofConfiguration` now honors a caller-supplied `created` timestamp instead of always overwriting it with the current time.

  Callers that never supplied `previousProof` or multi-proof arrays to the ordinary single-proof verification API are unaffected.

- 29290f7: Remove `deriveDid`, `AssetState.didCel` and the deprecated `expectedDid`
  verification option from the CEL 2 / SDK 4 asset identity surface; use
  `deriveAssetId`, `state.assetId`/`state.aliases` and `expectedAssetId` instead.
  Rename `parseAssetDid` to `parseAssetAlias`, and its result's discriminator
  from `method` to `layer` (`'cel' | 'webvh' | 'btco'`), since the `cel` layer
  is not a claim that Originals implements a DID method. Old SDK 3 envelope
  reading, signed history, hosted paths and inscriptions are unchanged.
- 75f31c2: Expose required `chainEvidence: { assurance, source? }` metadata on sat results and
  DID/publication metadata. Core JSON input and ordinary providers stay
  `provider-asserted`; failures before a snapshot is obtained report `unavailable`.

  The default SDK accepts an application-selected `chainValidator`. The exported
  `createBitcoinCoreChainValidator` checks chain tips, active block hashes, and
  ordered transactions against a separately trusted Core endpoint with explicit
  RPC credentials and bounded requests, bytes, and elapsed time. Successful checks
  earn `node-validated`; configured validation failures fail closed. Detached
  snapshots prevent asynchronous mutation from changing the view being resolved.

  These labels never establish complete Ordinals enumeration, sat trajectory,
  ownership or inscription content bindings. Issue #594 remains open. Required
  result fields are a breaking type change for callers constructing result literals.

- 810ec9a: **Ordinary credential verification no longer silently skips revocation checking** (#600).

  `CredentialManager.verifyCredential` hardcoded `checkStatus: false`, and `UnifiedVerifier`'s credential branch did the same — a credential that declared a `credentialStatus` verified as `true` on signature alone, with no way for a caller to tell that revocation was never evaluated. Similarly, `UnifiedVerifier`'s event-log branch never reported whether btco head-freshness actually ran.

  - `CredentialManager.verifyCredential` is now safe by default: when the credential declares a `credentialStatus`, it is checked via the new `CredentialManager.statusListResolver` (settable on the instance); with no resolver configured, a credential that declares a status entry now fails closed instead of silently passing.
  - The previous signature-only behavior is now an explicitly-named entry point, `CredentialManager.verifyCredentialSignature` — for offline/proof-only verification, or internal reuse (checking a status list credential's own signature) where recursing into status checking would be redundant or incorrect.
  - `UnifiedVerifier.verify()` now returns an `assurance` field (`{ signature, status, freshness }`, each `'checked' | 'failed' | 'unknown'`) alongside `verified`, so a caller can tell "checked and passed" apart from "not checked at all" instead of reading a bare boolean. A new `UnifiedVerifierOptions.statusListResolver` lets the credential branch actually check status; a new `signatureOnly` option explicitly opts out of status/freshness checking (reported `unknown`, never silently `checked`) rather than that being the unnamed default.

  Breaking because `CredentialManager.verifyCredential` and `UnifiedVerifier.verify()` on a credential that declares `credentialStatus` no longer verify on signature alone — configure `statusListResolver`, or use the explicitly-named signature-only entry point if that's genuinely what's wanted.

### Minor Changes

- 42cad62: Add a portable `checkpoint`/`freshness` contract to CEL 3 `verifyHistory`, addressing #607.

  `verifyHistory`'s existing `prefix` option only authenticates continuation within
  one verifier instance (a `WeakSet`-tracked object), so it cannot detect rollback
  or a diverging continuation once history crosses a process boundary — for
  example, a private (non-Bitcoin-anchored) CEL a holder re-presents after time
  has passed. `checkpointFromHistory(history)` now extracts a portable, JSON-safe
  `{ assetId, head, entryCount }` claim a caller can persist or hand to a
  different verifier. Passing it back as `verifyHistory(log, { checkpoint })`
  independently confirms the presented history equals or extends that checkpoint
  — never trusting the checkpoint's own say-so — and fails closed
  (`CEL_CHECKPOINT_ASSET`, `CEL_CHECKPOINT_ROLLBACK`, `CEL_CHECKPOINT_FORK`) on a
  wrong asset, rollback, or fork/equivocation.

  `VerifiedHistory` gains a `freshness` field (`"unknown" | "checkpoint-consistent"
| "externally-anchored"`), reported separately from signature-chain
  authentication. It is `"unknown"` whenever no checkpoint is supplied, so a
  first-time verifier's result still never implies it has seen the latest state.
  `"externally-anchored"` is reserved for future witness/Bitcoin-anchoring
  evidence and is not produced by this change. Persisting a checkpoint, and
  deciding when its absence should block an operation, remains an
  application/recipient policy choice.

- 038895a: Bitcoin sat resolution can now corroborate that a confirmed inscription's reported media type, content bytes and CEL metadata tag are actually what is encoded on-chain, rather than trusting the same indexer that supplied enumeration/ownership. `resolveSat(snapshot, { independentContent? })` accepts an optional array of `{ inscriptionId, mediaType, contentDigest, metadataDigest }`. If it disagrees with an accepted publication's reported content, media type, or metadata, resolution fails closed with `inconsistent-evidence`. The accepted `SatResolution` gains `contentAssurance: 'provider-asserted' | 'cross-checked'`, `'cross-checked'` only once independent evidence covered every accepted publication and none of it disagreed.

  At the SDK layer, `OriginalsSDK.create({ contentValidator })` configures independent content derivation. The exported `createBitcoinCoreContentValidator({ endpoint, rpcAuth? })` fetches each confirmed inscription's reveal transaction from a separately trusted Bitcoin Core node and parses its taproot witness with this SDK's own Ordinals envelope interpreter — never re-fetching from the same Ordinals indexer. A configured validator that is unreachable fails resolution closed with `incomplete` rather than silently falling back to an unqualified provider claim. `did.resolveDIDWithMetadata()` exposes the same `contentAssurance` on `didDocumentMetadata`.

  This corroborates content/media binding only, a separate dimension from Bitcoin chain/index consistency, Ordinals enumeration completeness, and ownership. Progresses #594.

- dd84574: Bitcoin sat resolution can now corroborate that the primary provider did not omit an inscription. `resolveSat(snapshot, { independentEnumeration? })` accepts an optional `{ source, inscriptionIds }`: every inscription id a second, independently configured Ordinals index currently reports for the queried sat. If that source lists an id absent from the primary snapshot, resolution fails closed with `inconsistent-evidence` instead of accepting a possibly-incomplete history. The accepted `SatResolution` gains `enumerationAssurance: 'provider-asserted' | 'cross-checked'`, `'cross-checked'` only when such a source was actually consulted and did not disagree.

  At the SDK layer, `OriginalsSDK.create({ independentEnumeration: { label, provider } })` configures a second `SatProvider` for this cross-check. When configured, an unreachable independent source also fails resolution closed rather than silently degrading to `'provider-asserted'`. `did.resolveDIDWithMetadata()` exposes the same `enumerationAssurance` on `didDocumentMetadata`.

  This corroborates Ordinals enumeration completeness only, a separate dimension from Bitcoin chain/index consistency; it does not by itself establish independently validated Bitcoin consensus. Progresses #594.

- 730f295: Bitcoin sat resolution can now corroborate current sat _ownership_, not just enumeration. The same independently configured second Ordinals index used by `independentEnumeration` (see the enumeration cross-check) may also report its own current-holder observation via `resolveSat(snapshot, { independentEnumeration: { ownership? } })`: `{ owner, satpoint }`. If supplied and it disagrees with the primary snapshot's `ownership`, resolution fails closed with `inconsistent-evidence` instead of accepting an unqualified ownership claim. The accepted `SatResolution` gains `ownershipAssurance: 'provider-asserted' | 'cross-checked'`, `'cross-checked'` only when independent ownership evidence was actually supplied and agreed.

  At the SDK layer, `OriginalsSDK.create({ independentEnumeration: { label, provider } })` now also cross-checks ownership automatically, reusing the same independent snapshot already fetched for enumeration — no extra network round trip, no new SDK option. `did.resolveDIDWithMetadata()` exposes the same `ownershipAssurance` on `didDocumentMetadata` alongside `enumerationAssurance`.

  This corroborates current sat ownership only, a separate dimension from Ordinals enumeration completeness and Bitcoin chain/index consistency; it does not by itself establish independently derived sat transfer history. Progresses #594.

- 75617cb: **Hosted WebVH publication now distinguishes an adapter-asserted read-back from an independently confirmed one** (#601).

  `publishToWeb`/`publishPreparedToWeb` read the newly written DID log back through the same `storageAdapter` that wrote it, so a private or in-memory adapter satisfied the publication contract exactly as well as a genuinely public HTTPS host — nothing distinguished the two, and a fresh `resolveAssetFromWeb` call reused that same adapter rather than an independent fetch.

  - `PublishedWebAsset` gains `hostingEvidence: 'adapter-asserted' | 'independently-verified'`, defaulting to `'adapter-asserted'` — today's actual behavior, now labeled honestly instead of implying public reachability.
  - New SDK options `publicReachability` (a check that fetches the advertised URL through a path other than the configured storage adapter) and `requirePublicReachability` (fail the publish, with the prepared publication preserved for retry, when that independent check cannot confirm the exact log that was just written).
  - New export `fetchPublicReachabilityCheck`, a ready-made `publicReachability` implementation using a real HTTPS GET.

  Both options remain opt-in for SDK callers. The landing app requires independent reachability for anonymous and signed-in publication, including cold recovery before saving an account record or deleting its retry wrapper. The default checker omits credentials and cached responses, refuses redirects, and caps streamed responses at 2 MiB with a ten-second deadline. Missing required checker configuration is rejected before any writes; a failed check after upload preserves the exact prepared publication for retry. Separating the publication-host capability from the general `storageAdapter` contract remains follow-on work.

- 9755861: **Explicitly label the sat-trajectory trust boundary in Bitcoin resolution.** `resolveSat`'s accepted `SatResolution` (and `did.resolveDIDWithMetadata()`'s `didDocumentMetadata`) now carries `trajectoryAssurance: 'not-independently-derived'`, always. `ownership` was already documented as a single point-in-time observation, but nothing in the public shape said so where a consumer could read it programmatically. This resolver never walks the UTXO/transfer graph, so it cannot derive _how_ a sat arrived at its current holder/satpoint — that stays true even when a caller configures independent enumeration/ownership cross-checking against a second index source, since agreement between two indexes corroborates one snapshot rather than independently deriving the historical transfer path. Progresses #594; narrows the acceptance/trust model for the sat-trajectory dimension rather than building full independent derivation.

  TypeScript callers that construct accepted `SatResolution` literals must include the new required field with the value `"not-independently-derived"`.

- 1e57416: Bitcoin sat resolution distinguishes "not confirmed yet" from "nothing here." When
  every publication `resolveSat` observes for a sat is still unconfirmed — nothing
  has reached the snapshot's confirmation depth yet — it now reports a distinct
  `status: 'pending'` result (carrying the unconfirmed publication ids in `pending`)
  instead of `not-found`. `not-found` continues to mean confirmed data was inspected
  and no valid boundary was found in it; a sat with no observed publications at all,
  or with confirmed-but-invalid ones, still reports `not-found`.

  At the SDK layer, `sdk.did.resolveDIDWithMetadata()` surfaces the same
  `didResolutionMetadata.status: 'pending'` and the unconfirmed ids on
  `didDocumentMetadata.pending`, without throwing. `sdk.did.resolveDID()` treats
  `pending` like every other inconclusive status and throws
  `ASSET_RESOLUTION_INCOMPLETE`, rather than returning `null` as it previously did
  for this case — a caller of the throwing method can no longer mistake "just
  broadcast, awaiting its first confirmation" for a confirmed absence.

  Progresses the remaining "immediacy hardening" increment noted on #407: a
  provider that can already report unconfirmed publications (`confirmed: false`)
  is now resolved gracefully instead of colliding with `not-found`. Provider-side
  discovery of unconfirmed/mempool publications remains out of scope for this
  change; production providers currently only enumerate confirmed inscriptions.

### Patch Changes

- fdd5478: Add optional `blockHash` to `OrdinalsProvider.getTransactionStatus()`, returned by `QuickNodeProvider` and `RegtestProvider` (already available from verbose `getrawtransaction`, previously discarded after resolving height) and `SignetProvider` (from ord's `/tx/<txid>` response).

  Block height alone is not block identity: an ordinary one-block reorg can replace the block at a given height with a different one, which a height-only comparison cannot distinguish from uninterrupted confirmation. Consumers that need to detect a reorg (rather than just read confirmation depth) should compare `blockHash` when available.

- 66a9944: **`BtcoCelManager.migrate()` (the legacy pre-CEL-3 layer manager) now fails closed by default** instead of silently inscribing a did:btco document that a fresh process cannot use to recover pre-inscription history (#597).

  `BtcoCelManager.migrate()` inscribes a did:btco document whose only anchor is `service[0].serviceEndpoint.headDigestMultibase` — a head digest of the migrate event, not the asset's full CEL boundary history the CEL 3 recovery model needs. A recipient holding just the inscribed document and the bare sat cannot reconstruct pre-inscription history from this writer alone. This class predates the CEL 3 lifecycle and is retained only for the previous-format lifecycle and its regression tests (see `docs/history/previous-sdk/CLAUDE.md`) — it is not a compatibility path for CEL 3 / SDK 3.0.

  - `migrate()` now throws a `StructuredError` (`CEL_BTCO_INCOMPLETE_HISTORY`) unless `config.acknowledgeIncompleteHistory` is set to `true`, explicitly acknowledging the retained legacy path.
  - Real, fully recoverable Bitcoin publication should come from the SDK's CEL 3 path (`packages/sdk/src/v3/bitcoin.ts` / `hosted.ts`, or `@originals/cel/v3`), which is unaffected.
  - `OriginalsCel`'s `btco` config already intersects `BtcoCelConfig`, so `config.btco.acknowledgeIncompleteHistory` threads through automatically.
  - The legacy `originals-cel` CLI's internal `migrate --to btco` path (not the published `originals-cel` binary, which is `packages/sdk/src/v3/cli.ts`) now sets this flag itself and prints a warning explaining the incomplete history.

  **Breaking:** `BtcoCelManager.migrate()` now throws by default where it previously succeeded; existing callers that knowingly rely on this retained legacy path must pass `{ acknowledgeIncompleteHistory: true }`.

- d1a26af: **Fix: independent Bitcoin chain-tip and block-hash comparisons now normalize hex casing.** (#844)

  `createBitcoinCoreChainValidator`'s `checkTip`/`validate` (`packages/sdk/src/v3/chain-validation.ts`) compared a configured `SatProvider`'s reported tip/block hashes and block txids against Bitcoin Core's RPC-returned values with plain `!==`. `resolution.ts`'s `validChainTip`/`sameChainTip` (used by `usableIndependentSnapshot` and the ownership cross-check) likewise required lowercase-only hex and compared hashes case-sensitively. Neither hex hash carries a casing contract of its own, so a provider or independently configured index reporting the identical chain fact in a different, individually valid hex case was treated as a disagreement (`SAT_SNAPSHOT_CHAIN_DISAGREEMENT`) or an unusable observation (`status: "incomplete"`) instead of being accepted, contradicting CLAUDE.md's "Provider snapshots must establish ... active-chain ordering" contract.

  Both now normalize through the existing shared `normalizeTxid` export (`@originals/cel/v3`, already used for reveal-txid comparisons), so two sources reporting the same chain fact in different hex letter case agree, while a genuinely different hash still fails comparison.

- 06d1c46: Allow CLI offline verification of complete signed envelopes at every layer, reporting local history and byte completeness separately from unverified hosted or Bitcoin publication evidence. Preserve strict rejection of missing historical bytes, unsigned drafts, invalid proofs, and corrupted attachments. Add top-level authenticated state to `inspect --log` for JSON and CBOR while preserving `verify --log` output.
- 2cb1f4f: Fix a permission-less denial-of-service in `resolveSat`'s handling of the CCG
  `dataReference` shape: it no longer treats a candidate as an
  `unsupported-capability` block on the strength of its raw, unauthenticated
  `previousEvent` string alone. `eventShape`/`validateDocument` reject this
  shape before any proof is ever inspected, so anyone without the sat's
  controller key could previously force a permanent `unsupported-capability`
  result for a real Original by inscribing a single candidate whose
  `previousEvent` merely claimed to match the accepted head, with an empty,
  invalid, or wrong-controller proof — including by appending an unsigned
  `dataReference` entry after an unrelated, genuinely controller-signed one,
  since a proof only ever signs its own event, never the whole log.
  `resolveSat` now independently authenticates the entire prefix leading up to
  the offending entry (signature, chain linkage and controller authority,
  including any rotation among them) and the offending entry's own signature
  against the resulting controller, before it may block resolution; otherwise
  the candidate remains exactly as ignorable as any other invalid one, and the
  already-accepted history is reported normally. `CEL_WEBVH_IDNA` blocks
  resolution only after a boundary has been accepted; unrelated pre-boundary
  candidates remain ignorable, as described in the IDNA fix below.

  `CEL_PREVIOUS_LOG` is always treated as ignorable, and is deliberately not
  given the same authenticated-blocking treatment as `dataReference`: unlike
  `dataReference` (embedded inside the signed operation), the `previousLog`
  wrapper is a document-level construct that sits entirely outside any signed
  event, and its own proof has no CCG-specified target. Authenticating only
  the _wrapped_ log would not establish that the controller authorized the
  wrapping itself — anyone can wrap a copy of any log, controller-signed or
  not, in a `previousLog` envelope, which would let a permissionless observer
  flip a resolution from `accepted` to `unsupported-capability` at will.
  Originals 3 itself never produces `previousLog` documents, so this does not
  blind resolution to any real writer output.

- 12f605e: Fix a permanent, attacker-triggerable denial-of-resolution in `resolveSat`'s
  CCG `dataReference` handling: a candidate that is genuinely authenticated by
  the current controller but extends an already-**deactivated** head is now
  ignored, exactly like any other candidate that cannot be a valid
  continuation, instead of blocking the entire sat resolution closed with
  `status: 'unsupported-capability'`.

  Deactivation retires the asset's _authority_, not the controller's _key_ —
  per `specs/originals-cel-v3-authority.md`, no later authorship operation is
  ever accepted after deactivation, unconditionally. Previously,
  `candidateAuthenticatedContinuation` checked only that a `dataReference`
  candidate extended the accepted head and carried a genuine signature from
  the accepted controller; it never checked whether that accepted history was
  already deactivated. Since the original controller's key remains valid even
  after deactivation, that same controller could sign a `dataReference`
  candidate over the deactivated head and permanently discard the
  already-accepted, correctly-deactivated resolution in favor of
  `unsupported-capability` — reachable through the default SDK's
  `resolveAssetFromSat`/`resolveDID`, with no way to recover since the
  poisoning inscription is immutable on-chain.

- 041cb9b: Fix `HostedAssets.publish()` wrapping `LocalStorageAdapter`'s deterministic `STORAGE_DOMAIN_MISMATCH`/`STORAGE_PATH_TRAVERSAL` rejections as the retryable `ASSET_WEB_PUBLISH_INCOMPLETE`, misdirecting callers into retrying a prepared publication that can never succeed against the same misconfigured adapter (#903).
- b210e71: Fix: a mutable did:webvh document cached (or pinned) by `DIDManager` could remain authoritative for up to 24 hours — or indefinitely if pinned — after being rotated or recovered by a different process/host, since only that same `DIDManager` instance's own mutations invalidated its cache.

  `DIDManager.resolveDID(did, { mode: 'current' })` now bypasses the cache entirely for did:webvh and always re-resolves live; `Verifier.checkProofPurpose`, `DocumentLoader`, and the CEL key resolver (`createDidManagerKeyResolver`) now request this mode when deciding whether a signing key is presently authorized, so an externally rotated or recovered key can no longer be accepted from a stale or pinned cache entry. A cached/pinned document remains available as an explicit offline snapshot via the new `DIDManager.resolveDIDWithFreshness(did, { mode })` (`'cache' | 'current' | 'offline'`), which also reports `source`, `fresh`, `resolvedAt`, and `pinned` metadata. Default (no options) `resolveDID` behavior, and all other DID methods, are unchanged.

- 013a6fe: **`createDIDWithTurnkey` and `buildUserWebVHDid` no longer bake an empty-string `controller` into every verification method (#804).** Both called `OriginalsSDK.createDIDOriginal()` with `controller: ''` on each entry in `verificationMethods`, because the DID being minted isn't known until creation completes and the SDK's input type required `controller` up front. `didwebvh-ts` passes that value straight through instead of filling it in itself, so every verification method in the resulting DID document — and everywhere that document is published or resolved — carried a literal empty string instead of the DID.

  - `CreateDIDOriginalOptions`/`UpdateDIDOriginalOptions` (`@originals/sdk`) now accept a `VerificationMethodInput` shape whose `controller` is optional. Omitting it lets `didwebvh-ts` derive the correct value; the returned `DIDDocument`'s `VerificationMethod.controller` is unaffected and remains required.
  - `createDIDWithTurnkey` (`@originals/auth`) and `buildUserWebVHDid` (`@originals/landing`) now omit `controller` entirely instead of passing `''`.

- b545475: Reject empty CLI output paths, distinguish non-file inputs from size limits, and describe the emitted version-4 asset envelope accurately.
- ff2d1b3: **`createDIDOriginal` now falls back to the signer as verifier when no `verifier` option is supplied**, matching `updateDIDOriginal`'s existing behavior (#672).

  `packages/sdk/V3.md` documents that "Standalone WebVH signing accepts either a key pair or an external signer, with the appropriate verifier" — a signer that also implements `ExternalVerifier` is a supported pattern. That pattern already worked on `updateDIDOriginal`, but `createDIDOriginal` passed `options.verifier` straight through with no fallback and threw `Verifier implementation is required` when it was omitted.

- 0e32a48: **Fixed the default inline Bitcoin publication path permanently failing for a signed CEL history whose metadata contains an integer `>= 2^32`** (#687), while an undocumented `inlineResourceId: null` call for the same asset succeeded.

  `checkedContent` (`packages/sdk/src/v3/bitcoin.ts`) and `createCommitTransaction` (`packages/sdk/src/bitcoin/transactions/commit.ts`) built the inscription's Ordinals `metadata` tag by asking micro-ordinals' own CBOR encoder to re-derive it from a plain JS object. That encoder cannot encode a JS `number` in `[2^32, 2^53)` (a `micro-packed` `U64BE`/bigint coercion limitation) and threw `ASSET_INSCRIPTION_METADATA`, permanently blocking the SDK's documented default resource-selection behavior for an otherwise valid, already-signed CEL document — the offending signed event, once in history, could never be removed.

  The metadata tag is now written from CEL's own pre-encoded, deterministic CBOR bytes (`encodeDocument(document, "cbor")`), placed verbatim under the inscription's raw `unknown` tag/data pushes rather than asking micro-ordinals to re-derive them, sidestepping that encoder's limitation entirely for every CEL-representable document. Readers (the self-check in `prepare()`, and `validate()`'s check before `publish()` broadcasts) extract the same raw bytes and verify them with CEL's own `parseDocument(..., "cbor")`, rather than through micro-ordinals' `Inscription.tags.metadata`, whose decoder is not relied on to preserve every CEL-representable value.

  `inlineResourceId: null` (log-only publication) remains an explicit product choice, not an automatic fallback: the default inline path now succeeds on its own for this input instead of requiring that undocumented workaround.

- c7a203e: **`validateBitcoinAddress` now accepts Taproot (P2TR/bech32m) addresses again** (#713).

  The `bitcoinjs-lib` `^6.1.0` → `^7.0.2` dependency bump in #682 removed bitcoinjs-lib's bundled secp256k1 support; v7 requires callers to explicitly call `initEccLib(ecc)` before it will validate any Taproot output or address, which this package never did. Every P2TR address — the conventional choice for an inscription-holding wallet — was rejected by `validateBitcoinAddress`/`isValidBitcoinAddress`, and transitively by `lifecycle.prepareBitcoinPublication`'s `changeAddress`/reveal-destination handling, with an `ECC library` error rather than an address-validity result.

  `packages/sdk/src/utils/bitcoin-address.ts` now validates addresses via `@scure/btc-signer`'s `Address().decode()` — the same address/network decoding already used elsewhere in the SDK's real Bitcoin transaction path (`bitcoin/transfer.ts`, `bitcoin/transactions/commit.ts`) — instead of `bitcoinjs-lib`'s `address.toOutputScript()`. This covers P2WPKH, P2WSH, P2TR, P2PKH and P2SH without a separately initialized ECC backend, and preserves the existing checksum/prefix/length error messages and the regtest→testnet address fallback.

- a7d202b: Fix LocalStorageAdapter originDomain mode to accept matching port-bearing HTTPS base URLs. Canonicalize advertised origins (including default HTTPS port equivalence), preserve configured-domain storage routing, and reject unsafe origin configuration before writing files.
- 3d28934: **`createDIDOriginal`/`updateDIDOriginal` now reject non-Ed25519 `updateKeys` and unguarded sign-only signers** (#714, #719).

  `WebVHManager.assertEd25519WebVHUpdateKeys` already enforces that did:webvh `updateKeys` must be Ed25519, because this SDK's did:webvh log resolution is Ed25519-only — a DID minted with a non-Ed25519 updateKey signs successfully but can never resolve afterward. The standalone `identity-operations.ts` helpers (`createDIDOriginal`/`updateDIDOriginal`, also exported as static `OriginalsSDK.createDIDOriginal`/`updateDIDOriginal`) are a second, independent path into `didwebvh-ts` and did not share that guard. Both now normalize `updateKeys` (accepting legacy `did:key:...` input, as before) and then validate them as Ed25519 before any signing work, matching `WebVHManager.createDIDWebVH`.

  Separately, both helpers' signer-as-verifier fallback (`verifier: options.verifier || options.signer`) had no `verify()` capability guard: a sign-only `ExternalSigner` (the documented public interface has no `verify()` member) was silently cast to a verifier, which made `didwebvh-ts` fail deep inside with a raw `TypeError: verifier.verify is not a function` instead of a clear error at this seam. Both helpers now only use the signer as its own verifier when it actually implements `verify()`, and otherwise throw a clear error asking for an explicit `verifier` — mirroring the guard `WebVHManager.createDIDWebVH` already applies.

  An explicit, valid Ed25519 `updateKeys` and a signer/verifier pair supplied either way continue to work exactly as before.

- 5dfc23c: Fix `HostedAssets.prepare()` reporting `ASSET_WEB_STATE` instead of the documented `WEBVH_DOMAIN_REQUIRED` when a missing/blank domain coincides with an invalid asset state (#798).

  The asset-state/local-drafts guard ran before the domain-blank guard, so publishing a deactivated asset or one with unsigned local resource drafts with no domain masked the missing domain as `ASSET_WEB_STATE`. The domain precondition is now checked first and unconditionally, matching `packages/sdk/V3.md` and `CLAUDE.md`'s "every hosted publication requires an explicit domain" contract. The single-cause cases (a valid domain on an invalid-state asset, or a missing domain on a valid-state asset) are unaffected.

- b4f135d: **Hosted web publication now reports missing historical resource bytes and adapter URL mismatches as their own specific errors, never as the retryable `ASSET_WEB_PUBLISH_INCOMPLETE`** (#739).

  `HostedAssets.publish()` previously wrapped its own resource and URL validation errors as retryable upload failures. Resource completeness is now checked in both `prepare()` and `publish()` before any write. Only failures thrown by `storage.putObject()` receive the retryable `ASSET_WEB_PUBLISH_INCOMPLETE` wrapper and retained prepared publication, including adapter-thrown `StructuredError` or `CelError` values. The SDK's resource and URL checks preserve their specific error codes.

- 11c28f3: Fix hosted publication (`publishToWeb`/`prepareWebPublication`) failing with
  `ASSET_STORAGE_URL` for both shipped `StorageAdapter` implementations (#780).
  `HostedAssets.publish()` requires every write to land at exactly
  `https://${domain}/${path}`, but `MemoryStorageAdapter` returns an opaque
  `mem://` locator and `LocalStorageAdapter`'s default multi-tenant `baseUrl`
  mode appended the domain as its own path segment, duplicating it when
  `baseUrl` already pointed at that domain's own origin — so neither adapter
  could ever satisfy hosted publication out of the box.

  Add `HostedMemoryStorageAdapter`, an in-memory adapter whose `putObject()`
  asserts the canonical hosted URL, for tests and local development. Add an
  `originDomain` option to `LocalStorageAdapterOptions` that treats `baseUrl`
  as exactly one domain's public origin (no repeated domain segment); every
  call for a different domain throws `STORAGE_DOMAIN_MISMATCH` rather than
  silently mapping it onto the wrong advertised origin. `MemoryStorageAdapter`
  itself is unchanged, since its `mem://` locator remains correct for its
  other, non-hosted uses.

- ac36070: Use StructuredError consistently for local storage traversal, Signet inscription capability guards, OrdinalsClient SSRF and response-size rejections, and the retained experimental migration error factory. OrdinalsClient index and content fetch rejections and non-success content HTTP responses now use ORD_FETCH_FAILED, with serializable cause details for fetch and malformed-URL failures. Preserve rejection messages, non-success index null results, fetch safeguards, and migration metadata.
- da6b08e: Allow Bitcoin boundary preparation when unrelated hosted resource objects are missing. Retain authenticated historical descriptors and report missing byte coverage separately, while preserving WebVH binding, exact-head, signature, and available-resource digest checks.
- 24bfe5d: **`@originals/sdk`'s main entry no longer crashes on import in a runtime without a global `Buffer`** (#838).

  `packages/sdk/src/utils/serialization.ts`'s `canonicalizeDocument` statically imported `jsonld`, which pulls in `undici` via `jsonld`'s Node platform document loader; `undici` references the bare `Buffer` global at module-evaluation time. Because `canonicalizeDocument` is reachable eagerly from the package's main entry (`index.ts` exports `CredentialManager`, which imports `canonicalizeDocument` directly), simply running `import '@originals/sdk'` threw `ReferenceError: Buffer is not defined` in any runtime without a global `Buffer` (browsers, Cloudflare Workers/edge runtimes, Deno without Node compat), before any API was called. `jsonld` is now loaded with a dynamic `import()` inside `canonicalizeDocument`, matching the lazy-loading pattern already used elsewhere in this package (`crypto/signingInput.ts`), so importing the SDK no longer requires a global `Buffer` at all — only actually canonicalizing a credential does.

  `scripts/check-browser-safety.mjs` now also verifies every guarded entry point (including `@originals/auth`'s `client/index.js`, which shared the same root chain through its dependency on `@originals/sdk`) by actually importing it in a subprocess with `globalThis.Buffer` deleted, instead of relying only on a static source-text scan — closing the regression-protection gap this bug exposed.

- a4a71f8: Fix experimental migration storage in runtimes without a global Buffer. Decode raw and enveloped Uint8Array results with TextDecoder and encode legacy writes with TextEncoder, preserving UTF-8 BOMs, byte-view boundaries, and Buffer-based legacy Node adapters. Canonical string writes and missing-result behavior are unchanged.
- 80ccadf: **`resolveSat`'s independent-enumeration/content cross-check now normalizes inscription id hex casing before comparing, matching the existing `normalizeSatpoint` treatment for satpoints.** (#808)

  The `independentEnumeration.inscriptionIds` membership check and the `independentContent` id lookup both compared inscription ids (`<64-hex-txid>i<index>`) verbatim, with no case normalization — unlike the sibling satpoint comparison a few lines below, already fixed by #751 via `normalizeSatpoint`. A second, independently-configured index that reported the same underlying inscription using a different (equally valid) hex-case convention for the txid was treated as disagreeing: the enumeration check failed closed with `inconsistent-evidence`, and the content-assurance check silently missed the match, leaving assurance at `provider-asserted` instead of `cross-checked`.

  Added `normalizeInscriptionId` (`packages/cel/src/v3/publications.ts`), mirroring `normalizeSatpoint`: it lowercases the txid and the `i` separator, and returns non-matching values unchanged so a genuinely malformed id still fails comparison. Applied at all three cross-check sites (`known` enumeration set, `independentContentById` map build, and its lookup by the primary snapshot's `publication.id`).

  **`resolveSat`'s own `revealTxid` self-consistency check is now case-normalized too.** (#821)

  Distinct from the independent cross-check above: `resolveSat` also compares `publication.revealTxid` against the txid parsed out of `publication.id` and against `block.txids[position.transactionIndex]` — both of which are guaranteed lowercase by their own validation — but never normalized `revealTxid` itself. A provider reporting `revealTxid` in a different (still valid) hex case than its own `id`/`block.txids` fields made an otherwise fully valid, fully signed publication hard-fail with `inconsistent-evidence`.

  Added `normalizeTxid` (`packages/cel/src/v3/publications.ts`), mirroring `normalizeSatpoint`/`normalizeInscriptionId`: a 64-hex value is lowercased, anything else is returned unchanged so a malformed `revealTxid` still fails comparison rather than being coerced into matching. Applied at both `revealTxid` comparison sites.

- 6bf9f2d: Fix `WebVHManager.createDIDWebVH` minting a spec-noncanonical `did:webvh` when a caller-supplied `paths` segment contains a character such as `!`, `@`, `+`, or a space (#810).

  `isValidPathSegment` only rejected directory-traversal characters (`.`, `..`, path separators, a leading `/`, a Windows drive prefix), so a segment containing an RFC 3986 sub-delimiter or reserved character passed validation but was handed to `didwebvh-ts` verbatim. The resulting DID failed CEL's `parseAssetAlias` allow-list on the very first publish (`CEL_DID: Invalid WebVH path component`), even though the same segment had just been accepted as valid.

  `@originals/cel/v3` (and `@originals/sdk/cel`) now export `encodeWebVHPathSegment`, the canonical DID-spelling percent-encoding `parseAssetAlias` already computes when reading a WebVH path segment back, and `WebVHManager.createDIDWebVH` encodes each validated segment with it before constructing the DID — so a segment that passes `isValidPathSegment` now always produces a DID that CEL's own parser can read back. `paths` values are **decoded** input: a segment you pre-encoded yourself (`hello%21world`) is encoded again (`hello%2521world`). The HTTPS-spelling helper stays module-private.

- 1ad78a0: `resolveSat`'s `entryExtendsUnderController` helper (used to decide whether a
  CCG `dataReference` candidate is genuinely authenticated by the sat's current
  controller) now requires every proof in a candidate's `proof` array to
  validate and belong to the controller, instead of returning `true` as soon as
  any single proof matched. Per `specs/originals-cel-v3-profile.md`'s
  proof-array rule, "one valid proof does not excuse another invalid or
  unsupported proof" — mixing a genuine current-controller proof with a
  malformed, unsupported, or wrong-controller proof in the same array
  previously still counted as authenticated, wrongly reporting
  `unsupported-capability` (which stops evaluating further publications on the
  sat) instead of ignoring the candidate and continuing. This mirrors the
  all-or-nothing semantics `verifyEntry` already enforces in the real fold path.
- de27b01: `jcsSigningMessage` now reports an unsupported signing algorithm with
  `status: 'unsupported'`, matching `createLocalSigner` and `signEvent`, which
  already reported the identical condition that way. Previously
  `jcsSigningMessage` routed the check through `requireThat`, which can only
  ever emit `status: 'invalid'`, so the same public `@originals/cel/v3`
  function family reported two different `FailureStatus` values for one
  semantic condition (#700).

  `verifyJcsSignature` now validates the supplied signature's byte length
  against its controller's algorithm before calling into `@noble/curves`,
  throwing a `CelError('invalid', 'CEL_SIGNATURE', ...)` for a wrong-length
  signature instead of letting a raw, unwrapped `RangeError` escape this public
  verification boundary. A correctly-shaped but cryptographically wrong
  signature still returns `false`, unchanged (#725).

- 5058a34: Fix the retained PSBTBuilder's browser fallback to encode UTF-8 payloads as base64 without Node globals. Throw a structured encoding error instead of silently returning raw JSON when encoding is unavailable or fails.
- 9b618c1: Report `ASSET_SAT_OCCUPIED` when a complete fresh Bitcoin observation shows a different Original already accepted on the proposed boundary sat. Preserve `ASSET_ACCEPTED_HEAD_REQUIRED` for missing or incomplete evidence, and reject the occupied sat before controller or Bitcoin signing.
- e6845d1: Normalize corrupt retained Bitcoin reveal transactions to `ASSET_BITCOIN_PUBLICATION` CelErrors and invalid WebVH method histories to `ASSET_WEBVH_BINDING` CelErrors during hosted publication, resolution, and republishing. Preserve storage failure and parsing-limit contracts.
- e5d05ea: `QuickNodeProvider` now returns a plain `Uint8Array` for inscription content instead of a Node `Buffer`, matching the documented `Uint8Array` contract on `OrdinalsProvider.getInscriptionById(...).content` and `SatSnapshotReader.content()`. A `Buffer` is structurally a `Uint8Array` subclass, but it overrides observable behavior — notably `JSON.stringify`, which serializes a `Buffer` as `{"type":"Buffer","data":[...]}` instead of the plain-`Uint8Array` shape — so a caller that serializes this content (logging, caching, hashing a serialized envelope) could get a different byte representation than the type promised (#796).
- 0d30394: Fix: `updateDIDOriginal` could silently return `did: ""` on its `OriginalResult` instead of throwing when neither `result.did` nor the update log's last state carried a usable `id`. The function's own final error branch ("Cannot determine DID from update result") is now reachable in that case instead of being bypassed by an unconditional `|| ""` fallback.
- dca3854: `AssetResolver.observe()` no longer loses its documented bounded retry on
  Bitcoin chain movement when a `chainValidator` is configured. Previously, a
  configured validator was consulted unconditionally, before the check that
  classifies a snapshot whose `tipBefore` and `tipAfter` disagree as the benign,
  retryable `"chain-changed"` status. A real independent validator legitimately
  disagrees when it re-checks that already-stale `tipBefore` against the node's
  current (moved-on) tip, and the outer catch handler only recognized a literal
  `"SAT_SNAPSHOT_CHAIN_CHANGED"` error code that is never actually thrown — so
  every validator-thrown error fell through to `"incomplete"` with no retry.
  The validator is now only consulted when the snapshot itself is already
  chain-stable; a mid-observation movement is classified as `"chain-changed"`
  the same way it is when no validator is configured at all.
- 0330f30: Fix `isAlreadyKnownTxError` failing to recognize Bitcoin Core >=28.0's rewritten RPC -27 ("already in chain/mempool") rejection message (#889).

  `ALREADY_KNOWN_TX_ERRORS` only matched Core's pre-28.0 wording ("transaction already in block chain"). Core 28.0 rewrote that message to "Transaction outputs already in utxo set" (bitcoin/bitcoin#30212), which is what this repo's own regtest evidence (Core 31.1) and QuickNode actually emit — so a rebroadcast of an already-mined transaction was misread as a real failure, permanently sticking a record at `commit_broadcast` and 502ing the manual Finish-button recovery meant to rescue exactly that case. `isAlreadyKnownTxError` now checks the RPC -27 error code first (stable across Core versions) before falling back to prose matching, and adds the new wording as a fallback for providers that only expose a message. Fixed in both `apps/landing/server/bitcoin.ts` and the mirrored `packages/sdk/src/bitcoin/inscription-recovery.ts`.

- bb60bde: **Breaking (folds into 4.0.0): `keyStore` is removed from the default `OriginalsSDK` options.** It was accepted and validated but no wired manager read it (`sdk.did`, `sdk.credentials`, `sdk.lifecycle` all ignored it), so a caller relying on it for custody minted assets it could not sign. `OriginalsSDK.create({ keyStore })` now throws `SDK_OPTION_REMOVED`; pass `{ signer }` (a `CelSigner`, e.g. `createLocalSigner`) for custody instead. The `KeyStore` type and `signerFromKeyStore` helper remain exported for the retained legacy lifecycle.
- fa89b5b: Removed `OrdNodeProvider`, the self-hosted-ord-node `ResourceProvider` stub whose every method rejected with `ORD_NODE_NOT_IMPLEMENTED` (#248/#318) rather than performing any real network I/O.

  Per [#328](https://github.com/onionoriginals/sdk/issues/328)'s current-state review, this class was never reachable through any of `@originals/sdk`'s published `exports` subpaths (`.`, `./cel`, `./testing`, `./types`, `./v3`, `./asset-envelope`) — it was dead code carried in `dist/` with no supported way for a consumer to import it. Its `ResourceProvider`/`LinkedResource`/`Inscription`/`ResourceInfo` type family (`bitcoin/providers/types.ts`) is removed with it, since `OrdNodeProvider` was its only implementer. The exported live-provider surface (`QuickNodeProvider`, `RegtestProvider`, and the `OrdinalsProvider` interface they and `OrdMockProvider` implement) already covers production Bitcoin/Ordinals reads; this stub added confusion without capability. A genuine local-ord-node adapter can be added later against that existing `OrdinalsProvider` contract if a concrete integration need arises.

- 32625b5: Fix `HostedAssets.prepare()` (used by `sdk.lifecycle.publishToWeb`/`prepareWebPublication`) rejecting a republish of an already-hosted asset with `ASSET_WEBVH_BINDING` whenever `WebPublicationOptions.paths` was supplied, even when it exactly matched the asset's existing bound path. The republish branch compared `options.paths` by truthiness instead of by equality against the existing binding, so replaying the exact same `WebPublicationOptions` used on the original `publishToWeb` call — a natural retry/idempotent pattern — failed on every call after the first unless `paths` was omitted entirely. `options.paths` is now decoded from the asset's existing hosted path and compared element-by-element; a caller-supplied `paths` that differs from the existing binding is still rejected, matching the domain check immediately to its left.
- 139d9be: **`publishToWeb` no longer requires an Ed25519 `webvhSigner` to republish an already-hosted asset** (#703).

  `HostedAssets.prepare()` validated that the WebVH method signer was Ed25519 before branching on whether the call was a first-time WebVH mint or a republish of an already-hosted (`state.layer === "webvh"`) asset. The republish branch fetches and returns the existing `did.jsonl` verbatim — it never signs the method log — so a controller who rotated their asset's signing key to P-256 or P-384 (a fully supported `CelSigner` algorithm) could no longer republish that asset (a new resource version, a metadata update, a further rotation) without also supplying an unrelated, functionally-unused Ed25519 key as `webvhSigner`.

  The Ed25519 method-custody check now only runs in the "mint a new WebVH identity" branch, which is the only branch that actually uses `methodSigner` to sign the method log. Republishing with a correctly-authorized non-Ed25519 controller signer now succeeds exactly as it does for an Ed25519 controller; first-time WebVH publication still requires an explicit Ed25519 `webvhSigner` when the controller itself is not Ed25519.

- 568db50: Reserve the `.well-known` WebVH path segment at every authoring seam. `paths: [".well-known"]` hosts its log at `/.well-known/did.jsonl`, the same location `paths: []` already uses, so two distinct DIDs would share one log file. `WebVHManager.createDIDWebVH` (and `sdk.did.createDIDWebVH`/`migrateToDIDWebVH`) now throw `WEBVH_PATH_RESERVED`, and `publishToWeb`/`HostedAssets.prepare` fail with `ASSET_WEBVH_PATH_RESERVED`, when the first path segment is `.well-known` (case-insensitive). Omit `paths` to publish at the default location.
- 3ed7af1: **`resolveDID`/`resolveDIDWithMetadata` now surface a resolution status for a cross-network or wrong-layer Bitcoin DID instead of throwing** (#695).

  `AssetResolver.resolveDID` threw a raw `CelError("invalid", "ASSET_NETWORK")` for a syntactically valid asset alias whose layer/network didn't match the configured provider, contradicting `packages/sdk/V3.md`'s documented contract that `resolveDIDWithMetadata` "surfaces `didResolutionMetadata.status`... without throwing" for every inconclusive case, and leaking that undocumented code past `AssetDIDManager.resolveDID`'s single-error-code (`ASSET_RESOLUTION_INCOMPLETE`) contract. The check now shares the same `identity-mismatch` handling already used by `AssetResolver.check()`: a parsed alias naming the wrong layer or network resolves to `{ didDocument: null, didResolutionMetadata: { status: "identity-mismatch" }, ... }` rather than throwing. A malformed identifier (one that fails to parse at all) still throws, unchanged.

- af7051f: `SignetProvider.createInscription` now types its parameters from the shared
  `OrdinalsProvider` contract (`data`/`buildContent`/`targetSatoshi`) instead of a
  narrower local shape, and rejects deferred content (`buildContent`) or
  reinscribing a pinned satoshi (`targetSatoshi`) with a named
  `StructuredError('ORD_PROVIDER_UNSUPPORTED', ...)` before assuming an
  unconfigured wallet is the reason nothing happened. Static-`data` behavior is
  unchanged.
- 244cae1: **`submitPreparedInscriptionOnSat`/`resumeInscriptionOnSat` no longer downgrade a healthy `reveal_broadcast` status or misreport an ordinary duplicate-broadcast rejection as an error (#816).**

  Retrying a prepared pair whose reveal was already recorded as `reveal_broadcast` but isn't yet independently confirmed — the normal window before the first confirmation — could downgrade the persisted status before even attempting resubmission, and had no way to distinguish a provider's "already on the network" rejection of the identical bytes (a positive signal) from a genuine lost/failed broadcast. Both a prior definite `reveal_broadcast` record and a closed-set `isAlreadyKnownTxError` classification (mirroring `apps/landing/server/bitcoin.ts`'s existing pattern) now resolve an ambiguous resubmission rejection as continued success instead of a fresh error, per `packages/sdk/V3.md`'s "retry the same prepared wrapper; never rebuild merely because an acknowledgement was lost" contract. Genuine eviction/reorg recovery is unaffected.

- eb8869e: **`OriginalsSDK.create({ storageAdapter })` now validates the adapter's shape and no longer silently drops a new-style adapter from `config.storageAdapter`** (#698).

  The constructor checked `"putObject" in storageAdapter` before confirming `storageAdapter` was even an object, so a malformed value (e.g. a string) crashed with a raw `TypeError` instead of a structured `CelError` (`SDK_STORAGE_ADAPTER`). Separately, only a legacy-shape adapter (`put`/`get`) was ever copied onto `this.config.storageAdapter` — a pure new-style adapter (`putObject`/`getObject`/`exists`) built the local hosted-publication adapter correctly but was invisible to duck-typed consumers that read `config.storageAdapter` directly (e.g. `DIDManager.readStoredCelLog`), even though the option's declared type accepts either shape. Both shapes are now forwarded.

- 8705bfc: **Bitcoin resolution response bodies are now capped while streaming, not after full allocation (#606).**

  `QuickNodeProvider` and `OrdHttpProvider` checked `Content-Length` as a cheap early reject, but then called `response.arrayBuffer()` to materialize the entire body before comparing its actual size against the configured cap. A chunked/streamed response with no (or a lying) `Content-Length` header could therefore force a full oversized allocation into memory before any cap took effect, even though the aggregate request/time/inscription-count budget from #606's earlier fix (`SatSnapshotBudget`) was already in place.

  - New shared `readResponseBodyCapped()` (`packages/sdk/src/adapters/response-body-limit.ts`) reads a response body incrementally via its stream reader and cancels the underlying stream the instant more than the configured cap has been observed, so the excess is never buffered. Falls back to `arrayBuffer()` only for response-like objects without a streaming body (e.g. test doubles).
  - `QuickNodeProvider.rpcCall()`, its raw `contentBaseUrl` `/content/:id` and `/r/metadata/:id` reads, and `OrdHttpProvider`'s content/JSON/`  /r/metadata` fetches all route through it. Error codes and messages are unchanged (`QUICKNODE_RESPONSE_TOO_LARGE`, `OrdHttpProvider: response (body) exceeds N bytes`).
  - A resource-limit failure still surfaces as the existing typed error / `incomplete` resolution outcome — never a truncated "complete" result.

- 131e1ae: Fix `identity-operations.ts` and `WebVHManager.updateDIDWebVH`/`rotateDIDWebVHKeys` throwing plain `Error` instead of `StructuredError` on their public validation paths (#720, a sibling of #711).

  `prepareDIDDataForSigning`, `verifyDIDSignature`, `createOriginal`, `createDIDOriginal`, `updateOriginal`, and `updateDIDOriginal` (all exported as static `OriginalsSDK`/`OriginalsSDK3` methods and consumed directly by `@originals/auth`'s Turnkey signer), plus `WebVHManager.updateDIDWebVH` and `WebVHManager.rotateDIDWebVHKeys` and the validation helpers they call directly (`assertEd25519WebVHUpdateKeys`, `saveDIDLog`, the private `appendKeyChange`/`appendKeyChangePrerotation`), now throw `StructuredError` with a stable `.code` on every validation-failure branch, matching the pattern already used elsewhere in the same files (e.g. `WEBVH_VERIFIER_REQUIRED`, `WEBVH_DOMAIN_REQUIRED`). Callers doing `catch (e) { if (e.code === ...) }` around these methods no longer silently get `undefined`.

  New codes: `WEBVH_MODULE_LOAD_FAILED`, `ED25519_KEY_LENGTH_INVALID`, `ORIGINAL_TYPE_UNSUPPORTED`, `WEBVH_PREROTATION_KEY_FORMAT_INVALID`, `WEBVH_UPDATE_DID_UNRESOLVED`, `WEBVH_PREROTATION_UNSUPPORTED`, `WEBVH_PREROTATION_REQUIRED`, `WEBVH_RESULT_DOCUMENT_INVALID`, `WEBVH_UPDATE_KEY_INVALID`, `WEBVH_UPDATE_KEY_NOT_ED25519`, `WEBVH_PREROTATION_EMPTY_LOG`, `WEBVH_PREROTATION_NOT_COMMITTED`, `WEBVH_PREROTATION_KEY_MISMATCH`, `WEBVH_DID_FORMAT_INVALID`, `WEBVH_PATH_SEGMENT_INVALID`, `WEBVH_DOMAIN_SEGMENT_INVALID`, `WEBVH_PATH_OUTSIDE_BASE_DIR`. Error messages are unchanged, so existing message-based assertions are unaffected. `WebVHManager.createDIDWebVH`'s own raw-`Error` throws remain out of scope here — that method is #711's own scope (PR #786) — as does `recoverDIDWebVH`, which #720 does not name.

- c70b789: Fix: `prepareBitcoinPublication` crashed with a bare, unwrapped third-party `Error` (not the documented `CelError` contract) when an asset's CEL `metadata` contained an ordinary integer &gt;= 2^32 — a value fully valid under the CEL 3 wire format, but unencodable by the `micro-ordinals` CBOR encoder used for Bitcoin inscription sizing (#673). `checkedContent` (`packages/sdk/src/v3/bitcoin.ts`) now catches that encoder failure and rethrows it as a structured `CelError` with code `ASSET_INSCRIPTION_METADATA`.
- 902de9c: Update bitcoinjs-lib to 7.0.2 for Bitcoin address validation.
- 669e2b3: **`WebVHManager.updateDIDWebVH` / `DIDManager.updateDIDWebVH` now fall back to the signer as verifier when no `verifier` option is supplied**, matching `createDIDWebVH`'s existing behavior (#702).

  `packages/sdk/V3.md` documents that "Standalone WebVH signing accepts either a key pair or an external signer, with the appropriate verifier" — a signer that also implements `ExternalVerifier` (the pattern `TurnkeyWebVHSigner`/`TurnkeyDIDSigner` use) is a supported pattern. That pattern already worked on `createDIDWebVH`, but `updateDIDWebVH` passed `options.verifier` straight through with no fallback and threw `Verifier implementation is required` deep inside `didwebvh-ts` when it was omitted — forcing every caller to remember to pass a separate `verifier` on update even though `create` did not require one.

  `updateDIDWebVH` now accepts the same dual signer/verifier object `createDIDWebVH` already accepts, and still requires an explicit `verifier` (with a clear error) when the supplied signer does not itself implement `verify()`.

- b9ed515: **did:webvh domain authoring and hosted publication now canonicalize (trim + lowercase + host/port validate) the caller's `domain` instead of using it verbatim** (#722, #761, #764).

  Three related defects shared one root cause: nothing normalized `domain` before it reached DID construction or a binding comparison.

  - `sdk.did.createDIDWebVH`, `createDIDOriginal`, and `updateDIDOriginal` accepted a padded-but-nonblank domain (e.g. `"  example.com  "`) and minted a permanent `did:webvh` with literal whitespace embedded in the identifier — unresolvable once published (#764).
  - `lifecycle.publishToWeb`/`prepareWebPublication` rejected a valid mixed-case domain (e.g. `"Example.com"`) with a confusing low-level `CEL_DID` error surfacing from deep inside CEL history verification, instead of a clear domain-specific error or simply normalizing and succeeding (#722).
  - Republishing an already-hosted asset rejected a same-host domain that only differed in letter case (e.g. `"Example.com"` vs. the stored `"example.com"`) with `ASSET_WEBVH_BINDING`, since the comparison was a raw case-sensitive string match against the always-lower-cased stored host (#761).

  `@originals/cel/v3` (and `@originals/sdk/cel`) export `canonicalizeWebVHDomain`, which trims, lower-cases and validates a WebVH host[:port] and returns its WHATWG `URL#host` spelling (default `:443` dropped, port leading zeros removed). It shares its host checks with `parseAssetAlias`. `HostedAssets.prepare()` (strict: fully qualified DNS hosts only) and `DIDManager`'s `requireWebVHDomain()` (identity seams `createDIDWebVH`, `migrateToDIDWebVH`, `createDIDOriginal`, `updateDIDOriginal`; also admits `localhost[:port]` and ASCII punycode hosts) both use it, and use that single canonical value for DID construction, method-log storage, and any existing-binding comparison.

  A missing/blank domain still throws `WEBVH_DOMAIN_REQUIRED`. Any other unusable domain fails at the seam, before signing, with `CelError` `INVALID_DOMAIN` (IPs, single-label hosts, `localhost` for assets, bad ports) or `CEL_WEBVH_IDNA` (Unicode; punycode for assets), instead of minting broken output, an uncoded didwebvh-ts error, or a much later `CEL_DID` failure. A valid mixed-case, padded or explicit-port domain succeeds and is normalized: republishing with the same `example.com:443` or `example.com:08080` input now succeeds (previously the first publish minted `%3A443`/`%3A8080` while storage used `URL#host`, so the republish failed `ASSET_WEBVH_BINDING`), and `createDIDWebVH({ domain: "example.com:443" })` mints a portless DID. Identity seams now reject single-label hosts and IPs that `createDIDWebVH`/`createDIDOriginal` previously minted or failed uncoded. Republishing to a genuinely different host is still rejected with `ASSET_WEBVH_BINDING`.

- b16ca13: `resolveSat` no longer lets an unrelated party permanently block resolution of
  a sat by inscribing their own self-signed history whose `migrate` operation
  targets an unsupported IDNA WebVH domain (`CEL_WEBVH_IDNA`), when that
  candidate arrives before any boundary has been selected for the sat.

  `apply()`'s controller-authority check (`CEL_AUTHORITY`) only proves an entry
  is signed by _some_ controller: with no `prefix` supplied (no boundary
  selected yet), that controller is the candidate's own self-declared `create`
  controller, not this Original's real controller. Treating every
  `CEL_WEBVH_IDNA` throw as an authenticated, poisoning continuation — as the
  pre-existing code did unconditionally — let anyone author a throwaway,
  internally self-consistent history with an invalid IDNA domain and, once
  confirmed at a lower block height/position than the real boundary, flip the
  whole sat's resolution to `unsupported-capability` forever.

  `CEL_WEBVH_IDNA` now only poisons resolution once a boundary has actually
  been accepted (`history !== undefined`), matching the existing
  `CEL_DATA_REFERENCE` guard's `candidateAuthenticatedContinuation` reasoning:
  a pre-boundary candidate remains exactly as ignorable as any other invalid
  one, per `specs/originals-cel-v3-authority.md`'s "does not poison an
  otherwise valid history" rule.

- 67891d3: One WebVH path-segment rule, owned by `@originals/cel`, now guards every `paths`-taking authoring seam.

  `@originals/cel/v3` (and `@originals/sdk/cel`) export `isWebVHPathSegment`, the decoded-segment predicate `parseAssetAlias` applies (non-empty, not `.`/`..`, no `/`, `\`, NUL or leading/trailing whitespace, well-formed UTF-16), and `canonicalWebVHPaths`, which validates a `paths` array, reserves a leading `.well-known` (any case) and returns the DID-spelling segments. `publishToWeb`, `sdk.did.createDIDWebVH`/`migrateToDIDWebVH` and `createDIDOriginal` (and so `@originals/auth`'s `createDIDWithTurnkey`) all use it before signing.

  Behaviour changes: a segment with edge whitespace or a lone surrogate now fails `ASSET_WEBVH_PATH` / `WEBVH_PATH_SEGMENT_INVALID` instead of an uncoded didwebvh-ts `Error` or `URIError`; a colon inside a segment (`a:b`) is accepted and encoded `a%3Ab`; `createDIDOriginal` now percent-encodes its segments and rejects invalid, non-array and reserved `paths` instead of minting a DID `parseAssetAlias` cannot read. `parseAssetAlias` still reads existing `.well-known` DIDs. The unreleased SDK helper `isValidWebVHPathSegment` is removed in favour of the CEL predicate.

- 320b8e2: **`HostedAssets.prepare()` now validates `WebPublicationOptions.paths` at the public seam instead of letting a malformed value reach `WebVHManager`** (#826).

  Previously a non-string `paths` element (e.g. `[123]`) escaped as a raw `TypeError`, a well-typed-but-invalid segment (e.g. `[".."]`) escaped as a plain `Error` instead of a `CelError`, and a non-array `paths` value (e.g. a plain string) was silently iterated character-by-character, producing a corrupted `did:webvh` path with no error at all. `prepare()` now rejects any of these with a `CelError` (`ASSET_WEBVH_PATH`) before any signing/storage work begins, using the same CEL path-segment rule (`canonicalWebVHPaths` / `isWebVHPathSegment` from `@originals/cel/v3`) that `WebVHManager.createDIDWebVH` and `parseAssetAlias` apply.

- 594be92: **`signCredential`, `signCredentialMultiSig`, and `createDIDWebVH` now throw `StructuredError` on caller-input validation failures instead of a raw `Error`** (#711).

  Per CLAUDE.md's public-seam contract ("Use `StructuredError` or the CEL 3 `CelError` contract appropriate to the public seam"), a caller following the SDK's own `catch (e) { if (e.code === 'X') ... }` idiom around these three documented public methods previously got `undefined` for `.code` on a validation failure — indistinguishable from an unrelated error such as a network failure.

  - `CredentialManager.generateProofValue` (the legacy fallback path `signCredential` uses when the verification method isn't a resolvable `did:`) now wraps a malformed `privateKeyMultibase` as `StructuredError('INVALID_KEY', ...)`, the same code `LifecycleManager` already uses for this failure mode.
  - `MultiSigManager.assertEd25519SignerKey` (used by `signCredentialMultiSig`) now throws `StructuredError('INVALID_KEY', ...)` for a malformed signer key and `StructuredError('MULTISIG_ED25519_REQUIRED', ...)` for a non-Ed25519 signer key.
  - `WebVHManager.createDIDWebVH`'s caller-input validation now throws typed errors: `WEBVH_PATH_SEGMENT_INVALID`, `WEBVH_PREROTATION_EXTERNAL_SIGNER_UNSUPPORTED`, `WEBVH_VERIFICATION_METHODS_REQUIRED`, `WEBVH_UPDATE_KEYS_REQUIRED`, and `WEBVH_VERIFIER_REQUIRED` — the last reusing the exact code `identity-operations.ts`'s `resolveVerifier` and `updateDIDWebVH` already use for the identical sign-only-signer-without-verifier condition, so all three DID write paths share one error contract for this failure.
  - `assertEd25519WebVHUpdateKeys` (the shared Ed25519-only `updateKeys` guard used by `createDIDWebVH`'s `externalSigner` path and every rotation/recovery entry) now throws `StructuredError('WEBVH_UPDATE_KEY_INVALID', ...)` for a malformed multikey and `StructuredError('WEBVH_UPDATE_KEY_NOT_ED25519', ...)` for a non-Ed25519 key, instead of a raw `Error`.

  Internal/dependency-invariant failures in these same files (e.g. a broken `didwebvh-ts` module load, or a malformed document returned from it) are unchanged — they aren't a caller-input mistake, so aren't part of this typed-error contract.

- f246be0: **`createDIDOriginal` and `updateDIDOriginal` now reject a blank/whitespace-only `domain` with `WEBVH_DOMAIN_REQUIRED`, matching `DIDManager`'s existing guard** (#678).

  `#531` made `DIDManager.createDIDWebVH`/`migrateToDIDWebVH` refuse to guess a did:webvh domain: an omitted or blank domain throws `WEBVH_DOMAIN_REQUIRED` rather than silently minting an unresolvable DID. The standalone `createDIDOriginal`/`updateDIDOriginal` helpers in `packages/sdk/src/did/identity-operations.ts` — also exported as static `OriginalsSDK.createDIDOriginal`/`updateDIDOriginal` on both the default (CEL 3) and previous-format SDKs — were a second, independent call path into `didwebvh-ts` that did not share that guard:

  - `createDIDOriginal({ domain: "   " })` silently minted a permanent `did:webvh` with literal unencoded spaces embedded in its identifier instead of failing loudly.
  - `updateDIDOriginal({ domain: "   " })` had the same defect on the move/rotation path.
  - `updateDIDOriginal({ domain: "" })` silently swallowed the move as a no-op (didwebvh-ts's internal `options.address || options.domain` treats `""` as falsy) instead of erroring — the caller got a normal success result with the DID's location unchanged.

  Both helpers now validate a supplied `domain` with the same `requireWebVHDomain` guard `DIDManager` uses (now exported from `did/DIDManager.js`), before any signing work. `HostedAssets.prepare()` (`packages/sdk/src/v3/hosted.ts`) had a sibling gap — its `!options.domain` check treated a whitespace-only domain as "explicit" and let it through to fail later, mid-mint, with the wrong error code (`CEL_DID` instead of `WEBVH_DOMAIN_REQUIRED`); it now rejects blank/whitespace domains up front with the correct code too.

  An explicit, non-blank domain continues to work exactly as before on all three paths; `updateDIDOriginal` with `domain` omitted entirely still updates without requiring one.

- 5153d0d: **Fix: satpoint comparisons now normalize hex casing on both sides, instead of only one.** (#733)

  `prepareBitcoinPublication`'s identity-sat alignment check (`packages/sdk/src/v3/bitcoin.ts`) lowercased only the caller-supplied funding UTXO's txid before comparing it against the configured `SatProvider`'s reported `ownership.satpoint`, which carries no casing contract of its own. A provider or caller-supplied `Utxo.txid` that used a different hex letter case than the other side happened to use caused a spurious `ASSET_SAT_ALIGNMENT` failure for a funding input that genuinely was the identity sat's current holder.

  `resolveSat`'s independent-ownership cross-check (`packages/cel/src/v3/publications.ts`) had the same one-sided gap: an independent enumeration source's `ownership.satpoint` was compared to the primary snapshot's with strict, case-sensitive equality.

  Both now compare through a new shared `normalizeSatpoint` export (`@originals/cel/v3`), which lowercases only the txid component of a well-formed `<64-hex-txid>:<vout>:<offset>` satpoint and leaves any other value unchanged, so a genuinely malformed or differing satpoint still fails comparison.

- Updated dependencies [335abad]
- Updated dependencies [352e5a2]
- Updated dependencies [66a9944]
- Updated dependencies [a72b030]
- Updated dependencies [42cad62]
- Updated dependencies [5ca171e]
- Updated dependencies [7acca1c]
- Updated dependencies [2cb1f4f]
- Updated dependencies [2a51556]
- Updated dependencies [12f605e]
- Updated dependencies [335469a]
- Updated dependencies [b210e71]
- Updated dependencies [810ec9a]
- Updated dependencies [d813344]
- Updated dependencies [b4a7fcf]
- Updated dependencies [46337ab]
- Updated dependencies [038895a]
- Updated dependencies [dd84574]
- Updated dependencies [730f295]
- Updated dependencies [ea5d573]
- Updated dependencies [9755861]
- Updated dependencies [82bd3a3]
- Updated dependencies [f01d5e6]
- Updated dependencies [80ccadf]
- Updated dependencies [e74afb4]
- Updated dependencies [1e57416]
- Updated dependencies [6bf9f2d]
- Updated dependencies [1ad78a0]
- Updated dependencies [de27b01]
- Updated dependencies [fb0877f]
- Updated dependencies [67439b6]
- Updated dependencies [29290f7]
- Updated dependencies [a16d05e]
- Updated dependencies [75f31c2]
- Updated dependencies [1536a76]
- Updated dependencies [b9ed515]
- Updated dependencies [b16ca13]
- Updated dependencies [6c74745]
- Updated dependencies [67891d3]
- Updated dependencies [42df5c7]
- Updated dependencies [5153d0d]
  - @originals/cel@2.0.0

## 3.0.0

### Major Changes

- d7da21e: Resolve CEL 3 asset bytes and Bitcoin DID authority from the same fresh complete
  sat snapshot. Expose provider-qualified chain, deactivation and ownership results;
  fail closed on unavailable or inconsistent evidence and recheck network recovery.
- a8fe507: **CEL proofs no longer claim to be W3C Data Integrity.**

  Every CEL proof carried `type: "DataIntegrityProof"`, asserting that a conforming Data Integrity implementation could verify it. None can. The cryptosuite is ours and unregistered, so a conforming verifier reads past the type, fails to recognise the suite, and rejects — naming the envelope after the spec only moved that discovery one field later. Plan 042 already fixed this for the `cryptosuite` field; this does the same for `type`, which is the field a reader looks at first.

  ```
  CEL_PROOF_TYPE        = 'OriginalsCelProof'   — written from now on
  CEL_PROOF_TYPE_LEGACY = 'DataIntegrityProof'  — accepted on READ, permanently
  ```

  Carried by every proof in a CEL log: the controller's event signatures and the `bitcoin-ordinals-2024` witness attestations alike. Both are Originals constructions; neither is Data Integrity. Genuine W3C credential proofs (`eddsa-rdfc-2022`, `bbs-2023`) are untouched and keep the W3C type — those really are conformant.

  This renames a claim. It does not change which bytes are signed, and no cryptography moves.

  **Logs sealed before this change keep verifying.** They cannot be re-signed, so `DataIntegrityProof` remains accepted on read, forever. External artifacts written by other implementations — a competing anchoring's did:btco document — may carry it too.

  **Accepting both labels opens no door.** The type is not a dispatch key: the cryptosuite selects the preimage, and since 042 the proof configuration — `type` included — is inside the signature. So relabelling a current-suite proof to the legacy type breaks it, and relabelling a legacy proof to the new one breaks it as well. Both directions fail closed, which is what made this shippable rather than a downgrade vector.

  `CEL_PROOF_TYPE`, `CEL_PROOF_TYPE_LEGACY`, `CEL_PROOF_TYPES` and `isCelProofType` are root exports of both packages, alongside the existing suite constants.

  **Breaking:**

  - New CEL proofs carry `type: 'OriginalsCelProof'`. Anything matching on the literal `'DataIntegrityProof'` must accept both — use `isCelProofType`.
  - This applies to witness proofs as well as event proofs.

  Reading is strictly widened, so nothing already minted breaks.

- d7da21e: Make CEL 3 the default asset lifecycle. Publish verified resource bytes with a separate WebVH method log, resolve Bitcoin identities from complete fresh sat evidence, and construct full boundary or accepted-head delta inscriptions. Persist exact signed commit/reveal pairs before broadcast and resume ambiguous submissions without creating a new identity or transaction pair. The landing creator uses the same public APIs and retains prepared publications across reloads.

  Breaking: require an explicit hosted domain and an application-controlled signer; remove previous asset/manifest and holder-authorized mutation semantics. Controller rotation, possession and observed chain state are separate. See packages/sdk/V3.md and the CEL 3 profile specifications for migration and provider requirements.

- d7da21e: Make CEL 3 the default SDK asset API, with serialized mutations, byte-bound resource
  versions, explicit draft recovery, matching public types, and a local-only CLI.
  Remove previous asset writers/verifiers from the SDK entry points and preserve
  standalone identity utilities. The landing creator uses the same CEL 3 public
  asset and publication contracts.
- 6e6bc3d: **BREAKING: did:peer support is removed entirely.** No creation, no resolution, and — unlike earlier releases — no verifier read path. `@aviarytech/did-peer` is no longer a dependency of either package.

  - **Verifier (`@originals/cel`)**: a did:peer DID is refused wherever a self-certifying DID is checked — genesis controllers, legacy `data.did` bindings, rotateKey targets, and committed `data.author` values all fail closed (empty key set, never a resolver fallback). Pre-existing logs whose genesis or rotation chain names a did:peer DID **no longer verify**. `validateDID` no longer accepts `did:peer:…` — and now accepts `did:key:…`, the protocol's only self-certifying method.
  - **SDK (`@originals/sdk`)**: `DIDManager.resolveDID` returns null for did:peer (unsupported method, no fabricated stub); the credential documentLoader no longer treats did:peer as self-certifying, so legacy did:peer credentials no longer verify (registry fallback is did:key-only); `loadAsset` / `resolveAssetFromSat` refuse any log whose current controller is not a did:key with a clear error, and a post-anchor append under a non-did:key signing VM throws `CEL_APPEND_FAILED` before anything is appended or inscribed.

- 6e6bc3d: **BREAKING: the non-cooperative rotation path (#366) is removed.** Holding the anchoring sat grants no control of an asset's key set: a `rotateKey` whose controller proof is not authorized by the current key lineage now always fails verification, even when it carries a fully verified reinscription witness on the anchored sat. The sat proves ownership and gates the right to append (see the sat-gated-appends entry in this same release) — it never buys the identity slot.

  Removed APIs:

  - `sdk.lifecycle.authorizeSigner(...)` (`@originals/sdk`) — the write side of the deleted path (a self-signed rotation plus reinscription witness). There is no replacement call: the cooperative `rotateBtcoKeys` (signed by the outgoing controller) is the only rotation. The capability the removal takes away — a buyer establishing their own authoring key without the seller's signature — ships in this same release as sat-gated appends (`asset.appendStatement`): a sat holder appends with their own key directly, with no rotation and no key-set change.
  - `EventVerification.nonCooperativeRotation` (`@originals/cel`) — rotations are only ever cooperative now, so the field is meaningless.

  Documented consequence: **the controller key lineage is frozen once an asset is inscribed.** A creator who loses the post-migrate controller key can no longer rotate it away; pre-anchor rotation is unaffected.

- e718ad4: Preserve resource bytes throughout the SDK and add the CEL 3 core and a real local regtest journey.

  **SDK migration:** runtime resource content is now `Uint8Array`; creation inputs still accept text and encode it once as UTF-8. Decode returned text explicitly with `TextDecoder`, and call `asset.serialize()` before JSON serialization. AssetEnvelope version 2 encodes inline content as canonical base64; the loader still reads version-1 UTF-8 envelopes and emits version 2 on serialization. Hashes, sizes, publication and inscription use the original bytes. The SDK also exports an explicit loopback-only `RegtestProvider` and resolves btco asset and DID reads through the verified asset path.

  **CEL core:** add `@originals/cel/v3` and the root `celV3` namespace for the selected CCG application profile, with strict JSON/CBOR encoding, Data Integrity signatures, one controller-history verifier and an on-sat snapshot fold. Existing package-root APIs remain available. The SDK mutation APIs, WebVH publisher, Bitcoin writer and live regtest journey still use the preceding CEL representation; migrating those callers is separate work.

  **Landing:** preserve uploaded bytes through hosting and inscription, and persist signed commit/reveal pairs before broadcast so retries can recover from rejected reveals, lost commit responses and early reorganizations. Retire recovery records after six confirmations; this is an operational retention policy, not a finality guarantee. Add a disposable local regtest journey covering those recovery paths.

- d7da21e: Upgrade JSON-LD processing to version 9 so published SDK installations use the
  maintained Undici 6 HTTP client. Retained VC utilities use corrected RDFC-1.0
  control-character escaping and complexity limits; affected older credentials may
  need reissuing. CEL 3 event histories use independent canonicalization.
- 6e6bc3d: **BREAKING: sat-gated appends and the creator-vs-holder entry split.** Authority over a CEL splits at the btco anchor: before the migrate, the key decides (unchanged); after the migrate, the sat decides. A post-anchor event is authorized iff it commits its author's key in `data.author` (inside the chain digest), its single controller proof is that author's key, and it carries a fully verified `bitcoin-ordinals-2024` witness proof on the anchoring sat whose inscription strictly postdates the current anchor. The signer does NOT have to be in the authorized key set, and appending never modifies it.

  Verifier (`@originals/cel`):

  - Post-anchor `rotateKey`, `deactivate`, and `migrate` are rejected outright, and `transfer` events are rejected ANYWHERE, in any shape — there is no transfer event in the model (ownership is the sat, moved by a Bitcoin transaction) and no legacy transfer-bearing log to read. Off-chain post-anchor appends — including the witness-acknowledgment updates earlier SDK versions wrote — no longer verify.
  - Entries are classified: creator entries (signed by the genesis controller or a pre-anchor rotation — the authenticity claim) vs holder entries (post-anchor writes by the sat holder — chain of custody). Holder entries carry an ALLOWLISTED data shape (`author`/`statement`/`occurredAt`/`links`/`ext`); anything else fails the log. New public surface: `EventVerification.authorKey`/`authorClass`, `VerificationResult.creatorKeys`/`holders`, `AssetState.custody`/`holders`, and the pure display fold `classifyLogEntries`.
  - `options.verifier` is documented as UNSAFE for btco logs: none of the on-chain authority machinery runs on that path.
  - **Fail-closed on a bad holder entry is deliberate**: a post-anchor holder append that breaks the data allowlist or fails the sat gate fails the WHOLE log, permanently — not just that entry. The sat holder owns the sat, so inscribing junk destroys their own asset's provenance; the genesis authenticity claim remains readable in the on-chain prefix before the junk entry. There is no partial-verification mode.

  SDK (`@originals/sdk`):

  - `rotateBtcoKeys` always throws `KEY_ROTATION_NOT_PERMITTED`: a did:btco asset is definitionally past the anchor, so its output could never verify again. The controller key lineage is frozen at inscription time.
  - Post-inscription witness-acknowledgment appends are no longer written (they would invalidate every new log). Serialized envelopes or hosted logs from earlier versions that carry a post-migrate acknowledgment update no longer verify — re-serialize from the chain (`resolveAssetFromSat`) to obtain the clean on-chain log.
  - New `asset.appendStatement({ statement?, occurredAt?, links?, ext? }, { signer? })`: the sat holder's write. The append path signs with the caller's configured signer even when its key is not in the log, commits `data.author`, and refuses holder authenticity claims locally (`CEL_HOLDER_FIELD_NOT_PERMITTED`) before anything is inscribed or paid.
  - `resolveAssetFromSat` now also returns `owner` — the sat's current holder, read live from the provider's owner index at call time, never cached; unset when no owner index exists.
  - `ProvenanceChain.custody` + `ProvenanceQuery.custody()` expose the holder chain; `replayProvenance` folds holder entries into `custody`, never into `resourceUpdates`.

- 6e6bc3d: **BREAKING: legacy compatibility paths are removed — the protocol starts fresh.** There is no legacy data to support, so the transitional read/write paths are gone rather than maintained:

  - **`transfer` events are rejected anywhere, in any shape** (`@originals/cel`). The v0/v1 distinction and the pre-anchor v0 read path are deleted: ownership is the sat, moved by a Bitcoin transaction, never a log event, and no v0 log exists to read. Any log carrying a `transfer` entry fails verification.
  - **Genesis lineage is `data.controller` only.** The classification and custody folds (`classifyLogEntries`, `beginCustodyFold`, the landing's custody view) no longer fall back to legacy `data.creator`/`data.did` or the create proof's VM; a genesis without `controller` has no lineage, so nothing can make a post-anchor authenticity claim on such a log. The `genesisLineageDids` helper (added in this same release cycle) is removed.
  - **Resource URLs are multibase-multihash only** (`@originals/sdk`). The raw-sha256 legacy segment ("ud…") is never written: the dual-write and the `legacyResourceUrlCompat` config flag are removed, publish/update write exactly one key per resource version, and `parseResourcePathSegment` is deleted (nothing reads segments back — the canonical segment IS the key). The landing host serves exact keys with no alternate-form fallback.
  - **`classifyLogEntries` agrees with the verifier on rejected entries**: a post-anchor non-`update` entry is classed `unattributed` regardless of lineage — the display fold never labels an entry "creator" that the verifier rejects.

- **Security:** BBS+ selective disclosure now fails closed. Both no-key paths threw away the caller's privacy intent while reporting success.

  `deriveSelectiveProof` fell back, for any credential without a `bbs-2023` proof, to returning the credential **unchanged** while listing the undisclosed paths in `hiddenFields`. A caller who trusted that report and forwarded `result.credential` published every field it claimed to withhold. It now throws `BBS_BASE_PROOF_REQUIRED`.

  `prepareSelectiveDisclosure` had the matching hole: given no key pair it returned a "metadata-only" result — the credential untouched, pointer arrays attached — which read as success but created no proof, so nothing could ever be derived from it. It now throws `BBS_KEY_REQUIRED`.

  These combined into one trap: the example in `docs/LLM_AGENT_GUIDE.md` passed no key, so it demonstrated the metadata-only path, and a reader following it got a credential with no proof and then a "derived" result that redacted nothing. The example is corrected to show the real flow.

  **Breaking:** calls that previously resolved now throw. Any code relying on either fallback was not performing selective disclosure — it was either producing an unusable credential or leaking. Pass a BBS+ key pair to `prepareSelectiveDisclosure` and derive from its output.

  Note the SDK still cannot generate BLS12-381 keys (`KeyManager` covers ES256K / Ed25519 / ES256), so issuers must bring their own via `@digitalbazaar/bbs-signatures`; `multikey.encodePublicKey(publicKey, 'Bls12381G2')` encodes it for the DID document. The documented example shows this.

- **`Buffer` is purged from every public signature — the API speaks `Uint8Array`** (plan 044).

  `Buffer` is a Node global; any browser consumer without a bundler shim got `ReferenceError` the moment a Buffer-typed path executed. Public signatures now use `Uint8Array` throughout, and the browser-reachable entry points (`index`, `LifecycleManager`, `OriginalsAsset`, `cel`) no longer construct Buffers at runtime.

  **Signature changes** (callers passing `Buffer` still compile — `Buffer` extends `Uint8Array`; code that called Buffer methods on _returned_ values must convert):

  - `Signer` and all four implementations (`ES256KSigner`, `Ed25519Signer`, `ES256Signer`, `Bls12381G2Signer`): `sign`/`verify` take and return `Uint8Array`. The returned signature is no longer a `Buffer` instance — use `Buffer.from(sig)` in Node if you need one.
  - `OrdinalsProvider` (and every shipped provider): `createInscription({ data })`, `InscriptionParts`, and returned/`getInscriptionById` `content` are `Uint8Array`. Decode text content with `new TextDecoder().decode(content)`, not `content.toString('utf8')`.
  - `StorageAdapter.put(data: Uint8Array | string)` and `StorageGetResult.content: Uint8Array`.
  - `OrdinalsInscription.content?: Uint8Array` (`types/bitcoin`).
  - `ResourceManager.createResource` / `updateResource` / `hashContent` accept `Uint8Array | string`.
  - `KeyManager.encodePublicKeyMultibase(publicKey: Uint8Array, …)` / `decodePublicKeyMultibase` returns `{ key: Uint8Array, … }`.
  - `LifecycleManager.estimateAppendCost` `content` option: `string | Uint8Array`.

  Internal Node-only paths (transaction building, CLI, server providers) still use `Buffer` where appropriate — the guarantee is about the public surface and the browser-reachable graph.

- **The CEL cryptosuite is renamed, and the proof configuration is now signed** (plan 042).

  CEL proofs were labelled `eddsa-jcs-2022`, but the construction was not that suite. There was no hashing step, and the proof configuration was deliberately excluded from the signature. Two consequences, both now fixed:

  **The name promised interop it could not deliver.** A conforming Data Integrity implementation could never verify an Originals CEL proof, nor could we verify theirs, while the label said otherwise. New proofs carry `originals-cel-ed25519-jcs-v1` — a bespoke name that claims exactly what it does.

  **The proof configuration was unattested.** Because the signature covered only the event, `created`, `verificationMethod`, `proofPurpose` and even `cryptosuite` were editable after the fact without invalidating anything — a freely forgeable timestamp inside a structure whose entire purpose is tamper-evidence. The signing input is now `sha256(JCS(proofConfig)) || sha256(JCS(event))`, mirroring the Data Integrity hashing step.

  Binding the configuration is also what makes the migration safe. The verifier dispatches on the suite label, and the two constructions cannot be swapped: relabelling a pre-042 proof to the new suite fails (its signature never covered the configuration), and downgrading a new proof to the old label fails too (the old preimage is not what was signed). Both directions fail closed, so an attacker cannot pick whichever ruleset suits them.

  **Logs sealed before this change keep verifying.** They cannot be re-signed, so `eddsa-jcs-2022` remains accepted on READ — permanently, and never written again. Such logs necessarily keep their original weakness: editing `created` on a pre-042 proof is still undetectable, which is precisely why the construction changed. Externally produced artifacts (a competing anchoring's did:btco document, written by another implementation) may also still carry the old label.

  `celProofSigningInput`, `canonicalizeEvent`, `CEL_CRYPTOSUITE`, `CEL_CRYPTOSUITE_LEGACY`, `verifyDidKeyProof` and `structuralCheckReason` are now root exports, so an external signer or verifier can produce and check the exact bytes without reverse-engineering them.

  **Breaking:**

  - New CEL proofs carry `cryptosuite: 'originals-cel-ed25519-jcs-v1'`. Anything matching on the literal `'eddsa-jcs-2022'` must accept both.
  - `signingInput.celEvent(entry)` now takes the proof configuration as a second argument: `signingInput.celEvent(entry, proofConfig)`. A signer that ignores it produces a proof that fails at seal time rather than silently later.
  - Third-party CEL signers must build the proof configuration first and sign over it. Seal-time self-verification (plan 034) catches implementations that have not migrated, at the call site.

- **Custody is required, and a provenance append that cannot be signed now fails loudly** (plan 041).

  Two defaults are inverted. Both used to produce assets that looked fine and were quietly broken.

  **`createAsset` requires somewhere to keep the controller key.** Without a signer or a keyStore the freshly generated key was discarded at mint, so the asset could never author another event — `publishToWeb` and `inscribeOnBitcoin` would still "succeed" while omitting their provenance events. That was the default, and the shape of the documented quickstart. It now throws `NO_CUSTODY` naming every way to supply custody. `{ controller: 'ephemeral' }` is the explicit opt-in for a genuinely write-once asset; it still verifies, it simply can never gain another event. It is honoured even when a keyStore is configured — the generated key is not persisted, and no `key:unpersisted` event fires, because that event signals custody lost by accident and this was requested.

  **A lifecycle operation that cannot sign its own event throws `CEL_APPEND_FAILED`** instead of emitting `cel:append-skipped` and carrying on. An operation has not succeeded if the log is missing the migration it just performed. The old behavior is available per call (`{ onAppendFailure: 'skip' }` on `publishToWeb`, `inscribeOnBitcoin`, `rotateBtcoKeys`, `addResourceVersion`) or globally (`config.onAppendFailure`), and still emits `cel:append-skipped`.

  One exception, deliberately: `NO_CEL_LOG` — a legacy pre-CEL asset with no chain to append to — always degrades. No configuration could give such an asset a log, so gating on it would refuse to operate on them at all, which is a different and much harsher policy than "you have a log but cannot sign it".

  **`rotateBtcoKeys` accepts `incomingSigner`.** The post-rotation witness acknowledgment folds to the NEW controller, so the outgoing signer cannot sign it. Without this a remote-custody rotation completed but dropped its acknowledgment — the last silently-dropped event in the lifecycle. The acknowledgment remains non-gating.

  **`config.keyStore` is honoured however the manager is constructed.** `OriginalsSDK.create` destructured `keyStore` out of the config it passed downstream, so anything reading custody from the config — including a `LifecycleManager` built directly from it — saw none. `KeyStore` is also now documented as key _persistence_ rather than a signing authority; prefer `signer` for authorship.

  **Breaking:**

  - `createAsset` / `createDraft` throw `NO_CUSTODY` unless a signer, a keyStore, or `{ controller: 'ephemeral' }` is supplied.
  - `createAsset` throws `CONTRADICTORY_CUSTODY` when given both `options.signer` and `{ controller: 'ephemeral' }` — a signer makes the asset authorable by that key, which is the opposite of write-once, and silently honouring either instruction would be a guess. An _ambient_ `config.signer` is different: a per-call ephemeral controller simply overrides it.
  - `publishToWeb`, `inscribeOnBitcoin`, `rotateBtcoKeys` and `addResourceVersion` throw `CEL_APPEND_FAILED` where they previously degraded. Pass `onAppendFailure: 'skip'` for the old behavior.

  Callers relying on the old defaults were, in every case, producing assets whose provenance logs were missing events they believed had been recorded.

- **Four silent signing failures are now loud.** Each one produced a plausible signed artifact that the SDK's own verifier rejected, with no error at sign time — so the failure surfaced arbitrarily far from its cause, often after an asset was already inscribed.

  **CEL proofs are verified before they are sealed.** `createEventLog` / `appendEvent` checked only that the signer returned something proof-shaped. A signer using the wrong preimage sealed a genesis whose `did:cel` derived fine, whose log looked well-formed, and which could never verify. Both now verify the proof against its own `did:key` verification method before sealing it — offline, one Ed25519 verify per append. Set `{ verifyOnSign: false }` only to deliberately construct an invalid log, e.g. a tamper-detection fixture.

  **The CEL cryptosuite whitelist matches what the verifier can check.** The structural validator admitted `eddsa-rdfc-2022` while the dispatcher failed it closed — a suite the validator accepted but that could never verify. Verification failures now also carry a reason (`unsupported cryptosuite`, `signature mismatch`, `no resolver for <vm>`) instead of a bare "Verification failed".

  **`signCredentialWithExternalSigner` signs the bytes the SDK computed.** It hardcoded `cryptosuite: 'eddsa-rdfc-2022'` and then called `signer.sign({document, proof})`, letting the signer choose its own canonicalization. Every didwebvh-shaped signer chooses JCS, so the proof was labelled RDFC and signed over JCS bytes: **no credential signed this way could ever verify.** The SDK now canonicalizes and hashes (RDFC-2022) and the signer signs exactly those bytes via `ExternalSigner.signBytes`. It also binds the signing key to the credential's stated issuer, matching the local-key path.

  **`CredentialManager` requires a `DIDManager`.** Without one, Data Integrity proofs fell through to a legacy digest path that no DI proof can satisfy, so `verifyCredential` returned a `false` indistinguishable from a bad signature.

  **Breaking:**

  - `ExternalSigner` implementations used with `signCredentialWithExternalSigner` must implement `signBytes(data)`. A `sign()`-only signer now throws `EXTERNAL_SIGNER_SIGNBYTES_REQUIRED` rather than emitting an unverifiable credential — such credentials never verified, so no working code depended on this.
  - `new CredentialManager(config)` now throws `DID_MANAGER_REQUIRED`; pass a `DIDManager`, or use `sdk.credentials`.
  - Signers producing proofs over the wrong preimage now throw at append time instead of writing an unverifiable event.
  - Credentials whose `issuer` is not controlled by the signing key now throw `ISSUER_BINDING_MISMATCH` at sign time.

  The published `packages/sdk/README.md` also documented `did:peer` as the creation layer (it is `did:cel`) and advertised Turnkey/KMS/HSM support the authorship path does not have. It now carries a **Custody** section making `keyStore` step zero and naming both degrade signals, `key:unpersisted` and `cel:append-skipped`.

- **Packaging: tree-shakeable entry, curated `exports`, test doubles moved to `/testing`** (plan 043).

  The package is no longer hostile to bundlers, and the export surface now matches what a remote-custody integrator needs instead of what the repo happened to contain.

  - **`"sideEffects": false`.** The root entry's side-effect-only `import './crypto/noble-init.js'` is gone; the noble sync-hash configuration now happens explicitly (an idempotent `initNobleCrypto()` call) inside the modules that use sync noble APIs (`crypto/Signer.ts`, `did/KeyManager.ts`). A bundler can now drop the ~150-module graph (jsonld included) when you only import types. If you imported the SDK purely for its import-time noble setup, call the exported `initNobleCrypto` — but no SDK path requires you to.
  - **Curated `exports` map.** The 11 internal `./dir/*` wildcards are gone; every internal file is no longer a semver commitment. The supported entry points are now exactly: `.` (root), `./cel` (browser-safe genesis entry), `./testing` (test doubles), `./types`, and `./package.json`. Deep imports like `@originals/sdk/crypto/Multikey` no longer resolve — everything public is exported from the root (e.g. `multikey`).
  - **Test doubles off the root.** `OrdMockProvider` and `FeeOracleMock` moved from the root entry to `@originals/sdk/testing`. Update imports: `import { OrdMockProvider, FeeOracleMock } from '@originals/sdk/testing'`. Production bundles no longer carry mock providers.
  - **Remote-signer toolkit added to the root:** `Verifier` (issuer-bound credential verification), `EdDSACryptosuiteManager` (shared signing-input construction), `createDocumentLoader` (JSON-LD loader bound to a `DIDManager`), and `currentControllerVm` (fold a CEL log to the current controller's verification method; also exported from `./cel`).
  - **Dropped from the root:** `withRetry`/`RetryOptions` (`utils/retry`) and `CircuitBreaker`/`withCircuitBreaker` (`utils/circuit-breaker`). These are internal infrastructure, not Originals API; vendor your own if you depended on them.

- **Remote custody can author assets.** Turnkey, KMS, HSM, MPC and passkey backends never export a private key, and the SDK's authorship path required one — `KeyStore.getPrivateKey(vmId)`. Any such backend was locked out of the recommended tier entirely.

  **One signer interface.** `OriginalsSigner` is three members — `verificationMethodId`, `publicKeyMultibase`, and `signBytes(bytes)` — the smallest capability a custody backend can offer. The SDK canonicalizes and hashes; the signer only ever signs opaque bytes. It is accepted on `OriginalsConfig` and per call on `createAsset`, `publishToWeb`, `inscribeOnBitcoin`, `rotateBtcoKeys`, `authorizeSigner` and `addResourceVersion`. Adapters convert in both directions: `signerFromKeyPair`, `signerFromKeyStore`, `signerFromExternalSigner`, `toCelSigner`, `toExternalSigner`.

  **The provenance leak this closes:** `publishToWeb` accepted an `ExternalSigner`, but that signer only authorized the did:webvh log. The asset's own CEL `migrate` event was appended by a keyStore-only path, so a remote-custody caller doing everything right got a published asset whose provenance log was **missing its migration event** — reported as success. Every authorship append now accepts the configured or per-call signer.

  **One signing-input namespace.** `signingInput` exposes the four (and only four) preimages this SDK signs: `celEvent`, `witness`, `didWebvh`, `credential`. Every internal signing path routes through it, so "which bytes do I sign?" has one answer and the four cannot drift apart. Note `didWebvh` delegates to didwebvh-ts's own `prepareDataForSigning` — it is `sha256(JCS(proof)) || sha256(JCS(document))`, not JCS over the pair, and reimplementing it by hand produces proofs that never verify.

  **A conformance harness.** `assertSignerConformance(signer)` lets any custody backend prove its implementation before shipping, and `MockRemoteSigner` (signBytes-only, no key export) exercises the full create → publish → inscribe → rotate flow in the SDK's own tests. No test previously exercised a non-exporting backend, which is why this went unnoticed.

  **`@originals/auth`:** both Turnkey signers now implement `signBytes` via a single shared `turnkeySignBytes` primitive, so a Turnkey key satisfies `OriginalsSigner` and can author CEL events and sign credentials — not only did:webvh logs. The byte-level code already existed, duplicated across the two signers and kept in sync by comment.

  Custody is explicit at every append: a signer passed to `createAsset` is **not** retained on the asset. An asset holding a signer handed to it once is hidden state that outlives the call — a session-backed signer (a Turnkey browser session) goes stale inside it, and a serialized/reloaded asset has no binding at all. Later appends take a signer per call, or fall back to `config.signer`.

  **Breaking:**

  - `@originals/auth`'s root entry no longer re-exports `./server`. Importing so much as a type from `@originals/auth` pulled `jsonwebtoken`, `@turnkey/sdk-server` and Express into browser bundles. Import server utilities from `@originals/auth/server` and client utilities from `@originals/auth/client`; the root now exports types plus `turnkeySignBytes`, which is browser-safe (hex via @noble/hashes, no `Buffer`).
  - `ExternalSigner`, `CelSigner`, and using a `KeyStore` as a signing authority are deprecated in favour of `OriginalsSigner`. They still work; removal is a later release. `KeyStore` remains supported for key _persistence_.
  - The Turnkey signers' "no signature returned" error message is now one shared string naming the expected `activity.result.signRawPayloadResult.{r,s}` shape.

  Also adds `base58AddressToEd25519Multikey`: custody backends hand back an address, not a Multikey, and Turnkey's Ed25519 accounts use `ADDRESS_FORMAT_SOLANA` — base58 of the raw key, with no multicodec header. Building `did:key:${address}` from it yields something that is not a valid did:key, a mistake consumers kept re-deriving.

### Minor Changes

- 09ce651: Support multi-input funding for inscriptions, and stop the commit builder from silently dropping a caller's UTXO.

  `inscribeOnBitcoin` now accepts `fundingUtxos: Utxo[]` (the singular `fundingUtxo` stays as a one-element shorthand). The identity satoshi is pinned to the first funding UTXO and re-asserted against the built and signed transaction, rather than being implied by there being exactly one input.

  This closes a latent funds-safety bug: `createCommitTransaction` selects value-descending and stops once the target is covered, so passing a caller-ordered set could drop the identity UTXO entirely and inscribe on the wrong satoshi. The new `exactUtxos` mode spends the caller's exact set in the caller's exact order and fails closed rather than narrowing.

  `OrdinalsProvider.submitInscription` gains a `fundingUtxos` array carrying every funding input in order, so an implementation persisting for recovery can claim all of them. The change is additive: the singular `fundingUtxo` stays required and keeps mirroring the identity input, so existing implementations continue to compile.

  Also fixes a commit-builder dead end that a fundable set could hit. The final fee was priced against an output count re-derived from the estimated fee rather than the count the funding check was made against; above roughly 17.6 sat/vB (P2WPKH change) a surplus that clears dust flipped the transaction back to two outputs and threw `Outputs exceed inputs`. The builder now reuses the planned output count, absorbing a surplus too small to make a viable change output into the fee.

- 71c81f3: Real-BTC hardening for the sat-selected inscribe path.

  - **BIP-125 RBF on every built input**: the commit and reveal builders (and
    the landing faucet's funding tx) now set sequence `0xfffffffd` instead of
    @scure/btc-signer's final-sequence default, so a fee-spiked commit is
    replaceable rather than parked. `RBF_SEQUENCE` is exported from the commit
    builder. Note the reveal signals RBF but is **not** replaceable in practice:
    its signing key is ephemeral and never persisted, so a wedged reveal is
    recovered by rebroadcast (automatic — see the landing app's list poll) or
    bumped by CPFP on its postage output, never by replacement.
  - **Atomic `submitInscription` seam on `OrdinalsProvider`** (optional): when a
    provider implements it, `inscribeOnSat` submits the signed commit+reveal
    pair in ONE call instead of two sequential `broadcastTransaction` calls,
    letting the implementation persist both transactions durably BEFORE
    anything is broadcast — the stranded-funds fix: a caller that dies between
    commit and reveal can no longer orphan the committed funds. A failed submit
    throws `INSCRIPTION_SUBMIT_FAILED` carrying full recovery data (both signed
    tx hexes, txids, sat, inscription id). Providers without the seam keep the
    existing two-broadcast behavior and `REVEAL_BROADCAST_FAILED` semantics.

- 08b9f17: **Two signer-facing improvements, both from the first real mainnet inscription.**

  **`Utxo.prevTxHex` (optional).** BIP-143 computes a SegWit v0 sighash from
  `witnessUtxo` alone, so the commit builder never attached the previous
  transaction. Some signers require it regardless — Turnkey answers
  `code 3: input N is missing non_witness_utxo for SegWit v0 input`, and hardware
  wallets have long demanded it as their only defence against being lied to about
  an input's value. Supply `prevTxHex` on a funding UTXO and the commit builder
  attaches `nonWitnessUtxo`; omit it and nothing changes.

  It is verified, not trusted: the bytes must hash to the UTXO's `txid`, and the
  output at `vout` must match its value and `scriptPubKey`. An unchecked
  `nonWitnessUtxo` is exactly what the fee-inflation attack substitutes, so a
  mismatch throws rather than being signed.

  **`InscribeOnSatResult.broadcast`.** `submitInscription` already returned
  `'commit_broadcast' | 'reveal_broadcast'`, and `inscribeOnSat` discarded it —
  so callers could not tell a completed pair from a commit-only broadcast where
  the reveal is persisted for rebroadcast. Both are successes, but only one means
  the inscription exists; a UI built on the missing distinction announced an
  inscription and linked to a reveal txid that returned 404.

  A provider that reports no status is treated as complete, which is what it has
  always meant, so existing implementations are unaffected.

- Production providers can now verify btco-anchored did:cel assets end to end (#473).

  `getAnchoringsForDidCel` — the capability `verifyEventLog` requires for #402 first-anchor-wins uniqueness — was implemented only by the `OrdMockProvider` test double, so every btco-anchored asset failed verification (`UNIQUENESS_UNVERIFIABLE`) against `QuickNodeProvider` or `OrdHttpProvider`.

  The contract now has two documented conformance tiers, and the verifier passes the log's own anchored sat as a scope hint (`getAnchoringsForDidCel(didCel, { satoshi })`):

  - **FULL** (a global back-link index, e.g. `OrdMockProvider`): enumerates anchorings on any sat; cross-sat legitimate-duplicate detection via authenticated competitors (#402) works.
  - **SAT-SCOPED** (now implemented by `QuickNodeProvider` and `OrdHttpProvider` via a shared helper): enumerates only the log's own anchored sat, since ord exposes no did:cel back-link index. This proves the claimed anchoring EXISTS on-chain, back-linked and height-confirmed; it does NOT check cross-sat canonicality — behaviourally identical to the already-accepted `didDocument`-omitting degraded mode, so no #402 security property is weakened: uniqueness stays fail-closed and non-opt-in, and sat-scoped providers throw (`ANCHORING_ENUMERATION_UNSCOPED`) rather than fabricate an empty enumeration when called without a scope.

  Backward compatible: existing single-argument implementations of the optional method remain valid.

- Extract the CEL core into `@originals/cel` (plan 044, item 6).

  `@originals/cel` is the browser-safe half of the protocol: create, append, and
  verify Cryptographic Event Logs offline. It carries only `@noble/*`,
  `@scure/base`, `cborg`, and a lazily-loaded `@aviarytech/did-peer` (legacy
  did:peer:4 read path) — no Bitcoin stack, no `jsonld`, no `didwebvh-ts`, no
  Node builtins. Subpath exports: `.` (CEL core + shared primitives: `multikey`,
  `StructuredError`, satoshi validation, DID/proof types), `./encoding`,
  `./cbor`, and `./testing` (`OrdMockProvider`).

  `@originals/sdk` now depends on `@originals/cel` and re-exports everything it
  exported before — the root entry, `@originals/sdk/cel`, and
  `@originals/sdk/testing` surfaces are unchanged, so no consumer imports break.
  The `originals-cel` CLI still ships from the SDK (it drives the full
  OriginalsSDK lifecycle and needs `fs`/`path`). Type-only couplings were cut
  structurally: `BtcoCelManager`/`BitcoinWitness`/`OriginalsCel` now accept a
  `CelBitcoinManager` structural slice (satisfied by `BitcoinManager` as-is) and
  `createDidManagerKeyResolver` a `CelDidResolver` (satisfied by `DIDManager`).

- `addResourceVersion` now hosts the new version's bytes when the asset is published, so a `did:webvh` asset can be updated without its log out-running what the origin serves.

  Recording a new resource version appends a signed `update` event carrying the new `toHash`. For an asset bound to a `did:webvh` that hash implies a resource URL — but nothing ever wrote the bytes there: `publishResources` runs only inside `publishToWeb`. Updating a published asset therefore produced a signed, verifying log that named a file the origin answered with 404. In practice that made post-publish updates unusable, which is why callers were left doing revisions only at `did:cel`.

  The update path now writes the new bytes to exactly the key `publishToWeb` would have used — `{domain}/{userPath}/resources/{multibase(hash)}`. The derivation is shared with `publishResources` rather than duplicated, so the two cannot drift. Earlier versions stay hosted at their own content-addressed keys, so old URLs keep resolving.

  Hosting runs **before** the append, mirroring the `inscribeConfirm` gate's abort-before-mutate rule: if the bytes cannot be hosted, `addResourceVersion` throws `STORAGE_REQUIRED` with the log untouched and no version pushed in memory. The reverse ordering has no clean recovery — the event would already be signed into the chain — whereas the only cost of a later append failure is one unreferenced object at a content-addressed key.

  Unpublished (`did:cel`) assets are unaffected: there is nothing hosted, so nothing to write.

  No new event is emitted: `resource:published` cannot be announced correctly from the update path (it would run inside the append, before the version reaches `asset.resources`), and `resource:version:created` already announces a new version after the push, carrying `toHash`.

### Patch Changes

- d7da21e: Validate inscription reveal bytes consistently in browsers and Node so a valid retained transaction pair can reach submission and recovery without a Buffer type error.
- d7da21e: Read complete sat ownership without requiring the unrelated address-to-outputs index. When an ord-compatible content base URL is configured, preserve raw metadata bytes through its metadata route and distinguish explicit absence from unavailable provider responses.
- d7da21e: Carry forward release-review safeguards: require durable deployed storage and one
  writer per data directory, require explicit playground publication domains, and
  audit the dependency tree in CI.
- **`originals-cel inspect` no longer prints `[object Object]`.** CEL event data is arbitrary JSON written by whoever produced the log, so a field the CLI renders as a string — an asset `name`, a `layer`, a deactivation `reason` — can legitimately be an object. `String(value)` turned those into `[object Object]`, hiding the content at exactly the moment someone is inspecting a log to understand it. Non-primitives are now JSON-rendered. The `Unsupported proof type` error from the Data Integrity proof path had the same flaw and is fixed the same way.

  Found by quoting the `lint` script's glob: it was unquoted, so the shell expanded it to one directory level and `cel/cli`, `bitcoin/transactions`, `migration/*` and several other directories had never been linted at all.

- Updated dependencies [a8fe507]
- Updated dependencies [4cfbd39]
- Updated dependencies [6e6bc3d]
- Updated dependencies [6e6bc3d]
- Updated dependencies [e718ad4]
- Updated dependencies [6e6bc3d]
- Updated dependencies [6e6bc3d]
- Updated dependencies
- Updated dependencies
  - @originals/cel@1.0.0

## 3.0.0-next.1

### Minor Changes

- 5f0788f: Production providers can now verify btco-anchored did:cel assets end to end (#473).

  `getAnchoringsForDidCel` — the capability `verifyEventLog` requires for #402 first-anchor-wins uniqueness — was implemented only by the `OrdMockProvider` test double, so every btco-anchored asset failed verification (`UNIQUENESS_UNVERIFIABLE`) against `QuickNodeProvider` or `OrdHttpProvider`.

  The contract now has two documented conformance tiers, and the verifier passes the log's own anchored sat as a scope hint (`getAnchoringsForDidCel(didCel, { satoshi })`):

  - **FULL** (a global back-link index, e.g. `OrdMockProvider`): enumerates anchorings on any sat; cross-sat legitimate-duplicate detection via authenticated competitors (#402) works.
  - **SAT-SCOPED** (now implemented by `QuickNodeProvider` and `OrdHttpProvider` via a shared helper): enumerates only the log's own anchored sat, since ord exposes no did:cel back-link index. This proves the claimed anchoring EXISTS on-chain, back-linked and height-confirmed; it does NOT check cross-sat canonicality — behaviourally identical to the already-accepted `didDocument`-omitting degraded mode, so no #402 security property is weakened: uniqueness stays fail-closed and non-opt-in, and sat-scoped providers throw (`ANCHORING_ENUMERATION_UNSCOPED`) rather than fabricate an empty enumeration when called without a scope.

  Backward compatible: existing single-argument implementations of the optional method remain valid.

- c9f0842: `addResourceVersion` now hosts the new version's bytes when the asset is published, so a `did:webvh` asset can be updated without its log out-running what the origin serves.

  Recording a new resource version appends a signed `update` event carrying the new `toHash`. For an asset bound to a `did:webvh` that hash implies a resource URL — but nothing ever wrote the bytes there: `publishResources` runs only inside `publishToWeb`. Updating a published asset therefore produced a signed, verifying log that named a file the origin answered with 404. In practice that made post-publish updates unusable, which is why callers were left doing revisions only at `did:cel`.

  The update path now writes the new bytes to exactly the key `publishToWeb` would have used — `{domain}/{userPath}/resources/{multibase(hash)}`. The derivation is shared with `publishResources` rather than duplicated, so the two cannot drift. Earlier versions stay hosted at their own content-addressed keys, so old URLs keep resolving.

  Hosting runs **before** the append, mirroring the `inscribeConfirm` gate's abort-before-mutate rule: if the bytes cannot be hosted, `addResourceVersion` throws `STORAGE_REQUIRED` with the log untouched and no version pushed in memory. The reverse ordering has no clean recovery — the event would already be signed into the chain — whereas the only cost of a later append failure is one unreferenced object at a content-addressed key.

  Unpublished (`did:cel`) assets are unaffected: there is nothing hosted, so nothing to write.

  No new event is emitted: `resource:published` cannot be announced correctly from the update path (it would run inside the append, before the version reaches `asset.resources`), and `resource:version:created` already announces a new version after the push, carrying `toHash`.

### Patch Changes

- Updated dependencies [5f0788f]
  - @originals/cel@0.2.0-next.1

## 3.0.0-next.0

### Major Changes

- 18fb3bf: **Security:** BBS+ selective disclosure now fails closed. Both no-key paths threw away the caller's privacy intent while reporting success.

  `deriveSelectiveProof` fell back, for any credential without a `bbs-2023` proof, to returning the credential **unchanged** while listing the undisclosed paths in `hiddenFields`. A caller who trusted that report and forwarded `result.credential` published every field it claimed to withhold. It now throws `BBS_BASE_PROOF_REQUIRED`.

  `prepareSelectiveDisclosure` had the matching hole: given no key pair it returned a "metadata-only" result — the credential untouched, pointer arrays attached — which read as success but created no proof, so nothing could ever be derived from it. It now throws `BBS_KEY_REQUIRED`.

  These combined into one trap: the example in `docs/LLM_AGENT_GUIDE.md` passed no key, so it demonstrated the metadata-only path, and a reader following it got a credential with no proof and then a "derived" result that redacted nothing. The example is corrected to show the real flow.

  **Breaking:** calls that previously resolved now throw. Any code relying on either fallback was not performing selective disclosure — it was either producing an unusable credential or leaking. Pass a BBS+ key pair to `prepareSelectiveDisclosure` and derive from its output.

  Note the SDK still cannot generate BLS12-381 keys (`KeyManager` covers ES256K / Ed25519 / ES256), so issuers must bring their own via `@digitalbazaar/bbs-signatures`; `multikey.encodePublicKey(publicKey, 'Bls12381G2')` encodes it for the DID document. The documented example shows this.

- 636417c: **`Buffer` is purged from every public signature — the API speaks `Uint8Array`** (plan 044).

  `Buffer` is a Node global; any browser consumer without a bundler shim got `ReferenceError` the moment a Buffer-typed path executed. Public signatures now use `Uint8Array` throughout, and the browser-reachable entry points (`index`, `LifecycleManager`, `OriginalsAsset`, `cel`) no longer construct Buffers at runtime.

  **Signature changes** (callers passing `Buffer` still compile — `Buffer` extends `Uint8Array`; code that called Buffer methods on _returned_ values must convert):

  - `Signer` and all four implementations (`ES256KSigner`, `Ed25519Signer`, `ES256Signer`, `Bls12381G2Signer`): `sign`/`verify` take and return `Uint8Array`. The returned signature is no longer a `Buffer` instance — use `Buffer.from(sig)` in Node if you need one.
  - `OrdinalsProvider` (and every shipped provider): `createInscription({ data })`, `InscriptionParts`, and returned/`getInscriptionById` `content` are `Uint8Array`. Decode text content with `new TextDecoder().decode(content)`, not `content.toString('utf8')`.
  - `StorageAdapter.put(data: Uint8Array | string)` and `StorageGetResult.content: Uint8Array`.
  - `OrdinalsInscription.content?: Uint8Array` (`types/bitcoin`).
  - `ResourceManager.createResource` / `updateResource` / `hashContent` accept `Uint8Array | string`.
  - `KeyManager.encodePublicKeyMultibase(publicKey: Uint8Array, …)` / `decodePublicKeyMultibase` returns `{ key: Uint8Array, … }`.
  - `LifecycleManager.estimateAppendCost` `content` option: `string | Uint8Array`.

  Internal Node-only paths (transaction building, CLI, server providers) still use `Buffer` where appropriate — the guarantee is about the public surface and the browser-reachable graph.

- ae9f8cb: **The CEL cryptosuite is renamed, and the proof configuration is now signed** (plan 042).

  CEL proofs were labelled `eddsa-jcs-2022`, but the construction was not that suite. There was no hashing step, and the proof configuration was deliberately excluded from the signature. Two consequences, both now fixed:

  **The name promised interop it could not deliver.** A conforming Data Integrity implementation could never verify an Originals CEL proof, nor could we verify theirs, while the label said otherwise. New proofs carry `originals-cel-ed25519-jcs-v1` — a bespoke name that claims exactly what it does.

  **The proof configuration was unattested.** Because the signature covered only the event, `created`, `verificationMethod`, `proofPurpose` and even `cryptosuite` were editable after the fact without invalidating anything — a freely forgeable timestamp inside a structure whose entire purpose is tamper-evidence. The signing input is now `sha256(JCS(proofConfig)) || sha256(JCS(event))`, mirroring the Data Integrity hashing step.

  Binding the configuration is also what makes the migration safe. The verifier dispatches on the suite label, and the two constructions cannot be swapped: relabelling a pre-042 proof to the new suite fails (its signature never covered the configuration), and downgrading a new proof to the old label fails too (the old preimage is not what was signed). Both directions fail closed, so an attacker cannot pick whichever ruleset suits them.

  **Logs sealed before this change keep verifying.** They cannot be re-signed, so `eddsa-jcs-2022` remains accepted on READ — permanently, and never written again. Such logs necessarily keep their original weakness: editing `created` on a pre-042 proof is still undetectable, which is precisely why the construction changed. Externally produced artifacts (a competing anchoring's did:btco document, written by another implementation) may also still carry the old label.

  `celProofSigningInput`, `canonicalizeEvent`, `CEL_CRYPTOSUITE`, `CEL_CRYPTOSUITE_LEGACY`, `verifyDidKeyProof` and `structuralCheckReason` are now root exports, so an external signer or verifier can produce and check the exact bytes without reverse-engineering them.

  **Breaking:**

  - New CEL proofs carry `cryptosuite: 'originals-cel-ed25519-jcs-v1'`. Anything matching on the literal `'eddsa-jcs-2022'` must accept both.
  - `signingInput.celEvent(entry)` now takes the proof configuration as a second argument: `signingInput.celEvent(entry, proofConfig)`. A signer that ignores it produces a proof that fails at seal time rather than silently later.
  - Third-party CEL signers must build the proof configuration first and sign over it. Seal-time self-verification (plan 034) catches implementations that have not migrated, at the call site.

- ae9f8cb: **Custody is required, and a provenance append that cannot be signed now fails loudly** (plan 041).

  Two defaults are inverted. Both used to produce assets that looked fine and were quietly broken.

  **`createAsset` requires somewhere to keep the controller key.** Without a signer or a keyStore the freshly generated key was discarded at mint, so the asset could never author another event — `publishToWeb` and `inscribeOnBitcoin` would still "succeed" while omitting their provenance events. That was the default, and the shape of the documented quickstart. It now throws `NO_CUSTODY` naming every way to supply custody. `{ controller: 'ephemeral' }` is the explicit opt-in for a genuinely write-once asset; it still verifies, it simply can never gain another event. It is honoured even when a keyStore is configured — the generated key is not persisted, and no `key:unpersisted` event fires, because that event signals custody lost by accident and this was requested.

  **A lifecycle operation that cannot sign its own event throws `CEL_APPEND_FAILED`** instead of emitting `cel:append-skipped` and carrying on. An operation has not succeeded if the log is missing the migration it just performed. The old behavior is available per call (`{ onAppendFailure: 'skip' }` on `publishToWeb`, `inscribeOnBitcoin`, `rotateBtcoKeys`, `addResourceVersion`) or globally (`config.onAppendFailure`), and still emits `cel:append-skipped`.

  One exception, deliberately: `NO_CEL_LOG` — a legacy pre-CEL asset with no chain to append to — always degrades. No configuration could give such an asset a log, so gating on it would refuse to operate on them at all, which is a different and much harsher policy than "you have a log but cannot sign it".

  **`rotateBtcoKeys` accepts `incomingSigner`.** The post-rotation witness acknowledgment folds to the NEW controller, so the outgoing signer cannot sign it. Without this a remote-custody rotation completed but dropped its acknowledgment — the last silently-dropped event in the lifecycle. The acknowledgment remains non-gating.

  **`config.keyStore` is honoured however the manager is constructed.** `OriginalsSDK.create` destructured `keyStore` out of the config it passed downstream, so anything reading custody from the config — including a `LifecycleManager` built directly from it — saw none. `KeyStore` is also now documented as key _persistence_ rather than a signing authority; prefer `signer` for authorship.

  **Breaking:**

  - `createAsset` / `createDraft` throw `NO_CUSTODY` unless a signer, a keyStore, or `{ controller: 'ephemeral' }` is supplied.
  - `createAsset` throws `CONTRADICTORY_CUSTODY` when given both `options.signer` and `{ controller: 'ephemeral' }` — a signer makes the asset authorable by that key, which is the opposite of write-once, and silently honouring either instruction would be a guess. An _ambient_ `config.signer` is different: a per-call ephemeral controller simply overrides it.
  - `publishToWeb`, `inscribeOnBitcoin`, `rotateBtcoKeys` and `addResourceVersion` throw `CEL_APPEND_FAILED` where they previously degraded. Pass `onAppendFailure: 'skip'` for the old behavior.

  Callers relying on the old defaults were, in every case, producing assets whose provenance logs were missing events they believed had been recorded.

- 0d241bc: **Four silent signing failures are now loud.** Each one produced a plausible signed artifact that the SDK's own verifier rejected, with no error at sign time — so the failure surfaced arbitrarily far from its cause, often after an asset was already inscribed.

  **CEL proofs are verified before they are sealed.** `createEventLog` / `appendEvent` checked only that the signer returned something proof-shaped. A signer using the wrong preimage sealed a genesis whose `did:cel` derived fine, whose log looked well-formed, and which could never verify. Both now verify the proof against its own `did:key` verification method before sealing it — offline, one Ed25519 verify per append. Set `{ verifyOnSign: false }` only to deliberately construct an invalid log, e.g. a tamper-detection fixture.

  **The CEL cryptosuite whitelist matches what the verifier can check.** The structural validator admitted `eddsa-rdfc-2022` while the dispatcher failed it closed — a suite the validator accepted but that could never verify. Verification failures now also carry a reason (`unsupported cryptosuite`, `signature mismatch`, `no resolver for <vm>`) instead of a bare "Verification failed".

  **`signCredentialWithExternalSigner` signs the bytes the SDK computed.** It hardcoded `cryptosuite: 'eddsa-rdfc-2022'` and then called `signer.sign({document, proof})`, letting the signer choose its own canonicalization. Every didwebvh-shaped signer chooses JCS, so the proof was labelled RDFC and signed over JCS bytes: **no credential signed this way could ever verify.** The SDK now canonicalizes and hashes (RDFC-2022) and the signer signs exactly those bytes via `ExternalSigner.signBytes`. It also binds the signing key to the credential's stated issuer, matching the local-key path.

  **`CredentialManager` requires a `DIDManager`.** Without one, Data Integrity proofs fell through to a legacy digest path that no DI proof can satisfy, so `verifyCredential` returned a `false` indistinguishable from a bad signature.

  **Breaking:**

  - `ExternalSigner` implementations used with `signCredentialWithExternalSigner` must implement `signBytes(data)`. A `sign()`-only signer now throws `EXTERNAL_SIGNER_SIGNBYTES_REQUIRED` rather than emitting an unverifiable credential — such credentials never verified, so no working code depended on this.
  - `new CredentialManager(config)` now throws `DID_MANAGER_REQUIRED`; pass a `DIDManager`, or use `sdk.credentials`.
  - Signers producing proofs over the wrong preimage now throw at append time instead of writing an unverifiable event.
  - Credentials whose `issuer` is not controlled by the signing key now throw `ISSUER_BINDING_MISMATCH` at sign time.

  The published `packages/sdk/README.md` also documented `did:peer` as the creation layer (it is `did:cel`) and advertised Turnkey/KMS/HSM support the authorship path does not have. It now carries a **Custody** section making `keyStore` step zero and naming both degrade signals, `key:unpersisted` and `cel:append-skipped`.

- 636417c: **Packaging: tree-shakeable entry, curated `exports`, test doubles moved to `/testing`** (plan 043).

  The package is no longer hostile to bundlers, and the export surface now matches what a remote-custody integrator needs instead of what the repo happened to contain.

  - **`"sideEffects": false`.** The root entry's side-effect-only `import './crypto/noble-init.js'` is gone; the noble sync-hash configuration now happens explicitly (an idempotent `initNobleCrypto()` call) inside the modules that use sync noble APIs (`crypto/Signer.ts`, `did/KeyManager.ts`). A bundler can now drop the ~150-module graph (jsonld included) when you only import types. If you imported the SDK purely for its import-time noble setup, call the exported `initNobleCrypto` — but no SDK path requires you to.
  - **Curated `exports` map.** The 11 internal `./dir/*` wildcards are gone; every internal file is no longer a semver commitment. The supported entry points are now exactly: `.` (root), `./cel` (browser-safe genesis entry), `./testing` (test doubles), `./types`, and `./package.json`. Deep imports like `@originals/sdk/crypto/Multikey` no longer resolve — everything public is exported from the root (e.g. `multikey`).
  - **Test doubles off the root.** `OrdMockProvider` and `FeeOracleMock` moved from the root entry to `@originals/sdk/testing`. Update imports: `import { OrdMockProvider, FeeOracleMock } from '@originals/sdk/testing'`. Production bundles no longer carry mock providers.
  - **Remote-signer toolkit added to the root:** `Verifier` (issuer-bound credential verification), `EdDSACryptosuiteManager` (shared signing-input construction), `createDocumentLoader` (JSON-LD loader bound to a `DIDManager`), and `currentControllerVm` (fold a CEL log to the current controller's verification method; also exported from `./cel`).
  - **Dropped from the root:** `withRetry`/`RetryOptions` (`utils/retry`) and `CircuitBreaker`/`withCircuitBreaker` (`utils/circuit-breaker`). These are internal infrastructure, not Originals API; vendor your own if you depended on them.

- ed327d9: **Remote custody can author assets.** Turnkey, KMS, HSM, MPC and passkey backends never export a private key, and the SDK's authorship path required one — `KeyStore.getPrivateKey(vmId)`. Any such backend was locked out of the recommended tier entirely.

  **One signer interface.** `OriginalsSigner` is three members — `verificationMethodId`, `publicKeyMultibase`, and `signBytes(bytes)` — the smallest capability a custody backend can offer. The SDK canonicalizes and hashes; the signer only ever signs opaque bytes. It is accepted on `OriginalsConfig` and per call on `createAsset`, `publishToWeb`, `inscribeOnBitcoin`, `rotateBtcoKeys`, `authorizeSigner` and `addResourceVersion`. Adapters convert in both directions: `signerFromKeyPair`, `signerFromKeyStore`, `signerFromExternalSigner`, `toCelSigner`, `toExternalSigner`.

  **The provenance leak this closes:** `publishToWeb` accepted an `ExternalSigner`, but that signer only authorized the did:webvh log. The asset's own CEL `migrate` event was appended by a keyStore-only path, so a remote-custody caller doing everything right got a published asset whose provenance log was **missing its migration event** — reported as success. Every authorship append now accepts the configured or per-call signer.

  **One signing-input namespace.** `signingInput` exposes the four (and only four) preimages this SDK signs: `celEvent`, `witness`, `didWebvh`, `credential`. Every internal signing path routes through it, so "which bytes do I sign?" has one answer and the four cannot drift apart. Note `didWebvh` delegates to didwebvh-ts's own `prepareDataForSigning` — it is `sha256(JCS(proof)) || sha256(JCS(document))`, not JCS over the pair, and reimplementing it by hand produces proofs that never verify.

  **A conformance harness.** `assertSignerConformance(signer)` lets any custody backend prove its implementation before shipping, and `MockRemoteSigner` (signBytes-only, no key export) exercises the full create → publish → inscribe → rotate flow in the SDK's own tests. No test previously exercised a non-exporting backend, which is why this went unnoticed.

  **`@originals/auth`:** both Turnkey signers now implement `signBytes` via a single shared `turnkeySignBytes` primitive, so a Turnkey key satisfies `OriginalsSigner` and can author CEL events and sign credentials — not only did:webvh logs. The byte-level code already existed, duplicated across the two signers and kept in sync by comment.

  Custody is explicit at every append: a signer passed to `createAsset` is **not** retained on the asset. An asset holding a signer handed to it once is hidden state that outlives the call — a session-backed signer (a Turnkey browser session) goes stale inside it, and a serialized/reloaded asset has no binding at all. Later appends take a signer per call, or fall back to `config.signer`.

  **Breaking:**

  - `@originals/auth`'s root entry no longer re-exports `./server`. Importing so much as a type from `@originals/auth` pulled `jsonwebtoken`, `@turnkey/sdk-server` and Express into browser bundles. Import server utilities from `@originals/auth/server` and client utilities from `@originals/auth/client`; the root now exports types plus `turnkeySignBytes`, which is browser-safe (hex via @noble/hashes, no `Buffer`).
  - `ExternalSigner`, `CelSigner`, and using a `KeyStore` as a signing authority are deprecated in favour of `OriginalsSigner`. They still work; removal is a later release. `KeyStore` remains supported for key _persistence_.
  - The Turnkey signers' "no signature returned" error message is now one shared string naming the expected `activity.result.signRawPayloadResult.{r,s}` shape.

  Also adds `base58AddressToEd25519Multikey`: custody backends hand back an address, not a Multikey, and Turnkey's Ed25519 accounts use `ADDRESS_FORMAT_SOLANA` — base58 of the raw key, with no multicodec header. Building `did:key:${address}` from it yields something that is not a valid did:key, a mistake consumers kept re-deriving.

### Minor Changes

- 5e89cba: Extract the CEL core into `@originals/cel` (plan 044, item 6).

  `@originals/cel` is the browser-safe half of the protocol: create, append, and
  verify Cryptographic Event Logs offline. It carries only `@noble/*`,
  `@scure/base`, `cborg`, and a lazily-loaded `@aviarytech/did-peer` (legacy
  did:peer:4 read path) — no Bitcoin stack, no `jsonld`, no `didwebvh-ts`, no
  Node builtins. Subpath exports: `.` (CEL core + shared primitives: `multikey`,
  `StructuredError`, satoshi validation, DID/proof types), `./encoding`,
  `./cbor`, and `./testing` (`OrdMockProvider`).

  `@originals/sdk` now depends on `@originals/cel` and re-exports everything it
  exported before — the root entry, `@originals/sdk/cel`, and
  `@originals/sdk/testing` surfaces are unchanged, so no consumer imports break.
  The `originals-cel` CLI still ships from the SDK (it drives the full
  OriginalsSDK lifecycle and needs `fs`/`path`). Type-only couplings were cut
  structurally: `BtcoCelManager`/`BitcoinWitness`/`OriginalsCel` now accept a
  `CelBitcoinManager` structural slice (satisfied by `BitcoinManager` as-is) and
  `createDidManagerKeyResolver` a `CelDidResolver` (satisfied by `DIDManager`).

### Patch Changes

- 00d0c07: **`originals-cel inspect` no longer prints `[object Object]`.** CEL event data is arbitrary JSON written by whoever produced the log, so a field the CLI renders as a string — an asset `name`, a `layer`, a deactivation `reason` — can legitimately be an object. `String(value)` turned those into `[object Object]`, hiding the content at exactly the moment someone is inspecting a log to understand it. Non-primitives are now JSON-rendered. The `Unsupported proof type` error from the Data Integrity proof path had the same flaw and is fixed the same way.

  Found by quoting the `lint` script's glob: it was unquoted, so the shell expanded it to one directory level and `cel/cli`, `bitcoin/transactions`, `migration/*` and several other directories had never been linted at all.

- Updated dependencies [5e89cba]
  - @originals/cel@0.2.0-next.0

## 2.1.0

### Minor Changes

- 99dfa90: Make the SDK importable in browsers and edge runtimes, and add a slim genesis-only entry point.

  **`@originals/sdk` no longer pulls Node builtins at import time.** Previously the package entry point statically reached `fs`, `path`, `fs/promises`, a bare `crypto`, and `node:zlib`, so it failed to load outside Node regardless of which features you used.

  - Status-list GZIP moves from `node:zlib` to `fflate`. `BitstringStatusList.encode()`/`decode()` and `StatusListManager.encodeBitstring`/`decodeBitstring` stay **synchronous** — a lazy `await import('node:zlib')` would have forced those public methods async. The wire format is unchanged and verified round-trip against `node:zlib` in both directions, including the legacy ZLIB-wrapped DEFLATE encoding.
  - `utils/encoding` uses `@scure/base` instead of `Buffer` for base64/base64url/base58. Drops the `b58` dependency.
  - `LocalStorageAdapter` and `WebVHManager` load `fs`/`path` lazily on first use, matching `FileLogOutput`. Node-only behaviour is unchanged; the path-traversal guards keep Node's exact `path` semantics.
  - Selective disclosure uses the Web Crypto `crypto.randomUUID` global rather than importing `crypto`.

  **New `@originals/sdk/cel` entry point** for genesis-only (`did:cel`) consumers: 34 modules and 248 KB versus 116 modules and 1201 KB for the root barrel, dropping `bitcoinjs-lib`, `jsonld`, `@digitalbazaar/bbs-signatures`, `didwebvh-ts`, `@scure/btc-signer` and more. `@originals/sdk/cel/*` deep imports are exported too.

  **`LifecycleManager` no longer pulls the VC stack.** `CredentialManager` is injected, so it is now a type-only import; `OriginalsAsset` duck-types its credential check instead of `instanceof`. Importing `lifecycle/LifecycleManager` drops from 75 modules / 821 KB to 59 / 653 KB and no longer drags in `jsonld`.

  **Bug fix:** `OrdinalsLookup.content` is typed `Uint8Array`, but four call sites in `verifyEventLog` and `LifecycleManager` called `.toString('utf8')` on it — a `Buffer`-only overload. Any `OrdinalsProvider` returning a plain `Uint8Array` produced a comma-separated digit string and threw in `JSON.parse`. They now use `TextDecoder`.

  A new `scripts/check-browser-safety.mjs` CI gate fails the build if a guarded entry point regains a static Node-builtin import, and runs as a publish gate alongside the ESM check.

  Note: the Bitcoin modules (`bitcoin/transactions/commit`, `QuickNodeProvider`, `crypto/Signer`) still require `Buffer` at runtime, because `bitcoinjs-lib`'s API is Buffer-based. They are not reachable from the `cel` entry point.

## 2.0.0

Initial published release. Version 2.0.0 was tagged internally but never published to npm, so all changes accumulated during the pre-release stabilization effort ship as part of this initial 2.0.0 release rather than as a 2.0.0 → 3.0.0 increment. The consumed changesets are consolidated below.

### Breaking Changes

These are "breaking" relative to unpublished pre-release builds; no published version is affected.

- **Node ESM support; `engines.node` raised to `>=20.10.0`.** The built `dist` previously emitted extensionless relative imports and attribute-less JSON imports, which Node ESM rejects — the package could not be imported by npm consumers. All relative imports now carry explicit `.js`/`/index.js` extensions, JSON imports use `with { type: "json" }`, and the package compiles under `moduleResolution: "NodeNext"` so the compiler enforces correct ESM specifiers going forward. The raised runtime floor is required for JSON import attributes.
- **CBOR encoder replaced (#236).** `cbor-js` (which silently corrupted strings containing U+E000–U+FFFF and allowed `__proto__` prototype pollution on decode) is replaced by `cborg`. CBOR byte output for previously mis-encoded strings changes; decode now rejects malformed input instead of returning garbage.
- **Rollback honesty (#237).** `RollbackManager` reports `PARTIALLY_ROLLED_BACK` (success: false) with an `irreversibleArtifacts` list for Bitcoin-targeted migrations instead of unconditional success. New `MigrationStateEnum.PARTIALLY_ROLLED_BACK` terminal state; `MigrationResult.rollback` carries the rollback outcome.
- **`migrateToDIDWebVH` creates real DIDs (#245, #246).** peer→webvh migration now goes through didwebvh-ts `createDID`, producing a spec-valid `did:webvh:{SCID}:{domain}:{slug}` with a signed log (previously an unresolvable rename). New `migrateToDIDWebVHDetailed` returns the log/keyPair/logPath. `saveDIDLog` parses SCID-first DIDs and lays logs out to mirror the resolution URL.
- **`publishToWeb` requires storage (#244).** Throws `STORAGE_REQUIRED` when no adapter with `put`/`putObject` is configured instead of silently discarding content into a throwaway in-memory adapter.
- **`OrdinalsClient` fails loudly (#248).** `broadcastTransaction`/`getTransactionStatus`/`estimateFee` throw `NOT_IMPLEMENTED` structured errors instead of fabricating success values.
- **`transferInscription` returns only provider-attested data (#290).** `BitcoinManager.transferInscription` no longer mutates the caller's inscription object (`inscription.satoshi = …`) and no longer fabricates a `vin` from the caller's stale txid/vout or a dust-valued `vout` when the provider omits outputs. Unknown inputs/outputs are surfaced as empty arrays. Callers that read the fabricated `vout[0]` or relied on the input being mutated must adjust.
- **CEL `digestMultibase` is now a spec-conformant multihash (#258, emit side).** `computeDigestMultibase` prepends the sha2-256 multihash header (`0x12 0x20`), so newly written `previousEvent` chain links and external-reference digests are Multibase-encoded Multihashes interoperable with other CEL implementations. The read path is tolerant: `decodeDigestMultibase`, `verifyDigestMultibase`, and event-log/witness verification (via the new exported `digestMultibaseEquals`) accept both the multihash form and the legacy bare-digest form, because logs anchored on Bitcoin in the old format are immutable and cannot be recomputed. Mixed-format chains verify correctly; other CEL implementations will still reject the legacy-format links, so recompute/re-anchor where interop matters.
- **base64url multibase wire format.** `encodeBase64UrlMultibase`/`decodeBase64UrlMultibase` now emit and accept only the spec-correct `u` multibase prefix (previously `z`, which per multibase means base58btc). Legacy-path credential proofValues, MultiSig proofValues, and keyless audit-record integrity hashes produced by older pre-release builds no longer verify.
- **btco anchoring is now gating.** `verifyEventLog` verifies `bitcoin-ordinals-2024` witness proofs against the chain (inscription exists, sits on the claimed satoshi, content commits to the event digest) via a new `VerifyOptions.ordinalsProvider`. A btco log fails verification without a provider; `OriginalsCel.verify` auto-threads the configured BitcoinManager's provider.
- **CEL create-key binding.** For create proofs signed with a `did:key`, the key must be embedded in a self-certifying `data.did` (did:key / long-form did:peer:4). `PeerCelManager` now embeds the signer's key (via did:key config or a probe signature) plus a per-asset random key in generated did:peer DIDs. Logs created by older pre-release builds with a random-key did:peer and a did:key signer no longer verify.
- **proofPurpose enforcement.** `Verifier.verifyCredential` requires `assertionMethod`, `verifyPresentation` requires `authentication`, and the verification method must be authorized under the corresponding relationship when the DID document resolves. The legacy CredentialManager path enforces the same purpose check.
- **did:webvh is Ed25519-only.** Non-Ed25519 `verificationMethods`/`updateKeys` are rejected at create/update time (resolution verifies DID logs with Ed25519, so such DIDs would be unresolvable).
- **Batch inscription.** `batchInscribeOnBitcoin({ singleTransaction: true })` now throws `BATCH_SINGLE_TX_UNSUPPORTED`: batched assets would share one inscription/satoshi and therefore one did:btco identity. Each asset is inscribed in its own transaction.
- **Non-segwit funding UTXOs rejected.** Commit-transaction building, `selectUtxos`, and `PSBTBuilder` exclude/reject legacy (P2PKH/P2SH) funding UTXOs (fee estimation assumes ~68 vB witness inputs and signing supplies only witnessUtxo data). The per-input fee constant is unified at 68 vB (utxo.ts previously used 148 vB).
- **`ResourceManager.createResource`** throws when an explicit `id` already exists instead of silently discarding that id's version history.
- **didwebvh-ts 2.7.5 → 2.8.0 (stricter did:webvh key authorization).** `did.jsonl` logs persisted by builds against didwebvh-ts ≤2.7.5 store `did:key:`-prefixed updateKeys inside signed log entries and no longer verify/resolve under 2.8.0's stricter check; the entries are signed and cannot be rewritten, so affected DIDs must be re-created (see docs/WEBVH_LOG_COMPATIBILITY.md). Every did:webvh create/update/rotate/recover path now passes bare multikeys (`z6Mk...`) as `updateKeys` and computes pre-rotation `nextKeyHashes` over the bare key. A new exported `normalizeUpdateKey()` strips the legacy `did:key:` prefix (and fragment) from caller-provided `updateKeys` in `WebVHManager.createDIDWebVH`, `DIDManager.createDIDWebVH`, `OriginalsSDK.createDIDOriginal`, and `OriginalsSDK.updateDIDOriginal`, so existing external-signer integrations keep working. Combining legacy `did:key:`-form updateKeys with `nextKeyHashes` in the `OriginalsSDK` Original wrappers is rejected with a descriptive error; compute hashes with the newly exported `computeNextKeyHash(<bare multikey>)`. `createDIDOriginal` also forwards the previously-dropped `nextKeyHashes`, `portable`, `controller`, `alsoKnownAs`, `authentication`, `assertionMethod`, `keyAgreement`, and `services` options.

### Security

- **Verifiable Credential issuer/holder binding.** The Data Integrity verify path (`Verifier.verifyCredential` / `verifyPresentation`) resolved the signing key solely from `proof.verificationMethod` and never checked that its controlling DID matched the credential `issuer` (or presentation `holder`) — full issuer impersonation. Verification now binds the proof's verification method to the issuer/holder before checking the signature, failing closed when the issuer/holder is absent. The legacy verify path likewise rejects a signed credential with no issuer to bind the signing key to.
- **Signing-side issuer binding (#259).** `CredentialManager.signCredential` populates the verification method's `controller` from the resolved DID document instead of `credential.issuer`, so a key for one DID can no longer mint credentials claiming a foreign issuer; the refusal fails closed instead of falling through to legacy signing.
- **Revocation fails closed.** `CredentialManager.verifyCredentialWithStatus` returns `verified: false` when a credential declares a `BitstringStatusListEntry` that cannot be evaluated (no status list supplied, purpose mismatch, out-of-range index, corrupt list) instead of `verified: true` / `revoked: false`.
- **Status list credentials validated before use (#238).** Id binding, own proof, and issuer match are checked before their bits decide revocation — closes a revocation bypass. `StatusListManager.setStatus`/`batchSetStatus` strip any stale `proof` from the returned credential (the updated bitstring invalidates the old signature, forcing a re-sign) (#289).
- **Status list decompression capped at 16 MiB (#262).** `StatusListManager.decodeBitstring` / `BitstringStatusList.decode` reject gzip/DEFLATE bombs from attacker-suppliable status list credentials.
- **Multi-sig verification hardened.** Standard Data Integrity (`eddsa-rdfc-2022`) proofs on signing and DI-only verification in `MultiSigManager.verifyMultiSig` and `Verifier.verifyCredentialMultiSig` — the legacy digest proof format is gone (#239). Duplicate proofs from the same signer are rejected, closing a threshold bypass where one authorized key could satisfy any N-of-M policy. The multi-sig path now also enforces the credential validity window and fails closed on uncheckable revocable status, removing a revocation/expiry bypass relative to the single-sig path.
- **CEL event logs bound to the controller key.** Previously any key could append, rename, "migrate", or deactivate anyone's log and it verified as valid. `verifyEventLog` now establishes the authorized key set from the create event and rejects any subsequent event whose controller proof is signed by an unauthorized key. It also requires the first event to be a `create` event (#295) and treats `deactivate` as terminal (#257).
- **CEL witness proofs verified against the signed digest (#240).** Honest witness attestations now report `verified: true`.
- **`OrdHttpProvider` SSRF hardening (#265).** The indexer-supplied `content_url` is pinned to `baseUrl`'s origin, JSON and content fetches are size-capped, and redirects are refused (`redirect: 'error'`) so a same-origin URL cannot 30x to an internal host.
- **`LocalStorageAdapter` path traversal (#251).** Domains that resolve outside `baseDir` (e.g. `..`) are rejected.
- **Strict base64url validation (#250).** `decodeBase64UrlMultibase` validates the base64url alphabet strictly (proofValue malleability).
- **Document loader registry fallback restricted (#260).** The verification-method registry fallback for resolved DID documents is limited to self-certifying methods (did:key/did:peer); keys removed from a hosted did:webvh or on-chain did:btco document can no longer be resurrected from the process-global registry.
- **`base64.decode` memory disclosure.** Now returns the decoded bytes instead of wrapping the Buffer pool's backing ArrayBuffer, which returned ~8KB of unrelated memory on Node and corrupted base64url/multibase/CEL digest decoding.
- **Ordinal-safe UTXO selection across all selectors (#249).** `selectUtxos`/`buildTransferTransaction`, `selectUtxosSimple`, `selectResourceUtxos`/`selectUtxosForPayment`, and `PSBTBuilder` exclude inscription-bearing (`inscriptions[]`), `hasResource`-flagged, and locked UTXOs by default, so an ordinal-carrying UTXO can no longer be spent as a plain fee/payment input and burned. Opt in via `allowOrdinalUtxos` / `forbidInscriptionBearingInputs: false`.
- **Concurrency and double-pay guards (#255, #243).** Concurrent migrate/inscribe/publish of the same asset or DID is rejected; batch validation flags duplicate assets.
- **Repo hygiene (#294).** A committed TLS private key was removed and `*.pem`/`*.key` are ignored; dead Railway/Nixpacks deploy config and the orphaned `server/`/`shared/` directories (undeclared deps + a plaintext key store) were deleted (#284, #285).

### Fixed

- **did:webvh resolution.** `DIDManager.resolveDID` called didwebvh-ts with no verifier, so every valid `did:webvh` resolved to `null` (breaking credential verification, lifecycle, the document loader, and CEL key resolution for webvh issuers). It now passes the SDK's `Ed25519Verifier`.
- **CEL did:btco migrations produce verifiable logs.** `BtcoCelManager.migrate` mutated the event `data` after the controller signature and Bitcoin witness proof were computed, so every btco log failed `verifyEventLog`. Migration data is now finalized before signing: `targetDid` is derived deterministically from the source DID, and `txid`/`inscriptionId` are read from the Bitcoin witness proof. The `originals-cel migrate` CLI warns that a temporary (non-controller) signing key produces a log that won't verify under controller binding.
- **CEL did:btco layer/DID detection.** Detectors keyed off `targetDid`, mis-detecting a `peer → webvh → btco` log as still at `webvh` — `getCurrentState` returned the old webvh DID, the terminal-layer guard was bypassed (allowing a second inscription), and the CLI recorded the wrong `previousOwner` on transfers. All detectors (including `WebVHCelManager`) now key off `sourceDid` and derive `did:btco:<satoshi>` from the witness proof. btco `getCurrentState` works without a BitcoinManager (reads are pure log replay) and derives network-scoped identifiers (`did:btco:reg:`/`did:btco:sig:`) from the inscribing `BitcoinManager`; the CEL CLI migrate/transfer derive network-scoped identifiers from the signed migration data.
- **Canonical `did:btco` identifiers.** A new `canonicalizeSatoshi()` is used when building the DID in `createBtcoDidDocument` and the `DIDManager` keyless-fallback path, so `' 42 '`/`'007'` no longer produce unresolvable or non-canonical DIDs. did:btco resolution uses the network encoded in the DID string, and explicit `config.network` takes precedence over the webvhNetwork mapping (#247); lifecycle bindings are network-prefixed.
- **did:btco tombstone detection.** A valid DID document that merely contains the 🔥 codepoint no longer deactivates the DID — only the human-readable marker line does (#269); the marker regex is digit-bounded so `did:btco:128` no longer prefix-matches a `did:btco:1280` inscription. Deactivated (🔥 tombstoned) DIDs no longer resolve to the pre-deactivation document; resolution returns `didDocument: null` with `didDocumentMetadata.deactivated: true`.
- **did:btco resolution provider routing (#266).** `DIDManager.resolveDID` routes did:btco resolution through the configured `ordinalsProvider` (via the new `OrdinalsProviderResolverAdapter`); with neither a provider nor an explicit `bitcoinRpcUrl`, it throws a structured `ORD_PROVIDER_REQUIRED` error instead of silently querying `http://localhost:3000`.
- **`inscribeData` satoshi handling (#256).** Throws `ORD_SATOSHI_UNKNOWN` (carrying inscription details) instead of returning an empty satoshi; callers no longer fabricate did:btco identifiers from txids. `BitcoinWitness.witness()` recovers the satoshi via `getSatoshiFromInscription` before failing closed, so providers that don't return a satoshi from `createInscription` (e.g. `OrdHttpProvider`) no longer break btco witnessing; `WebvhToBtcoMigration` errors clearly when the provider omits the satoshi instead of fabricating one from the txid.
- **Lifecycle transfer correctness.** `transferOwnership` resolves the real inscription on the satoshi via the provider (new `BitcoinManager.getInscriptionIdBySatoshi`) and throws `INSCRIPTION_NOT_FOUND` rather than fabricating an `insc-<sat>`/`unknown-tx` inscription into provenance (#273); satoshi extraction is network-aware via `parseSatoshiIdentifier` (a regtest/signet transfer no longer looks up the network tag as the satoshi).
- **Fee handling.** `selectUtxos` funds a changeless transaction instead of throwing `INSUFFICIENT_FUNDS` when the accumulated amount covers a single-output spend but not a two-output one (#290). Fee rates returned by a fee oracle or ordinals provider are subject to the same upper bound as caller-supplied rates (an absurd estimate is skipped); `BitcoinValidator` consults the fee oracle/provider and corrects its network warning.
- **Credential validation and legacy-path fixes.** `validateCredential` accepts W3C VC 2.0 credentials (`https://www.w3.org/ns/credentials/v2` context, `validFrom`) so the SDK's own issued credentials no longer fail deserialization (#264). The legacy verify path enforces the validity window (an expired legacy-signed credential no longer verifies). Legacy credential and multi-sig proof signing/verification select the signature algorithm from the key's multicodec type via the new `signerForKeyType` helper instead of `config.defaultKeyType` (#261). `Verifier.verifyCredential` no longer stringifies an inline-object `@context` into `"[object Object]"` (#289). BBS+: `BBSCryptosuiteUtils.parseBaseProofValue` rejects the derived-proof header `0x03` (#289), and derived-proof verification fails closed on disclosed-field/index count mismatch.
- **Crypto correctness.** Signing with a 64-byte Ed25519 secret key (`seed || publicKey`) used the seed instead of slicing it off, so signatures verify again. Private-key multicodec headers for secp256k1, P256, and BLS12-381 G2 match the multicodec registry varints (legacy SDK-encoded secp256k1 private keys still decode). `multikey.decodeMultibase` accepts `u` (base64url) in addition to `z` (base58btc); unknown prefixes still fail closed. `hexToBytes` rejects any non-hex character instead of silently truncating. A new `parseStatusListIndex()` fails closed on non-integer `statusListIndex` input in `checkStatus`/`revoke`/`suspend`/`unsuspend`.
- **did:webvh document consistency.** `migrateToDIDWebVH` emits an internally consistent document (VM ids/controllers and relationship refs rewritten), preserves each source-peer key's `keyAgreement`/`capabilityInvocation`/`capabilityDelegation` relationship (#299), and percent-encodes a domain port (`did:webvh:localhost%3A8080:slug`) so the DID stays a single authority segment and resolves.
- **Migration/batch fixes (#293).** Fail-fast batch operations throw a `BatchError` carrying partial results; resource-version numbering honors declared versions and `ResourceManager.getResourceVersion` matches by stored version number instead of array position; the dead asset-level `asset:created` emit is removed; `getActiveMigrations` returns all non-terminal states (incl. `ANCHORING`); failed-migration audit records the real validation results; `migrateBatch` guards empty input, dedupes DIDs, and honors `maxConcurrent`; `migrate({ estimateCostOnly: true })` returns an estimate without executing a paid migration (#254).
- **Config and infra.** The `OriginalsSDK` constructor honors `config.keyStore` (#277). `OriginalsSDK.create` derives the webvhNetwork tier from an explicit Bitcoin `network` (regtest→magby, signet→cleffa, mainnet→pichu) instead of silently targeting the production `pichu` domain (#294). `FileLogOutput` uses `node:fs/promises` `appendFile`, so file logging works under Node (previously every flush threw `ReferenceError: Bun is not defined`, swallowed internally) and appends instead of rewriting the whole log. `MemoryStorageAdapter` composite keys are collision-free; `MetricsCollector` Prometheus export disambiguates sanitized-name collisions; `EventLogger` subscribes to the `migration:*`/`batch:progress` events its default config advertises. npm publish works (`--provenance` moved to `NPM_CONFIG_PROVENANCE`) and the test setup preload applies in CI and per-package runs (#252, #253).

### Added

- **Opt-in did:webvh pre-rotation key support.** `createDIDWebVH`/`rotateDIDWebVHKeys` `prerotation` option with a returned `nextKeyPair`, plus guards that reject misuse on pre-rotation chains. Exported `normalizeUpdateKey()` and `computeNextKeyHash()` helpers.
- `migrateToDIDWebVHDetailed`, `BitcoinManager.getInscriptionIdBySatoshi`, `OrdinalsProviderResolverAdapter`, `canonicalizeSatoshi()`, `parseStatusListIndex()`, `signerForKeyType`, and `digestMultibaseEquals` (exported).

### Dependencies & Publishing

- **didwebvh-ts 2.7.5 → 2.8.0** (see Breaking Changes).
- **noble-crypto group:** `@noble/curves` 1.6→2.2 (subpath exports gain explicit `.js` extensions and were reorganized; BLS12-381/BBS+ uses the `shortSignatures` namespace and `Point.toBytes()`), `@noble/ed25519` 2→3.1 and `@noble/secp256k1` 2→3.1 (`utils.randomPrivateKey()` → `utils.randomSecretKey()`, hash configuration moved to the writable `hashes` object in `noble-init.ts`), `@scure/base` 1.1→2.2, `@scure/btc-signer` 1.8→2.2 (`Address(...).decode()` may return `undefined`; `scriptPubKeyForAddress` guards it). No public API changes.
- **uuid 13.0.2 → 14.0.1** (only the unchanged `v4` export is used).
- **Publishing:** `README.md` and `LICENSE` (MIT) ship in the npm tarball; the exports map gains a `"default"` condition alongside `"import"` for tooling that does not match the `import` condition (e.g. `require(esm)` consumers); `"./package.json"` is exported.

### Change detail (consolidated changesets)

Per-changeset notes for everything folded into this release. The sections above summarize the pre-release stabilization effort; the notes below carry the full detail, including the did:cel / CEL-convergence work that landed after that summary was written.

#### Breaking

- db8beba: Implement the BBS+ selective-disclosure cryptosuite (`bbs-2023`), replacing the `BbsSimple` stub. `BBSCryptosuiteManager` now signs, verifies, and derives selective-disclosure proofs over real BLS12-381 keys via `@digitalbazaar/bbs-signatures`, with the W3C Data Integrity selective-disclosure pipeline (skolemization, HMAC-shuffled label maps, JSON-Pointer selection) in `vc/utils/selective-disclosure.ts`. Verification keys always resolve from the DID document via the document loader (fail-closed), never from the attacker-controlled proof.

  BREAKING: the `BbsSimple` class and its root export (`export { BbsSimple } from '@originals/sdk'`) are removed. It was a non-functional stub that threw from every method; consumers should use `BBSCryptosuiteManager` instead.

- e845cb7: Remove `did:peer` entirely as a creation path and genesis layer (did:cel epic, Phase 4 · 5/5). `did:cel` is now the sole genesis layer.

  - **Removed:** `DIDManager.createDIDPeer` (all overloads) and the private `getLayerFromDID` helper. There is no supported API to create a `did:peer` identifier.
  - **Breaking (`LayerType`):** `'did:peer'` is removed from `LayerType` (`'did:cel' | 'did:webvh' | 'did:btco'`). `OriginalsAsset.determineCurrentLayer` now throws on a `did:peer:` id (a genesis asset is always `did:cel`), and `validTransitions` no longer keys `'did:peer'`.
  - **Migration:** `DIDManager.migrateToDIDWebVH` derives the did:webvh slug from the last source-DID segment generically; the numalgo-4 `did:peer` long-form slug branch is gone. `did:cel → did:webvh → did:btco` is unaffected.
  - **Kept (legacy read path, unchanged behavior):** `verifyEventLog` still accepts long-form `did:peer:4` self-certification, the CEL-layer resolution branches still read legacy `did:peer` logs, and `documentLoader` still treats `did:peer` as self-certifying so **existing** did:peer credentials keep verifying. Only creation and the genesis layer are removed — verification of legacy artifacts stays.

#### Features

- 6ef2c47: Bind btco asset identity to the controller-**signed** anchoring satoshi. The migrate-to-btco CEL event now signs `data.to = did:btco:<network>:<sat>` (upgraded from a bare `'did:btco'`), and `verifyEventLog` derives the anchored sat from that signed body instead of the unsigned Bitcoin witness proof array. This closes two keyless-verifier soundness residuals: the **cross-sat fork** (repointing the witness to an attacker-controlled sat) and **witness-stripping** (dropping the witness so the log reads as never-anchored).

  - **Breaking (verifier behavior):** a btco-anchored log whose migrate event does not sign a parseable sat now fails with `UNBOUND_ANCHOR`. A Bitcoin witness proof whose satoshi disagrees with the signed `data.to` is rejected. A signed btco migrate with no verifiable witness on the signed sat fails closed. This is a **hard cutover** — logs built with the old bare-`did:btco` migrate shape must be regenerated (nothing is released; only test logs existed).
  - **Removed:** the ">1 witness poisons the anchor" ambiguity rule and the `STALE_LOG`-for-poisoned-anchor path — the signed `to` now disambiguates the canonical sat, so extra witnesses on other sats are simply invalid.
  - Provenance fold (`replayProvenance`) and envelope restore now read the btco binding from the signed `data.to`, not the witness satoshi.

  Unchanged: `did:cel` derivation, forward resolution, and the ownership-is-the-sat model (ownership is live sat control via `getCurrentOwner`). The `did:cel` uniqueness / first-anchor-wins work and the DID-document `alsoKnownAs` `did:cel` back-link are a separate follow-up spec, not included here.

  Known follow-up (#397): the secondary `BtcoCelManager.migrate` / `cel migrate` btco path does not yet sign the anchoring sat and currently produces logs that fail `UNBOUND_ANCHOR`; it must land before a release is cut. The production `LifecycleManager.inscribeOnBitcoin` path is fully updated.

- d5ebec2: Batch of independent review fixes (#302, #304, #305, #306, #310, #314, #329):

  - **#310 (breaking for multi-sig external signers):** multi-sig external-signer contributions were unverifiable — the signer canonicalized itself (JCS) while verification hashes RDFC-2022. The SDK now canonicalizes+hashes and the signer signs those exact bytes via a new optional `ExternalSigner.signBytes(data)`; a signer implementing only the document-level `sign()` is refused up front. did:webvh signing and all other `sign()` usage are unaffected.
  - **#306:** multi-sig signing rejects non-Ed25519 signer keys with a clear upfront error, and verification reports a distinguishing "unsupported/legacy proof format" message instead of a generic "Invalid signature".
  - **#305:** multi-sig proofs are verified concurrently over one shared document loader (deterministic post-collection dedupe; results unchanged).
  - **#304:** the status list credential's proof verification is memoized on the full resolved document (positives-only, TTL-bounded), avoiding N re-verifications of one shared list.
  - **#302:** rollback reports `PARTIALLY_ROLLED_BACK` whenever the failure error carries on-chain artifacts, regardless of the tracked pre-anchoring state.
  - **#314:** added the exported `witnessSigningBytes(digest)` helper and documented the CEL witness signing-byte contract.
  - **#329:** `listObjects(domain, prefix)` is now an optional, documented member of the public `StorageAdapter` interface (additive).

- 37e8730: Content-addressed separation (epic #407 phase 1): resource-update CEL events now reference content by a signed `toHash` instead of embedding the file bytes. **Breaking to the on-log event shape** — a resource-update `update` event's `data` is now `{ resourceId, contentType, previousVersionHash, toHash, toVersion }` with no `content` field, reversing #401's embed-the-bytes shape.

  Content travels as content-addressed blobs alongside a byte-light log: the `serialize()` envelope carries the bytes in its `resources` array (keyed by hash), so offline verification is preserved — `loadAsset` binds `hash(blob) == toHash` (and every envelope resource must match a log-declared hash by resourceId, or it fails closed). The verifier checks only hash-chain continuity on the signed hashes and no longer recomputes `hash(content)` from the event. This shrinks the log so it can be affordably inscribed on Bitcoin in a later phase (#407). Public APIs (`addResourceVersion`, `serialize`, `loadAsset`) are unchanged externally.

- 0e6674a: Fee preview + confirm for did:btco appends (#407 phase 4). Once an asset reaches
  did:btco (the final layer) every authorship append is a mandatory, paid Bitcoin
  inscription with no hosted fallback — phase 4 makes that cost visible up front and
  consented to.

  - `LifecycleManager.estimateAppendCost(asset, appendKind, opts?)` — a non-mutating
    quote for the NEXT btco append, returning `{ satoshis, feeRate, vbytes,
contentBytes }`. It sizes the actual payload (`opts.content` / the in-flight new
    media for `'update'`, the reinscribed DID doc for `'rotate'`) and reuses the same
    fee-rate source and `MAX_REASONABLE_FEE_RATE` cap as the real inscribe path, so
    the quote tracks reality. Zero side effects — no signing, appending, or
    inscription. Throws `ORD_PROVIDER_REQUIRED` without an ordinalsProvider.
  - `inscribeConfirm` gate — a per-call option on `addResourceVersion` and
    `rotateBtcoKeys`, plus a config default on `OriginalsConfig`. `'now'` (default)
    is the phase-3 behavior (inscribe immediately). A callback is awaited with the
    estimate BEFORE any log mutation:
    `true` proceeds; `false` cleanly ABORTS the whole append — no event appended,
    nothing inscribed, the asset left byte-identical (abort-before-mutate). A declined
    append throws `PROVENANCE_APPEND_DECLINED` and emits the new `cel:inscribe-declined`
    event; a subsequent append still works (no poisoned state).

  No defer/re-anchor path: btco is the final layer with no hosted fallback, so the
  only control is proceed-and-pay or abort. Off-btco (did:cel/did:webvh) appends are
  unaffected — they inscribe nothing, so the gate is a no-op.

- 73eac12: Guard the double-inscription hazard with a single shared keyed lock (#303). A new `OperationLock`, keyed by the canonical DID and shared via SDK config, is claimed at the money-spending inscription path so `LifecycleManager.inscribeOnBitcoin` and `MigrationManager` migrations of the same DID can no longer both broadcast paid commit/reveal pairs — replacing the two uncoordinated per-instance in-memory Sets that didn't see each other.
- b1c05f0: Content-as-ordinal, provenance-in-metadata (#407 phase 2). The did:btco
  anchoring inscription now BECOMES the asset: its content is the asset's current
  media (the most-recent resource's bytes) and its CBOR metadata carries the
  byte-light provenance (the did:btco DID document with its `#cel` anchor + the
  full CEL log). The verifier reads the `#cel`/witness commitment from inscription
  metadata (falling back to content for phase-1 inscriptions) and adds a
  content-as-ordinal gate binding the on-chain media to the log's most-recent
  resource hash. A new `LifecycleManager.resolveAssetFromSat(satoshi)` reconstructs
  and fully verifies an asset — provenance and current media — from a bare
  satoshi, with no envelope and no host. Provenance is now recoverable from
  Bitcoin alone. Pure-reference assets (no inline media) inscribe the DID document
  as content and carry no media on-chain. `OrdinalsProvider.createInscription`
  gains a `metadata` parameter (and a `{ content, metadata }` deferred-builder
  return), and `getInscriptionById` surfaces inscription metadata.
- dbe3f10: Ownership is the satoshi, not a CEL event. `transferOwnership` is now a pure Bitcoin sat move that writes nothing to the Cryptographic Event Log — a buyer never inscribes to receive, own, or resell an asset. The CEL is the authorship/provenance record only.

  - **Breaking:** `claimOwnership` is renamed `authorizeSigner` and reframed as _optional_ author-enablement (establishing a signing key to author new provenance); you own an asset by holding its anchoring satoshi, not by calling this.
  - **Breaking:** `ProvenanceChain.transfers`, the transfer query API (`getTransfersFrom`/`getTransfersTo`/`ProvenanceQuery.transfers()`/`TransferQuery`), and the `transferCount` summary field are removed — ownership history lives on the sat's UTXO chain, not the CEL.
  - **New:** `LifecycleManager.getCurrentOwner(asset)` reads the current owner live from the anchoring satoshi (`{ address, outpoint } | null`; throws `ORD_PROVIDER_REQUIRED` only when no ordinals provider is configured; fails open to `null` for non-`did:btco` assets, malformed bindings, or providers without an owner index).
  - The `transfer` CEL event type is now legacy/read-only: verifiers MUST still accept it (existing logs verify unchanged), writers MUST NOT emit it. The transfer CLI command is removed.

  This reverses the earlier decision that made `transfer` a first-class CEL event, re-aligning the implementation with "ownership moves only on Bitcoin."

- 0e6674a: Per-event real-time chain-recoverability (#407 phase 3). Once an asset is on
  did:btco, every authorship append now inscribes on the anchoring sat as it
  happens: `addResourceVersion` inscribes the new event (content = the new media,
  metadata = the event delta + the updated did:btco doc with a fresh `#cel` head),
  and rotations continue to reinscribe. The sat's inscription chain IS the
  always-current log — no point-in-time staleness. `resolveAssetFromSat` now WALKS
  that chain: it enumerates the sat's inscriptions, orders them strictly by
  confirmed block height (fail-closed on a missing height), concatenates each
  inscription's events (a full `celLog` snapshot is a checkpoint; an `events` delta
  extends it) into the full current log, reattaches each on-chain-anchored event's
  bitcoin witness proof, and runs the SAME `verifyEventLog` gate as any log — so a
  gap, a chain-inconsistent inscription, or tampered metadata fails closed.
  `QuickNodeProvider`/`OrdHttpProvider` `getInscriptionById` now decode inscription
  CBOR metadata (present-but-undecodable → clear fail-closed error). btco authorship
  appends are now paid Bitcoin operations: each surfaces a `cel:inscribe-cost`
  estimate, and a btco append with no ordinals provider degrades to a hosted append
  with a `cel:append-inscribe-skipped` signal. Provenance is now real-time
  recoverable from Bitcoin alone.
- a4e440f: Add `QuickNodeProvider`, a production `OrdinalsProvider` backed by a QuickNode Bitcoin endpoint with the Ordinals & Runes add-on. Supports inscription/sat reads (`ord_getInscription`, `ord_getContent`, `ord_getSat`), transaction broadcast (`sendrawtransaction`), confirmation status (`getrawtransaction` + `getblockheader`), and fee estimation (`estimatesmartfee`, converted to sat/vB). Inscription creation/transfer fail loudly since QuickNode does not build or sign transactions — build locally and submit via `broadcastTransaction`. `createOrdinalsProviderFromEnv()` now selects this provider when `QUICKNODE_ENDPOINT` is set.
- e571787: Resource versions are now signed CEL `update` log events instead of advisory
  envelope metadata. `OriginalsAsset.addResourceVersion` is now **async** and
  appends a signed `update` event (via a controller signer bound by
  `LifecycleManager`), degrading with `cel:append-skipped` when no signing key is
  available. `verifyEventLog` gains a resource-update branch that checks
  per-resourceId hash continuity (seeded from genesis) and derives the new content
  hash inline, so a buyer can verify every post-genesis version offline.

  **BREAKING:** `addResourceVersion` returns a `Promise<AssetResource>` (await it),
  and the advisory `AssetEnvelope.unverified.resourceUpdates` field is removed —
  `serialize()` no longer emits it and `loadAsset` folds resource versions from the
  verified log. Regenerate any persisted envelopes that carried it.

- a546db1: `inscribeOnBitcoin` can now inscribe the genesis did:btco onto a caller-chosen
  funding UTXO whose first sat becomes the DID: the sat is derived from the
  provider's sat index (`getFirstSatOfOutput`) and the inscription is
  deterministically constructed to land on it, with the commit txid computed
  locally from the caller `BitcoinSigner`'s broadcast-ready tx. Correctness is
  established at derive time (fire-and-forget) — there is no post-broadcast
  re-check; the caller owns confirmation monitoring, and a post-commit reveal
  failure throws with recovery data (`revealTxHex`) so committed funds are never
  stranded. Callers now control the permanent `did:btco:<sat>` identity instead of
  accepting an arbitrary provider-selected sat. The legacy `inscribeOnBitcoin(asset)` /
  `(asset, feeRate)` path is unchanged. (#369)
- 2443dc2: Add first-class `network: 'testnet'` (testnet4) support. A testnet-configured SDK mints `did:btco:test:<sat>` identifiers and validates `tb1` testnet addresses; the config/DID-identity network unions and prefix maps accept `'testnet'` across `types`, `btcoDid`, `createBtcoDidDocument`, `DIDManager`, `LifecycleManager`, `BitcoinManager`, `BtcoCelManager`, and `bitcoin-address`. The Bitcoin transaction layer already mapped `testnet` → `TEST_NETWORK`. `QuickNodeProvider` accepts `expectedNetwork: 'testnet'` for testnet4 reads/broadcast.
- a546db1: `OriginalsAsset.verify()` now fails closed for hosted (URL-only) resources whose integrity cannot be confirmed. Previously, a resource that carried only a `url` (no inline `content`) silently passed on a structural hex-shape check whenever no `fetch` was injected or the fetch threw. Now a fetch error, a hash mismatch, or the absence of an injected fetcher for a hosted resource all cause verification to return `false` rather than silently pass (fixes #368).

  This closes a tamper-evidence hole in the did:webvh layer, whose entire purpose is HTTPS-hosted, hash-addressed content. Inline-content assets (did:peer / did:cel with embedded bytes) are unaffected — they never reach the URL branch. A resource carrying both `content` and `url` still verifies via the authoritative inline path.

  Behavior change: callers verifying did:webvh (hosted) assets must now pass a `fetch` implementation to `verify({ fetch })`; without one, hosted resources are treated as unverifiable and verification fails.

#### Fixes and hardening

- 9d3c682: Fail loudly instead of fabricating on-chain data in the live Ordinals providers. `OrdHttpProvider` write-path methods (`broadcastTransaction`, `getTransactionStatus`, `estimateFee`, `createInscription`, `transferInscription`) and all `OrdNodeProvider` methods now reject with a `StructuredError` (`*_NOT_IMPLEMENTED`) rather than returning hardcoded placeholder txids, fees, or empty resolution results.
- c23eeef: Fix timing race in `BatchOperationExecutor` fail-fast mode: backoff sleeps are now interruptible via `AbortController`, so a sibling that exhausts its retries and aborts the batch immediately wakes any peers sleeping in backoff rather than requiring their full delay to elapse. This eliminates a race where, under CPU load, item 1's backoff could expire before item 0 had set the abort flag, causing item 1 to start a retry it should never have run.
- db8beba: BBS+ (`bbs-2023`) review follow-ups: `createProof` defaults `mandatoryPointers` to the document's binding field (`/issuer` for credentials, `/holder` for presentations, empty otherwise) so derived proofs stay bound out of the box without throwing on non-credential documents; `DataIntegrityProofManager.createProof` dispatches `bbs-2023` (symmetric with `verifyProof`); `checkProofExpectations` matches `expectedDomain` against string or array `domain`; add and enforce `expectedPresentationHeader` for derived-proof anti-replay, and fail closed when a base proof is presented where a fresh presentation header is required; `Verifier.verifyCredential` forwards the anti-replay/binding options (`expectedChallenge`/`expectedDomain`/`expectedPresentationHeader`/`expectedController`) to the cryptosuite; `jsonPointerToPaths` no longer coerces numeric-looking object keys; `skolemizeExpandedJsonLd` no longer throws on a `null` element; `verifyProof` shares one binding/expectation/key-resolution pass with `verifyDerivedProof` (no duplicated checks or double DID-key resolution); and `CredentialManager.deriveSelectiveProof` now reports mandatory-but-revealed fields (e.g. `/issuer`) as disclosed rather than hidden.
- fbaf69a: Sign the anchoring sat on the secondary btco writer (`BtcoCelManager.migrate` /
  `cel migrate` → btco), completing the anchored-sat binding for every btco path
  and closing the known follow-up (#397) from the Part A cutover. The migrate-to-btco
  CEL event now uses a pin-sat-first inscribe: `bitcoinManager.inscribeData({ buildContent })`
  pins the satoshi before the reveal, so the event body can sign
  `data.to = did:btco:<network>:<sat>` and inscribe the asset's btco DID document
  (whose `#cel` OriginalsCelAnchor commits to that event's chain digest and IS the
  Bitcoin witness artifact, with the `did:cel` back-linked in `alsoKnownAs`). This
  un-quarantines the `BtcoCelManager` btco verifiability path — logs it produces now
  pass `verifyEventLog` instead of failing `UNBOUND_ANCHOR`.

  Fails closed: the sat signed into `data.to`, the sat the inscription landed on, and
  the sat the witness proof carries must all agree, or `migrate` throws rather than
  emitting a mis-anchored log. The witness proof satoshi is normalised to a string
  (the verifier only recognises string sats), and a `lockKey` is passed to
  `inscribeData` so a concurrent inscription of the same asset is rejected before
  broadcast rather than double-paying. The verifier and the production
  `LifecycleManager.inscribeOnBitcoin` path are unchanged.

- 6bb75c1: fix: unify the per-asset CEL-log lock so `addResourceVersion` and lifecycle
  appends can't clobber each other (#400)

  Per-asset CEL appends were serialized by two mutually-invisible locks:
  `OriginalsAsset.#appendChain` (for `addResourceVersion`) and
  `LifecycleManager.inFlightAssets` (for publish/inscribe/rotate/authorize). A
  concurrent `addResourceVersion` and a lifecycle op could interleave across
  await points and clobber each other's signed append (an event silently
  dropped, or a stale-chained event that fails verification).

  Fix: `OriginalsAsset` exposes a `runExclusive()` backed by the existing
  `#appendChain` mutex — now the SOLE per-asset CEL lock — and every lifecycle
  log-mutating op runs its append span (including rollback) through it, taken
  after the non-blocking `inFlightAssets` guard (no lock cycle; guard still
  throws OPERATION_IN_PROGRESS for concurrent same-asset lifecycle ops).

- 784d0ea: Fix a deny-only front-running weakness in did:cel first-anchor-wins uniqueness (#402). `verifyUniqueness` counted **any** inscription that back-linked the did:cel via `alsoKnownAs`, so a non-controller could inscribe `{alsoKnownAs:["did:cel:Z"]}` on their own earlier sat and permanently trip `NON_CANONICAL_ANCHOR`/`AMBIGUOUS_CANONICAL` on an honest mint (deny-only — no theft). Now a competing anchoring on a different sat counts only if its inscribed did:btco document is signed by a key in the log's authorized-key history (genesis controller + rotations); the log's own anchored sat always counts. A bare or unauthorized-key back-link is ignored, so it can no longer deny a mint. Legit controller-signed dupe detection and all fail-closed behavior are preserved.
- d0d88e9: Define the `ResourceMigrated` credential's subject terms in the Originals JSON-LD context (#371). `LifecycleManager.publishToWeb` emits a `ResourceMigrated` credential (attached to `asset.credentials`) whose subject keys — `migratedTo`, `resourceId`, `fromLayer`, `toLayer`, `migratedAt` — the declared `https://originals.build/context` didn't define, so `@vocab` silently absorbed them into a different namespace (`…/vocab#X`) than the explicitly-defined terms (`…/X`). The context now defines them, and a test asserts the emitted `ResourceMigrated` credential's type + every subject key is explicit, guarding against a new field shipping without a context entry.

  Scoped to `ResourceMigrated` because it is the only credential the live lifecycle emits — verification is CEL-based (`verifyEventLog` never reads credentials), and the other `CredentialManager` factories (`MigrationCompleted`/`OwnershipTransferred`/`ResourceCreated`/`ResourceUpdated`) and `KeyRecoveryCredential` have no internal callers. Whether that legacy VC surface stays is the VC-vs-CEL question in #370/#405.

- 06490bb: did:cel uniqueness — first-anchor-wins. A btco-anchored did:cel log now verifies
  only when its anchored sat is the canonical one (the sat of the log's earliest
  on-chain anchoring, lowest confirmed block height grouped by sat), closing the
  malicious-controller duping case where one did:cel is signed onto two sats. Adds
  the `getAnchoringsForDidCel(didCel)` provider capability (implemented on
  OrdMockProvider) and back-links the did:cel in the inscribed btco document's
  alsoKnownAs so anchorings are enumerable. Fail-closed: a provider that cannot
  enumerate or an anchoring missing a block height → UNIQUENESS_UNVERIFIABLE; a
  same-block tie between different sats → AMBIGUOUS_CANONICAL; a non-canonical sat
  → NON_CANONICAL_ANCHOR. Follow-up to the signed-anchored-sat binding.

  Compatibility note: because the check is part of the btco verification contract
  (not opt-in), a btco-anchored did:cel log whose inscribed document predates this
  release and therefore lacks the did:cel back-link in alsoKnownAs will now fail
  UNIQUENESS_UNVERIFIABLE until re-anchored with the current writer shape.

- 8f73929: DID hardening: hash long did:peer suffixes on peer→webvh migration to avoid `ENAMETOOLONG`; fail closed (`unresolvable`) in the btco resolver when the newest inscription is unreadable instead of serving a stale document; pin btco `content_url` fetches to the configured origin and reject non-http(s) schemes/redirects (SSRF); enforce `keyPair`/`externalSigner` mutual exclusion and omit the empty `keyPair` placeholder when an external signer is used; throw instead of minting a keyless `did:btco` when a verification-method multikey cannot be decoded.
- 49cf1d5: Internal refactor (no behavior change): extract `buildResourceManifestService` so the `#resources` `OriginalsResourceManifest` service is constructed in one place instead of being duplicated verbatim in the btco migrate (`inscribeOnBitcoin`) and rotate/authorize (`buildRotatedBtcoDoc`) paths, preventing the two from drifting. The helper's return shape is pinned by an explicit type.
- e236aee: Correct the misleading lifecycle layer label: a did:cel genesis asset now reports `currentLayer: 'did:cel'` instead of `'did:peer'`. `LayerType` gains `'did:cel'` (`'did:peer' | 'did:cel' | 'did:webvh' | 'did:btco'`), and `OriginalsAsset.determineCurrentLayer` maps a `did:cel:` id to `'did:cel'`. The migrate transition table, the publish/inscribe genesis-layer gates, `replayProvenance`, and envelope restore all accept `'did:cel'` as the genesis layer (same migration targets as legacy `'did:peer'`).

  Legacy `did:peer` assets are unchanged — they still report `'did:peer'` and migrate identically. The `ResourceMigrated` publication credential's `fromLayer` is unchanged (spec non-goal: credentials are untouched). did:cel derivation, verification, ownership, and credentials are all unaffected.

- 15faa98: Migration/lifecycle hardening: fix per-item options merge in `MigrationManager.migrateBatch` (per-item `sourceDid`/`targetLayer` no longer clobbered); persist checkpoints and the signed audit trail through shipped storage adapters via a canonical `putObject/getObject` shape (with legacy `put/get` and tombstone/index fallbacks); add a concurrency guard to `transferOwnership` and duplicate-asset detection to `validateBatchTransfer`; make fail-fast batch modes actually stop and return a stable `BatchError` snapshot; implement `atomicRollback` for the publish path; reclaim `FAILED`/`QUARANTINED` states in `StateTracker.cleanupOldStates`; and validate partial-mode storage capability in `StorageValidator`.
- 7d02dc8: Harden `noble-init` so importing the SDK never white-screens a browser app. Under some ESM bundlers the `@noble/ed25519` / `@noble/secp256k1` module namespace is frozen (non-configurable, `hashes` reads `undefined`); the previous init did a raw `Object.defineProperty(mod, 'hashes', …)` that threw `Cannot redefine property: hashes` at import time. Initialization now routes `hashes` creation through the existing `safeSetProperty` (which cannot throw) and skips with a one-time `console.warn` when the namespace can't be configured, instead of crashing every consumer that merely imports the SDK.
- a07ff36: `createOrdinalsProviderFromEnv` now fails fast when `USE_LIVE_ORD_PROVIDER=true`
  but `ORD_PROVIDER_BASE_URL` is unset, blank, or left at the documentation
  placeholder `https://ord.example.com/api`, throwing
  `StructuredError('ORD_PROVIDER_BASE_URL_REQUIRED')` instead of silently building
  a live provider aimed at a nonexistent host. Also corrects a stale signet
  integration test to assert `OrdinalsClient.estimateFee` throws (its hardened
  behavior) rather than returning a fabricated positive fee rate. Related cleanup
  from #328.
- dbe3f10: Harden CEL verifier ordering checks against provider-order fail-open (PR #395 review). The non-cooperative rotation check (d) and the head-freshness "newest anchor" selection now order inscriptions by per-inscription `blockHeight` (via `getInscriptionById`) instead of trusting `getInscriptionsBySatoshi`'s documented oldest-first list order, so a provider returning newest-first can no longer accept a pre-anchor inscription or mask a truncated log. Missing block heights fail closed; same-block ties fall back to list order. Behavior change: an UNCONFIRMED reinscription (whose `blockHeight` is null until it has ≥1 confirmation on OrdHttp/QuickNode) is now rejected by these ordering checks until it confirms — intended, fail-closed.
- 9e61052: Three provenance/money-safety fixes:

  - Verify inline resource content against its declared hash in `createAsset`, `publishResources`, and `inscribeOnBitcoin`, rejecting with `RESOURCE_HASH_MISMATCH` before anything is written, attested, or inscribed (#347).
  - SSRF-harden `OrdinalsClient` (the SignetProvider read path): pin indexer-supplied `content_url` to the configured endpoint's origin, refuse redirects, bound request time, cap response sizes, and cap/batch per-satoshi content downloads (#343).
  - Size transaction inputs by script class (P2WPKH 68 vB, P2TR 57.5 vB, P2WSH a conservative 120 vB) and outputs by destination address class in all fee estimators, so P2WSH-funded commits no longer underpay the requested fee rate and stall (#344).

- 9dddc24: QuickNodeProvider: recognize `testnet4` (and `testnet3`) as the `testnet` network in its `getblockchaininfo.chain` guard. Modern bitcoind reports `chain: "testnet4"`, which previously failed the network check with a false "endpoint serves a different chain" error.
- ae15309: fix: accept `network: 'testnet'` in the `OriginalsSDK` constructor

  `OriginalsConfig.network` has always included `'testnet'` and the entire
  Bitcoin layer handles it (BitcoinManager→`did:btco:test`, transfer→signet
  validation, address validation), but the constructor's validation array
  omitted it — so `OriginalsSDK.create({ network: 'testnet' })` threw
  `Invalid network`. This bricked the landing demo (and any testnet4 consumer)
  whenever a testnet network was configured. The guard now accepts `testnet`.

- 06644c5: Batch of verification, event, and provider hardening fixes:

  - `Verifier.verifyCredentialMultiSig` now enforces the credential validity window and fails closed on (or resolver-checks) a declared `BitstringStatusListEntry`, so expired/revoked multi-sig credentials no longer verify (#340).
  - `CredentialManager.verifyCredentialWithStatus` returns `verified: false` for revoked/suspended credentials; `checkRevocationStatus`/`isRevoked` reject a status list whose `id` doesn't match the credential's reference and document that they trust the caller-supplied list (#345).
  - Status-list trust validation (id match, proof verification, issuer equality) is now a single shared implementation used by both Verifier and CredentialManager (#301).
  - Fail-closed signing refusals key on typed `StructuredError` codes (`ISSUER_BINDING_MISMATCH`, `VM_RETIRED`) instead of error-message wording (#309).
  - `asset:migrated`/`asset:transferred` are mirrored onto the LifecycleManager emitter so `sdk.lifecycle.on(...)` subscriptions and built-in EventLogger metrics fire; `verification:completed` and `batch:progress` are now actually emitted (#346, #352).
  - `Logger.sanitize` is cycle-safe and cannot crash the calling operation; `FileLogOutput` retains batches on failed writes and flushes on process exit (#349, #352).
  - `SignetProvider.estimateFee` fails loudly instead of fabricating an inverted fallback rate; regtest commit change outputs accept testnet-format addresses like the transfer path; cost quotes apply the `MAX_REASONABLE_FEE_RATE` cap (#351).
  - QuickNodeProvider: optional `expectedNetwork` chain check, explicit `contentEncoding` option, txid/inscriptionId/sat shape validation before provenance, content-unavailable distinguished from nonexistent, endpoint token redacted from errors (#350).
  - Prerelease versions no longer pass the pichu/cleffa release gates; Multikey decode validates key lengths; 33-byte "prefixed Ed25519" keys are rejected instead of guessed at; JWT verification pins HS256 and requires a ≥32-char secret (#352).
  - Cross-network `did:btco` guard runs before the DID cache read; LRU eviction no longer deletes entries from persistent cache storage; `addResourceVersion` types `newContent` as `string` (#312, #313, #311).

- be4c5b6: Credential verification hardening: the legacy verification path now fails closed for revoked/compromised verification methods (no `resolveDID` fallback that ignored retirement markers), and Data Integrity proofs must declare `type: "DataIntegrityProof"` — `verifyProof` rejects a mismatched/missing proof type and `createProof` throws symmetrically.
- f10e112: Standardize on W3C VCDM 2.0 and mark the migration subsystem experimental.

  **BREAKING (#300 — VCDM 2.0 only):** `validateCredential` now requires the
  `https://www.w3.org/ns/credentials/v2` context and rejects credentials that
  present only the VCDM 1.1 (`https://www.w3.org/2018/credentials/v1`) context
  (reversing the 1.1 acceptance added in #264). All SDK-emitted credentials now use
  the 2.0 context and the `validFrom` timestamp instead of `issuanceDate`:
  resource credentials, chained credentials, presentations, Bitstring status-list
  credentials, and key-recovery credentials. The 1.1 JSON-LD context remains
  preloaded so previously-issued 1.1 credentials can still be read/verified
  cryptographically, but it is no longer accepted at the structural gate. The
  `VerifiableCredential` type gains optional `validFrom`/`validUntil` and marks
  `issuanceDate`/`expirationDate` as deprecated legacy fields. Fixes a latent
  signing bug where `StatusListManager` emitted a v2 context with `issuanceDate`,
  a term the v2 context does not define (safe-mode canonicalization would fail).

  **BREAKING (#279 — migration subsystem experimental):** `MigrationManager` is no
  longer re-exported from the package entry point. It is experimental and unused in
  production — `OriginalsSDK`/`LifecycleManager` run their own migration flow and
  never use it — so its checkpoint/rollback/audit machinery protected no production
  path. It remains importable from its module path for experimentation. Only the
  `MigrationError` type stays exported (the public event API references it).

- 7f4c42d: Fix the did:webvh write paths to match the options didwebvh-ts actually consumes: `updateDIDWebVH` now translates the merged document into the named update options instead of passing an ignored `doc` (every update was a signed no-op, #338); key rotation and recovery carry forward all non-signing verification methods with their keyAgreement/capability relationships instead of wiping them, and enforce Ed25519 on the new update key (#339); the internal key-pair create/update/rotate paths publish the signing verification method as `#key-0` so the authorized `authentication`/`assertionMethod` fragments reference a VM that exists and third-party proof-purpose verification succeeds (#334). Update fields didwebvh-ts cannot express are now rejected loudly instead of silently dropped.
