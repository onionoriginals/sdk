---
"@originals/vh": minor
"@originals/sdk": major
---

did:og on Bitcoin, following spec #102 (D24).

- **Holder output.** A sat read and a report's holder now carry the output as `{address, outpoint}`. When two reads at the evidence tip put a named did:btco author or editor sat in the same output as the anchoring sat, the report includes a `signer-sat-with-holder` diagnostic (P5.13). It fails neither check.
- **Earlier anchors.** An earlier anchoring publication of the same Original on another sat that cannot be decided now fails the transfer check. The default check is unchanged.
- **Buyers.** `@originals/vh/og` adds `verifyOriginalForBuyer` and buyer classification with a visit budget. `@originals/sdk/og` adds `checkBuyer` and `originals-og buyer`. When the budget runs out, the result is unavailable: there is no partial report and no new report status.
- **Writer.** Before broadcasting, `originals-og anchor` checks where the final transaction sends each did:btco signer's sat. If that routing can't be established, it stops. A known shared output needs a separate confirmation: the code printed with the warning, typed back. `--yes`, "yes" and earlier input never give it. A commit that an earlier SDK version submitted is never continued by this version.

Changes existing callers may notice:

- `@originals/vh/og` types: `MergedSat.holder`, `SatRead.holder`, `PresentationWarning.missing` and `AnchoredEvaluator` have new shapes.
- `verifyOriginal` throws `BuyerVerificationUnavailableError` when the earlier claims supplied exceed the buyer classification budget.
- `@originals/sdk/og`: `OrdExplorer.output()` may return `inscriptions: null`. `readSatEvidence()` returns the new holder shape. `describeTransferCheck()` on a stored report that has a `bitcoin` section without `undecidedEarlierAnchors` (written before this version) says `unavailable` until the Original is verified again.
