# did:og test vectors (copied fixtures)

Copied verbatim from `aviarytech/originals-spec` pull request 86 (branch `no-inscribed-signers`) at `aee5ba1` (vector files unchanged since `d74f0a9`) (owner decision D22: inscriptions carry no signer histories; the bitcoin vector's author log is a resolved `signer-history` input, `bitcoin/author/did.jsonl` via `bitcoin/resolved.json`), on top of pull request 85 (`2603d47`): directories `vectors/og-1.0-draft.1/`, `vectors/prior-format/` and `vectors/regtest/last-run.json`. Provisional, like
the parts of section 14 they exercise (P14.26). No code from the spec
repository's generator is used: the SDK reproduces these files from its own
implementation, so that it and `vectors/tools/check.mjs` are two independent
implementations (T14-091, D21).

Lifecycle (P7.18, P7.22): the `deactivated/` directory is copied verbatim from merged [spec PR #100](https://github.com/aviarytech/originals-spec/pull/100) at `33ce6940e35b1c7572ed9dab6a0061dc2125638c`. The older vectors remain at the D22 pin above, except their applicable expected reports also carry the lifecycle axis introduced by #100.

The keys are test keys: each secret is
`SHA-256("originals-spec test vector seed: <label>")`. Never use them for anything else.
