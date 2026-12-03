---
"@originals/sdk": major
"@originals/host": minor
"@originals/landing": patch
---

Shared hosts and the SDK keep a historically authorized entry as refused, never as pending (spec #55 and D25; P6.7, P6.8).

- **Host.** A shared host refuses such an entry with `result: "rejected"`, rule `P6.7`, its head, and a reason of `key-removed-since` or `did-deactivated-since`. The host's original reason is kept in `reasonDetail`.
- **SDK.** A save that gets this refusal returns a new `historical-authority` status. The refused entry is stored exactly as submitted (`line`, `historicalAuthorityReason`), and it is never retried, resubmitted, bundled, published or inscribed. The only way forward is a new candidate against the current head.
- **Entries already committed locally** (D25). If a host refuses one for historical authority, the SDK records the refusal and keeps the entry, and anything committed after it, as a local branch labelled refused. The main line returns to the entry's parent, so the entry isn't shown as accepted, isn't in `package()`, publishing or inscribing, and nothing is built on it. `refused()` still returns the exact signed line for recovery, and lists the entries committed after it in `blocked`: they are blocked by the refusal, not refused by the host. `reconcile()` starts from the host's head. A store left part-way by a crash is repaired the next time it is read.
- **Host keeps its evidence** (D25). A host that refuses on the strength of a newer signer DID log supplied with the submission stores that log before it answers. A later submission with the older log can't get the same entry accepted.
- **Locking.** Local decisions for one Original run one at a time. The call to the host runs outside that lock, so a host that calls back into the SDK can't deadlock it.
- **Durability.** `FileStore` syncs the Original's directory whenever it writes `refused/` or `branches/`.
- **Endorsement (P7.20).** A shared host refuses an editor entry on a head that is historically authorized only, with `{result: "rejected", rule: "P7.20"}`. Only a current-key author entry can extend such a head.
- **Host answers.** An acceptance that names the candidate's parent as the head is rejected as `HOST_ANSWER_INVALID`.

Changes existing callers may notice:

- `HostAnswer` and `SubmitResult` each gain a `historical-authority` member.
- `RefusedCandidate` gains required `line`, `blocked`, `blockedLines` and `copies` members.
- `OriginalsStore.putRefused` now merges a later write for the same version (`mergeRefused` is exported for custom stores); it no longer ignores a write with different signed bytes.
- An HTTP 422 for historical authority now resolves as a result, where it used to throw `SubmitRefusedError`.
- The host's refusal `reason` values change; the old value is in `reasonDetail`.
