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
| Author | Brian's own author DID, `did:webvh:QmXNe1wV5iywioMujrM3KXC5mpbHKkgrFJnQncMRXg84V2:originals.build:authors:brian-richter`, live at https://originals.build/authors/brian-richter/did.jsonl (originals.build #87, `f47ac964`) | The `originals-author-keys/1` key file it was created from (the one whose assertion key is `#key-1`, `z6MktEf9cALwNTcc2VmpjvZD7r7R943syeJJM7oVBeYToA4d`), mode 0600; below as `$AUTHOR_KEYS` | Never. It only signs the Original's entries |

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
  author is Brian's DID, `did:webvh:QmXNe1wV5iywioMujrM3KXC5mpbHKkgrFJnQncMRXg84V2:originals.build:authors:brian-richter`.
- **Size**, from og-test-2: a 226-byte body made a 2,376-byte envelope, in a 111 vB commit plus a
  723 vB reveal (834 vB). Each extra byte of body adds about 0.25 vB. `prepare` prints the exact size
  for the file you choose.
- **Public and permanent:** the file, its title and metadata, and the author DID (brian-richter). `prepare` prints
  this notice before any money moves.

## The author DID: `authors/brian-richter` (decided, and live, 3 December 2026)

Print is authored by Brian's own did:webvh, not og-test-1. It is live:

- **DID:** `did:webvh:QmXNe1wV5iywioMujrM3KXC5mpbHKkgrFJnQncMRXg84V2:originals.build:authors:brian-richter`
- **Log:** https://originals.build/authors/brian-richter/did.jsonl. One entry, version
  `1-QmXfDsVkyhKX3mVFTvy9f9fNqx42DnLG2uM74nkXWPeNvm`, published by originals.build #87 (merged as
  `f47ac964`). Checked read-only on 3 December 2026: HTTP 200, `application/jsonl`, verifies.
- **Assertion key** `#key-1`: `z6MktEf9cALwNTcc2VmpjvZD7r7R943syeJJM7oVBeYToA4d`. The update key is
  `z6MkgGA2guNV68YKbSDh8oNJiX6Us9TLtzqjwN4JayzvttH7`.

**How the CLI points at it: `author --adopt <URL>`.** Do **not** run `author --name brian-richter`:
that creates a new, different DID (its SCID depends on when it is made). `--adopt` does the following,
and signs nothing:
- fetches the log from that URL, with no redirects and HTTP 200 required;
- verifies it, and checks the DID's own address is that URL;
- refuses unless the key file's assertion key is the DID's assertion key, so a key file that cannot
  sign as Brian is caught here, not at broadcast;
- records the DID in `$STATE` as resolved.

`prepare` and `fund` then sign as that DID, with that key file. The key file must be the one the DID
was created from (`$AUTHOR_KEYS` below).

**What must be live, at this URL, before `prepare` and again before `fund`:**
- `https://originals.build/authors/brian-richter/did.jsonl` answers **HTTP 200** without a redirect.
- It verifies as `did:webvh:QmXNe1wV5iywioMujrM3KXC5mpbHKkgrFJnQncMRXg84V2:originals.build:authors:brian-richter`.
- It is byte-for-byte the log adopted into `$STATE`.

The check is read-only. It fetches the URL and reads `$STATE/anchor-state.json`, and writes nothing:

```sh
node packages/sdk/scripts/check-author-log.mjs https://originals.build/authors/brian-richter/did.jsonl "$STATE"
```

It must print `OK` twice: the log is served and verifies, and it is exactly the one in `$STATE`. A
`STOP: …` line, with exit 2, means do not prepare or fund (see "Stop signs").

The log must stay served for good. Verifiers resolve the author from that URL, and it is never
inscribed (D22).

## Fee rate: live, with a hard stop above 10 sat/vB (decided 3 December 2026)

Brian: "Use the live fee rate, stop if it's over 10 sat/vB."

- **Where the rate is set.** A Print's fee rate is fixed when it is prepared: the funding amount and
  the commit and reveal signatures all depend on it. So `prepare` reads the live rate
  (mempool.space `hourFee`, from https://mempool.space/api/v1/fees/recommended) and locks it in.
  Do not pass `--fee-rate`.
- **The hard stop.** Every step runs with `--max-fee-rate 10`:
  - `prepare` refuses to lock in a live rate above 10 sat/vB. It writes no funding key and prints no
    funding address.
  - `fund` reads the live rate again **before signing**, and stops above 10.
  - `broadcast` reads the live rate again **before signing or sending**, and stops above 10.
  - Each stop prints `STOP: the live fee rate is N sat/vB, above the limit of 10 sat/vB; nothing was
    signed or sent`, and nothing is signed or broadcast. Run the same step again later, when the rate
    is lower.
- **When the live rate rose but is still within 10.** `fund` and `broadcast` go ahead at the rate
  locked in at `prepare`, and say so. The inscription may take longer to confirm.
- **After the commit is out.** Once `broadcast` has sent anything, re-running it only resends those
  same signed transactions, whatever the rate, so a fee spike can never leave a commit without its
  reveal.

### Cost at today's rate (checked 2026-12-03 07:51 UTC)

- **Fee rates:** https://mempool.space/api/v1/fees/recommended gave fastest 3, half-hour 3, hour 3
  and economy 2 sat/vB. The CLI uses `hourFee`, which was 3.
- **BTC/CAD:** 80,132, from https://mempool.space/api/v1/prices at the same time.
- **Size:** 842 vB, the estimate `prepare` gave for a 251-byte text body. og-test-2 measured
  111 + 723 = 834 vB for a 226-byte body.

| Live rate | Inscription fees | + postage (stays on the sat) | Funding payment | In CAD |
|---|---|---|---|---|
| 2 sat/vB | 1,684 sats | 1,000 | 2,684 sats | $2.15 |
| 3 sat/vB (today) | 2,526 sats | 1,000 | 3,526 sats | $2.83 |
| 10 sat/vB (the stop) | 8,420 sats | 1,000 | 9,420 sats | $7.55 |

- **Funding wallet's own fee:** the wallet pays its own fee to send the payment, about 150 vB at its
  rate: about 450 sats ($0.36) at 3 sat/vB.
- **Funding ask:** have 11,000 sats ($8.81) available. That covers the worst case under the cap:
  9,420 sats plus the wallet's fee of about 1,500 at 10 sat/vB. At today's rate Brian spends about
  4,000 sats ($3.21), of which 1,000 come back on the sat. `prepare`
  prints the exact figure; send exactly that, or a little more.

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
AUTHOR_KEYS=<path to the key file brian-richter was created from>   # mode 0600; never printed or shared
C=(--state "$STATE" --key "$AUTHOR_KEYS" --network mainnet --ord http://127.0.0.1:8787 --max-fee-rate 10)

# 2. The author: adopt Brian's live DID (see "The author DID"). Reads the URL and the key file; signs nothing.
#    Refuses unless the key file's assertion key is the DID's #key-1. Never use --name here: that makes a new DID.
mkdir -p "$STATE" && chmod 700 "$STATE"
"${OG[@]}" author "${C[@]}" --adopt https://originals.build/authors/brian-richter/did.jsonl

# 2b. Read-only: the author log is live, verifies, and is the one in $STATE. Must print OK twice.
node packages/sdk/scripts/check-author-log.mjs https://originals.build/authors/brian-richter/did.jsonl "$STATE"

# 3. Prepare: reads the LIVE fee rate and locks it in; stops (STOP, nothing written) above 10 sat/vB.
#    Signs the genesis entry LOCALLY and writes the funding key to $STATE (0600). Prints the body, the
#    permanence notice, the size, the fee and the funding address and amount. Sends nothing.
#    Stop here if anything printed is wrong (see "Stop signs"). No --fee-rate: the rate is the live one.
"${OG[@]}" prepare "${C[@]}" --file <work file> --media-type <type> --title "<title>" \
  --body full --holder <Brian's bc1p… holder address>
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
#    It first reads the live fee rate: above 10 sat/vB it stops with STOP and signs nothing.
#    It signs the anchoring entry. Nothing is sent. Run 2b again first: it must still print OK twice.
node packages/sdk/scripts/check-author-log.mjs https://originals.build/authors/brian-richter/did.jsonl "$STATE"
"${OG[@]}" fund "${C[@]}"

# 6. Broadcast: first reads the live fee rate; above 10 sat/vB it stops with STOP, signing and sending
#    nothing. Otherwise it signs the commit and reveal (if not yet signed) and SENDS them, with no
#    further prompt unless its route check warns. This is the point of no return. A re-run resends the
#    same signed transactions (even if the rate has since risen); it never re-signs.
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
| The author check (2b) prints `STOP`: not HTTP 200 (or a redirect), not a did:webvh log, doesn't verify, or isn't byte-for-byte the log adopted into `$STATE` | before `prepare`, and again before `fund` | Don't prepare or fund. The served log must be originals.build #87's file, unchanged. Find out what changed it before going on |
| `author --adopt` says the key file "cannot sign as that author" | step 2 | Wrong key file. Use the one brian-richter was created from (assertion key `z6MktEf9…`). Never create a new author for Print |
| `STOP: the live fee rate is N sat/vB, above the limit of 10 sat/vB` | `prepare`, `fund` or `broadcast` | Nothing was signed or sent. Wait, then run the same step again. Don't remove `--max-fee-rate 10`, and don't pass `--fee-rate` |
| `prepare`'s total isn't what you expected | before funding | Don't fund. Delete `$STATE` and prepare again later |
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
- (Decided 3 December 2026: the live fee rate, with a hard stop above 10 sat/vB; see "Fee rate".)
- (Decided 3 December 2026: the author is Brian's own DID, `authors/brian-richter`, now live; see "The author DID".)
- Where the key file that created brian-richter lives (`$AUTHOR_KEYS`). It must be on the machine running Print, mode 0600.
