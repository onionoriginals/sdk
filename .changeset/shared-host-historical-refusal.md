---
"@originals/sdk": minor
"@originals/host": minor
"@originals/landing": patch
---

Shared hosts and the SDK keep a historically authorized entry as refused, never as pending (spec #55, P6.7, P6.8).

- **Host.** A shared host refuses such an entry with `result: "rejected"`, rule `P6.7`, its head, and a reason of `key-removed-since` or `did-deactivated-since`. The host's original reason is kept in `reasonDetail`.
- **SDK.** A save that gets this refusal returns a new `historical-authority` status. The refused entry is stored exactly as submitted (`line`, `historicalAuthorityReason`), and it is never retried, resubmitted, bundled, published or inscribed. The only way forward is a new candidate against the current head.
- **Entries already committed locally.** If the host refuses one for historical authority, the refusal is recorded and the save fails with `CANDIDATE_REFUSED`, not as a fork.
- **One submission at a time.** Saves and commits of the same Original in one SDK instance are serialized, so a version is never both refused and committed.
- **Durability.** A first refusal survives power loss in `FileStore`.
- **Host answers.** An acceptance that names the candidate's parent as the head is rejected as `HOST_ANSWER_INVALID`.

Changes existing callers may notice:

- `HostAnswer` and `SubmitResult` each gain a `historical-authority` member.
- `RefusedCandidate` gains a required `line`.
- An HTTP 422 for historical authority now resolves as a result, where it used to throw `SubmitRefusedError`.
- The host's refusal `reason` values change; the old value is in `reasonDetail`.
