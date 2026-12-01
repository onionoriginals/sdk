---
"@originals/vh": minor
"@originals/sdk": minor
---

did:og on Bitcoin, following spec #102 (D24): a sat read's and report's holder now carries the output (`{address, outpoint}`), and a known signer sat sharing the holder's output gets a diagnostic. An undecided earlier anchoring publication on the same sat now fails the transfer check. `@originals/vh/og` adds `verifyOriginalForBuyer` and buyer classification with a visit budget; when the budget runs out the result is unavailable, never a partial report. `@originals/sdk/og` adds `checkBuyer` and `originals-og buyer`. Before broadcasting, the anchoring command reads the final route: unknown routing stops, and a known same-output warning needs its own explicit confirmation.

Type changes in `@originals/vh/og`: `MergedSat.holder`, `SatRead.holder`, `PresentationWarning.missing`, `blockedBy` and `AnchoredEvaluator` have new shapes.
