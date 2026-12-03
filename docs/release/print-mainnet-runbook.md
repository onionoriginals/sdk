# Print on Bitcoin mainnet: runbook

"Print" puts an Original on Bitcoin. `originals-og anchor` (packages/sdk/src/og/cli.ts) signs a
did:og Original (og:1.0-draft.1), inscribes it on its own sat with the file in full, and verifies it
back from Bitcoin. There is no separate "Print" feature in this repository or in originals.build;
this is that flow. The owner runs every mainnet step: nobody else funds, signs or broadcasts.

## What is proven, and where

| Evidence | Network | What it covers |
|---|---|---|
| og-test-1 (did:og `QmZP2T…`, inscription #127983943, block 977095) | mainnet, 21 Nov 2026 | The whole CLI flow with real money: author, prepare, fund, broadcast, verify |
| og-test-2 (did:og `QmatdyXa…`, sat 1927917275415833, reveal `c4cff529…5b6b`, block 977145) | mainnet, 22 Nov 2026 | The same with the file inscribed in full (`--body full`, 226-byte text/markdown) and the author log resolved (D22); verify passed at tip 977150, every axis verified, no diagnostics |
| `regtest` CI job (`bun run regtest`) | regtest | Runs on every pull request; it passed on this one |
| Unit tests (packages/sdk, packages/vh) | none | The CLI steps against stub chains, and the changes in this pull request |
| Testnet4 run (og-test-3) | testnet4 | **Not completed.** Funded by a faucet, but the funding transaction had not confirmed after hours (testnet4 was mining mostly empty blocks), and a local ord was still building its sat index. It adds nothing the two mainnet runs don't already show. |

What this pull request changes: only the ord explorer defaults for signet and testnet, the Cloudflare
error message, this runbook and the ord proxy script. The mainnet path's signing, sizing and
broadcast code is the code that ran og-test-1 and og-test-2.

## Who holds what

| Role | What | Where the key is | Touches funds |
|---|---|---|---|
| Funding wallet | Any mainnet wallet Brian controls, any address type (Sparrow, Xverse, a hardware wallet, …) | Brian's wallet | Sends one payment |
| One-time funding address | A taproot (P2TR, `bc1p…`) address that `prepare` derives from a fresh key | `$STATE/anchor-state.json`, mode 0600, on the machine running the CLI | Holds the payment until the reveal spends it |
| Holder | Brian's ordinals-capable taproot (`bc1p…`) address | Brian's wallet | Receives the sat, with 1,000 sats of postage |
| Author | Brian's own author DID, `did:webvh:<SCID>:originals.build:authors:brian-richter`, served at https://originals.build/authors/brian-richter/did.jsonl (see "The author DID") | Brian's author key file, e.g. `~/originals-keys/brian-richter-keys.json` (mode 0600, `originals-og keygen`) | Never. It only signs the Original's entries |

No private key is ever printed by the CLI, put in this repository or sent anywhere. Keep `$STATE` until
the reveal confirms; it is the only copy of the funding key and the signed transactions.

## What gets inscribed

- **One inscription** on the funding output's first sat. That sat becomes the Original's anchor,
  `did:btco:<sat>`, and goes to the holder address with 1,000 sats of postage.
- **Content type** is the file's media type, e.g. `text/markdown`. **Metaprotocol** is `og`.
- **Body** is the file in full (`--body full`).
- **Metadata** is the CBOR of the Original's two signed entries: genesis, and the anchoring entry
  naming the sat. It holds no author history (D22).
- **The Original** is a new did:og, named by its genesis entry. Its title is `--title`, and its
  author is Brian's DID, `did:webvh:<SCID>:originals.build:authors:brian-richter`.
- **Size**, from og-test-2: a 226-byte body made a 2,376-byte envelope, in a 111 vB commit plus a
  723 vB reveal (834 vB). Each extra byte of body adds about 0.25 vB. `prepare` prints the exact size
  for the file you choose.
- **Public and permanent:** the file, its title and metadata, and the author DID (brian-richter). `prepare` prints
  this notice before any money moves.

## The author DID: `authors/brian-richter` (decided 3 December 2026)

Print is authored by Brian's own did:webvh, not og-test-1. Its log is published by a separate
originals.build pull request (Originaux's draft, `apps/landing/authors/brian-richter/did.jsonl`),
which is merged only with Brian's OK.

**How the CLI points at it.** The CLI does not take a DID string. The `author` step creates the DID
from the key file (`--key`) and `--name brian-richter`, and stores it in `$STATE`, along with the
`did.jsonl` to serve. `prepare` and `fund` then sign as that DID, with that key file's assertion key.
The SCID depends on the time it was created, so it has to happen once, in this order:

1. Brian makes his key file: `node packages/sdk/dist/og/cli.js keygen --out ~/originals-keys/brian-richter-keys.json`.
   Mode 0600; never share or commit it.
2. Brian runs the `author` step (step 2 below) in the Print `$STATE`. It writes `$STATE/did.jsonl`
   and stops at "Is it served at https://originals.build/authors/brian-richter/did.jsonl?". Answer
   **no** for now: the record stays in `$STATE`, and re-running resumes from it.
3. **That exact file**, byte for byte, is what the originals.build pull request serves at
   `apps/landing/authors/brian-richter/did.jsonl`. If the pull request already carries a
   `did.jsonl` made anywhere else, or from another key file, replace it with `$STATE/did.jsonl`:
   the CLI refuses a served log that differs from the one it created, and a log made from another
   key cannot be signed for.
4. Brian OKs that pull request; it is merged and deployed.
5. The read-only check below passes. Then re-run the `author` step and answer **yes**: it fetches
   the log, verifies it, checks it is byte-for-byte `$STATE/did.jsonl`, and marks the author resolved.

**What must be live before `prepare`, and again before `fund`:**
- `https://originals.build/authors/brian-richter/did.jsonl` answers **HTTP 200** without a redirect,
  served as `application/jsonl` (originals.build serves `apps/landing/authors/<name>/did.jsonl` this way).
- The log verifies as `did:webvh:<SCID>:originals.build:authors:brian-richter`.
- It is byte-for-byte the log in `$STATE`, the one the CLI signs as.

The check is read-only (it fetches the URL and reads `$STATE/anchor-state.json`; it writes nothing):

```sh
node packages/sdk/scripts/check-author-log.mjs https://originals.build/authors/brian-richter/did.jsonl "$STATE"
```

Exit 0 prints `OK: … verifies, latest version …` and `OK: it is exactly the author log in $STATE`.
Exit 2 prints `STOP: …` (the stop signs are below). Before the pull request is live, it prints
`STOP: … answered HTTP 404`, which is expected and means: do not prepare.

The log must stay served for good. Verifiers resolve the author from that URL, and it is never
inscribed (D22). If it is removed later, the Print still exists on Bitcoin, but its author can no
longer be checked.

## Cost (checked 2026-12-03 07:51 UTC)

- **Fee rates:** https://mempool.space/api/v1/fees/recommended gave fastest 3, half-hour 3, hour 3
  and economy 2 sat/vB.
- **BTC/CAD:** 80,132, from https://mempool.space/api/v1/prices at the same time.
- **Size:** 842 vB, the estimate `prepare` gave for a 251-byte text body.

| Fee rate | Inscription fees | + postage (stays on the sat) | Funding payment | In CAD |
|---|---|---|---|---|
| 2 sat/vB | 1,684 sats | 1,000 | 2,684 sats | $2.15 |
| 3 sat/vB (current) | 2,526 sats | 1,000 | 3,526 sats | $2.83 |
| 10 sat/vB (ceiling) | 8,420 sats | 1,000 | 9,420 sats | $7.55 |

- **Funding wallet's own fee:** the wallet pays its own fee to send the payment, about 150 vB at the
  rate it picks: about 450 sats ($0.36) at 3 sat/vB.
- **Of the funding payment,** the 1,000 sats of postage come back to Brian's holder address with the
  sat; only the inscription fees are spent.
- **Funding ask:** have 10,000 sats available. At today's rate, Brian sends about 3,526 sats (the
  exact figure is what `prepare` prints) plus his wallet's ~450-sat fee: about 4,000 sats ($3.21),
  of which 1,000 come back on the sat.

## Commands, in order

Run them from the repository root, with the SDK built.

**Before any money moves (read-only, or signing locally only):**

```sh
bun install && bun run build                                   # read-only

# 1. An ord index that answers scripts (ordinals.com answers scripts with a Cloudflare 403).
#    Reads ~/originals-keys/quicknode-endpoint (mode 0600); listens on 127.0.0.1:8787 only.
bun packages/sdk/scripts/ord-quicknode-proxy.ts                # read-only; leave it running

OG=(node packages/sdk/dist/og/cli.js anchor)
STATE=~/originals-anchor/print-1                                # new, empty directory
C=(--state "$STATE" --key ~/originals-keys/brian-richter-keys.json --network mainnet --ord http://127.0.0.1:8787)

# 2. The author (see "The author DID"): creates Brian's DID from his key file, LOCALLY, and writes
#    $STATE/did.jsonl. Answer "no" until that file is live on originals.build; then re-run and answer "yes".
mkdir -p "$STATE" && chmod 700 "$STATE"
"${OG[@]}" author "${C[@]}" --name brian-richter

# 2b. Read-only: the author log is live, verifies, and is the one in $STATE. Must print OK twice.
node packages/sdk/scripts/check-author-log.mjs https://originals.build/authors/brian-richter/did.jsonl "$STATE"

# 3. Prepare: signs the genesis entry LOCALLY and writes the funding key to $STATE (0600).
#    Prints the body, the permanence notice, the size, the fee and the funding address and amount.
#    Sends nothing. Stop here if anything printed is wrong (see "Stop signs").
"${OG[@]}" prepare "${C[@]}" --file <work file> --media-type <type> --title "<title>" \
  --body full --holder <Brian's bc1p… holder address> [--fee-rate <sat/vB>]
```

**Funding (money moves, from Brian's wallet):**

4. From the funding wallet, send **one output** of at least the printed amount to the printed `bc1p…`
   funding address. Use coin control: spend only plain bitcoin, never an output holding inscriptions
   or rare sats.

**Signs, then broadcasts:**

```sh
# 5. Fund: waits for the funding output to confirm once, finds its first sat (refusing a sat that
#    already carries an Originals inscription), checks the local copy, then ASKS:
#    "Sign the anchoring entry for did:btco:<sat> and inscribe 1 inscription(s) on mainnet?". Type yes.
#    It signs the anchoring entry. Nothing is sent. Run 2b again first: it must still print OK twice.
node packages/sdk/scripts/check-author-log.mjs https://originals.build/authors/brian-richter/did.jsonl "$STATE"
"${OG[@]}" fund "${C[@]}"

# 6. Broadcast: signs the commit and reveal (if not yet signed) and SENDS them. No further prompt
#    unless its route check warns. This is the point of no return. A re-run resends the same signed
#    transactions; it never re-signs.
"${OG[@]}" broadcast "${C[@]}"
```

**Afterwards (read-only):**

```sh
# 7. Verify from Bitcoin: waits for the reveal to be 6 deep (~1 hour), resolves the author log, writes the report.
"${OG[@]}" verify "${C[@]}" --out "$STATE/last-run.json"
```

`verify` prints `PASS` and exits 0 only if outcome is `verified`, bitcoin is `anchored`, state is
`current`, the transfer check passes, and the author log is served and reaches the versions the
entries name. `last-run.json` holds txids, the sat and the report, and no keys.

## Dry run

- **Step 3 (`prepare`) is the mainnet dry run.** It shows exactly what will be inscribed and what it
  costs, and nothing moves. To stop, delete `$STATE` before funding.
- **The same commands also run on testnet4** with `--network testnet --ord <local ord with --index-sats>`.
  This was not completed for this release (see the table above); og-test-1 and og-test-2 are the
  end-to-end proof.

## Verify

- **Transactions:** `https://mempool.space/tx/<commit txid>` and `https://mempool.space/tx/<reveal txid>`.
  Both txids are in `last-run.json` under `transactions`, and `broadcast` prints them. The reveal
  should reach 6 confirmations.
- **The inscription:** `https://ordinals.com/inscription/<reveal txid>i0` in a browser. It should
  show metaprotocol `og` and content type as chosen, on the sat `last-run.json` names, at the
  holder address.
- **The sat:** `https://ordinals.com/sat/<sat>`.
- **On originals.build:** `https://originals.build/originals/did:btco:<sat>` reads it from Bitcoin
  and verifies it in the browser.

## Stop signs, and what to do

| Sign | When | Do |
|---|---|---|
| The author check (2b) prints `STOP`: not HTTP 200 (e.g. 404 before the originals.build pull request is live, or a redirect), not a did:webvh log, does not verify, or not byte-for-byte `$STATE/did.jsonl` | before `prepare`, and again before `fund` | Don't prepare, and don't fund. Fix the served file (it must be `$STATE/did.jsonl`, deployed). Re-run the check until it prints OK twice |
| The `author` step keeps waiting ("the DID to resolve … not served yet", or "the served log differs from the one created") | step 2 | Same as above. Never re-create the author in a new `$STATE` after the log is published: that makes a different DID |
| Fee rate above 10 sat/vB, or `prepare`'s total not what you expected | before funding | Don't fund. Delete `$STATE`, re-run `prepare` later or with `--fee-rate` |
| The notice shows the wrong file, title or author | before funding | Don't fund. Delete `$STATE` and prepare again |
| The funding wallet would spend an output holding inscriptions or rare sats | funding | Stop. Use coin control to spend plain bitcoin only |
| Paid less than the printed amount, or in two outputs | `fund` waits | Send one more single output of the full amount to the same address; `fund` takes the first that is large enough. The short one stays at the funding address, which only `$STATE` can spend |
| `fund` refuses the sat (already carries an Originals inscription) | `fund` | Fund again from another output. The first payment stays spendable with the `$STATE` key; don't delete `$STATE` |
| `HTTP 403 from a Cloudflare challenge` | any step | Start the ord proxy (step 1) and pass `--ord` |
| `broadcast` says "submitted, not observed", or a tx drops from the mempool | after broadcast | Run `broadcast` again: it resends the same signed transactions. Never delete `$STATE` before the reveal confirms |
| Fees spike after broadcast and it sits unconfirmed | after broadcast | Wait, and rebroadcast if dropped. There is no fee-bump (RBF/CPFP) step in the CLI; ask before attempting one by hand |
| `verify` not `PASS` | after 6 blocks | Keep `last-run.json` and `$STATE`, and report the diagnostics. The inscription is permanent; the fix is on the verifier or the author host side |

**Rollback:** before step 6 nothing is on Bitcoin. Funds sent to the funding address can be recovered
only with `$STATE`'s key, so never delete `$STATE` while it holds money. After step 6 the
inscription is permanent and cannot be removed.

## Decisions for the owner

- What to Print: the file, its media type and its title (all public and permanent).
- The holder address (`bc1p…`). og-test-1 and og-test-2 used `bc1p0gv9…3p3w`.
- The fee rate: mempool.space's current rate (default) or a fixed `--fee-rate`.
- (Decided 3 December 2026: the author is Brian's own DID, `authors/brian-richter`; see "The author DID".)
