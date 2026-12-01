---
"@originals/sdk": minor
"@originals/host": minor
"@originals/landing": patch
---

Shared hosts and the SDK keep a historically authorized entry as refused, never as pending (spec #55, P6.7, P6.8). A shared host refuses such an entry with `result: "rejected"`, rule `P6.7`, its head, and a reason of `key-removed-since` or `did-deactivated-since`. The SDK's save returns a new `historical-authority` status and stores the refused entry exactly as submitted (`line`, `historicalAuthorityReason`). It never retries, resubmits, bundles, publishes or inscribes the entry; the only way forward is a new candidate against the current head.
