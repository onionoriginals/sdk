# Print on Bitcoin mainnet: runbook

"Print" puts an Original on Bitcoin. `originals-og anchor` (packages/sdk/src/og/cli.ts) signs a
did:og Original (og:1.0-draft.1), inscribes it on its own sat with the file in full, and verifies it
back from Bitcoin. There is no separate "Print" feature in this repository or in originals.build;
this is that flow. The owner runs every mainnet step: nobody else funds, signs or broadcasts.
**Never use `anchor run` on mainnet**: it chains every step; this runbook runs them one at a time.

## What is proven, and what is not

| Evidence | Network | What it covers |
|---|---|---|
| og-test-1 (did:og `QmZP2T…`, inscription #127983943) | mainnet, mined 22 Nov 2026 20:13 UTC, block 977095 | The CLI flow of that day with real money: author (`--name`), prepare, fund, broadcast, verify |
| og-test-2 (did:og `QmatdyXa…`, sat 1927917275415833, reveal `c4cff529…5b6b`, block 977145) | mainnet, 22 Nov 2026 | The same with the file inscribed in full (`--body full`, 226-byte text/markdown) and the author log resolved (D22); verify passed at tip 977150 |
| `og-anchor-regtest.ts --print` (CI: the "Regtest creator journey" workflow; also `bun run --cwd packages/sdk regtest:og`) | regtest (Bitcoin Core + ord 0.29) | **This runbook's path, end to end, with this pull request's code:** `author --adopt` of a DID already published, `prepare` at the live rate with no `--fee-rate` under `--max-fee-rate` (a cap below the live rate stops it with nothing saved), fund with exactly the printed amount, broadcast, verify PASS; then every case in "Recovery" (`anchor sweep`) |
| Unit tests (packages/sdk/tests/unit/og) | none | Each change below against stub chains |
| Testnet4 run (did:og `QmPsnchy…`, sat 743495046737521, inscription `4ddf9c98…5d80i0`, reveal in block 164596) | testnet4, 3 Dec 2026 | The Esplora (mempool.space) path with this pull request's code: fund, broadcast, verify **PASS** at tip 164601 (6 confirmations; outcome verified, state current, bitcoin anchored, transfer check passes, author log served). Its first broadcast hit the bug fixed below and sent nothing; the rebroadcast with the fix sent and confirmed. 111 + 731 = 842 vB for 251 bytes. Its author was og-test-1 (`--name`), not `--adopt`, and it ran without `--max-fee-rate` stops; regtest covers those |

**What changed since og-test-2** (none of it ran on mainnet):
- **The fee cap**, `--max-fee-rate` (anchor.ts: `usableFeeRate`, `liveFeeRateWithinCap`, and the checks
  in `prepare`, `fund` and `broadcast`; cli.ts: the flag). A rate that is missing, not a number, or ≤ 0
  stops the step.
- **`author --adopt <URL>`** (anchor.ts `stepAdoptAuthor`; cli.ts). og-test-1 and og-test-2 created
  their author with `--name`.
- **`scripts/check-author-log.mjs`**, the read-only author check (new).
- **`anchor sweep`**, recovery (anchor.ts `stepSweep`, inscribe.ts `sweepTx`; new).
- **On mainnet, `prepare` refuses a holder that is not `bc1p…`**, and stores `--file` as an absolute path.
- **Esplora transaction status** (chain.ts `txConfirmations`). mempool.space answers
  `/tx/<txid>/status` with `{"confirmed":false}` even for a txid it has never seen (checked 3 Dec 2026, on
  mainnet, testnet4 and signet). The CLI read that as "in the mempool", so `broadcast` could skip
  sending and report `pending`. It now reads `/tx/<txid>`, which is 404 for an unknown transaction.
  Regtest uses Bitcoin Core RPC, not Esplora, so **the regtest run does not cover this code path**;
  the testnet4 run does.
- The ord explorer defaults for signet and testnet, the Cloudflare 403 message, the ord proxy script.

**Untested end to end:** the mainnet path with this code. Regtest runs every runbook step (Core RPC),
testnet4 runs the mempool.space path (without `--adopt`), and og-test-1 and og-test-2 prove the
signing and sizing on mainnet. Nothing has gone from adopt to verify on mainnet with this build.

## Who holds what

| Role | What | Where the key is | Touches funds |
|---|---|---|---|
| Funding wallet | Any mainnet wallet Brian controls, any address type (Sparrow, Xverse, a hardware wallet, …) | Brian's wallet | Sends one payment |
| One-time funding address | A taproot (P2TR, `bc1p…`) address that `prepare` derives from a fresh key | `$STATE/anchor-state.json`, mode 0600, on the machine running the CLI, plus the encrypted backup (step 3b) | Holds the payment until the reveal spends it |
| Holder | Brian's ordinals-capable taproot (`bc1p…`) address | Brian's wallet | Receives the sat, with 1,000 sats of postage **plus any overpayment** |
| Author | `did:webvh:QmXNe1wV5iywioMujrM3KXC5mpbHKkgrFJnQncMRXg84V2:originals.build:authors:brian-richter`, live at https://originals.build/authors/brian-richter/did.jsonl (originals.build #87, `f47ac964`) | The `originals-author-keys/1` key file it was created from, mode 0600; below as `$AUTHOR_KEYS` | Never. It signs the Original's entries |

**The key file controls the DID.** It holds both the assertion key (`#key-1`, which signs the Original)
and the DID's **update key** (`z6MkgGA2…`, keys.ts). Whoever has it can rewrite
`did:webvh:…:brian-richter`. Treat it like a wallet seed: mode 0600, never copied into a repository, chat,
cloud folder or shared machine.

No private key is ever printed by the CLI, put in this repository or sent anywhere. **Never delete
`$STATE` after step 4**: it is the only copy (with its backup) of the funding key and the signed transactions.

## What gets inscribed

- **One inscription** on the funding output's first sat. That sat becomes the Original's anchor,
  `did:btco:<sat>`, and goes to the holder address with 1,000 sats of postage.
- **Content type** is the file's media type, e.g. `text/markdown`. **Metaprotocol** is `og`.
- **Body** is the file in full (`--body full`).
- **Metadata** is the CBOR of the Original's two signed entries: genesis, and the anchoring entry
  naming the sat. It holds no author history (D22).
- **Size limit:** metadata plus body at most **350,000 bytes** per inscription (P9.17). A larger file is
  split into parts on the same sat; `prepare` prints how many. Keep Print to one inscription.
- **The Original** is a new did:og, named by its genesis entry. Its title is `--title`; its author is
  Brian's DID.
- **Size:** og-test-2 measured 111 + 723 = 834 vB for a 226-byte body; the testnet4 run 111 + 731 = 842 vB
  for 251 bytes. **Use 846 vB** for planning. Each extra byte of body adds about 0.25 vB. `prepare`
  prints the exact size for the file chosen.
- **Public and permanent:** the file, its title and metadata, and the author DID. `prepare` prints
  this notice before any money moves.

## The author DID: `authors/brian-richter` (decided, and live, 3 December 2026)

- **DID:** `did:webvh:QmXNe1wV5iywioMujrM3KXC5mpbHKkgrFJnQncMRXg84V2:originals.build:authors:brian-richter`
- **Log:** https://originals.build/authors/brian-richter/did.jsonl. One entry, version
  `1-QmXfDsVkyhKX3mVFTvy9f9fNqx42DnLG2uM74nkXWPeNvm`. Checked read-only on 3 December 2026 with the
  check below: HTTP 200, `application/jsonl`, verifies, that version.
- **Assertion key** `#key-1`: `z6MktEf9cALwNTcc2VmpjvZD7r7R943syeJJM7oVBeYToA4d`. Update key
  `z6MkgGA2guNV68YKbSDh8oNJiX6Us9TLtzqjwN4JayzvttH7`.

**`author --adopt <URL>`**, never `author --name brian-richter` (that creates a new, different DID).
`--adopt` signs nothing. It:
- fetches the log with no redirects, and needs HTTP **200** (any other status, 2xx included, is refused);
- verifies it, and checks the DID's own address is that URL;
- refuses unless the key file's assertion key is an assertion key of the DID;
- records the DID in `$STATE` as resolved.

**The author check** (`scripts/check-author-log.mjs`, read-only: it fetches the URL and reads
`$STATE/anchor-state.json`, writes nothing). It stops (exit 2, `STOP: …`) unless all of these hold:
- the URL is the DID's own address and answers HTTP 200 without a redirect;
- the served DID is the pinned one, it verifies, and its latest version is the pinned one;
- the served log is byte-for-byte the one in `$STATE`.

A missing `$STATE` also stops it, with exit 2 and a plain message. It must print `OK` twice. The log
must stay served for good: verifiers resolve the author from that URL (D22).

## Fee rate: live, with a hard stop above 10 sat/vB (decided 3 December 2026)

Brian: "Use the live fee rate, stop if it's over 10 sat/vB."

- **Where the rate is set.** `prepare` reads the live rate (mempool.space `hourFee`) and locks it in;
  the funding amount and every signature depend on it. Do not pass `--fee-rate`.
- **The hard stop**, `--max-fee-rate 10` on every step:
  - `prepare` refuses to lock in a rate above 10. It writes no funding key and prints no address.
  - `fund` reads the live rate again **before signing**; `broadcast` **before signing or sending**.
  - A stop prints `STOP: the live fee rate is N sat/vB, above the limit of 10 sat/vB; nothing was signed
    or sent`. Run the same step again later.
  - A rate that is missing or not a positive number (`STOP: the live fee rate is not a usable number`)
    stops the same way. The cap never fails open.
- **Rose but still within 10:** `fund` and `broadcast` go ahead at the locked rate, and say so.
- **After the commit is out:** once `broadcast` has sent it, or the network already holds it, a re-run only
  resends the same signed transactions, with no rate check, so a spike never strands a commit.

**Timing rule:**
1. Check https://mempool.space/api/v1/fees/recommended: `hourFee` ≤ 10, before step 3.
2. Run `prepare` (step 3) **right before** funding (step 4).
3. If more than **30 minutes** pass between `prepare` and step 4, run `prepare` again (same `$STATE`;
   nothing is funded yet), and fund the amount it prints then.
4. **Never run `prepare` again after step 4.** The funding address and amount are fixed from then on.

### Cost (recompute on the day)

Checked 2026-12-03 07:51 UTC: `hourFee` 3 sat/vB; BTC/CAD 80,132 (https://mempool.space/api/v1/prices).
At 846 vB:

| Live rate | Inscription fees | + postage (stays on the sat) | Funding payment | In CAD |
|---|---|---|---|---|
| 2 sat/vB | 1,692 sats | 1,000 | 2,692 sats | $2.16 |
| 3 sat/vB | 2,538 sats | 1,000 | 3,538 sats | $2.84 |
| 10 sat/vB (the stop) | 8,460 sats | 1,000 | 9,460 sats | $7.58 |

- **Send exactly what `prepare` prints.** Any surplus is not refunded: it goes to the holder output
  with the sat (anchor.ts), out of reach of normal spending in an ordinals wallet.
- **Ceiling** = (846 vB × 10) + 1,000 + the funding wallet's own fee (about 150 vB × 10 = 1,500) = 10,960
  sats, plus about 20% headroom: **about 13,200 sats**. This is a **balance check only**: the wallet
  should hold at least that in plain bitcoin before step 3. It is not an amount to send.

## Commands, in order

Two terminals, on the machine that holds `$AUTHOR_KEYS`. Both use **bash**: run `bash` first in each.
In an interactive zsh, the `#` comments below are errors unless you `setopt interactive_comments`.
**Paste one numbered step at a time**, and wait for it to finish. `fund` and `broadcast` read their answers
from a real terminal (a TTY). They refuse piped input and anything typed or pasted before the question
appears, so a pasted block that runs past them answers nothing.

**Terminal A: the ord proxy** (ordinals.com answers scripts with a Cloudflare 403). Reads
`~/originals-keys/quicknode-endpoint` (mode 0600) and listens on 127.0.0.1:8787 only. Leave it running.

```bash
cd <the sdk repository>
bun packages/sdk/scripts/ord-quicknode-proxy.ts
```

**Terminal B: everything else.**

```bash
# 0. Setup (read-only). Exact dependencies from the lockfile, then build.
cd <the sdk repository>
bun install --frozen-lockfile && bun run build

OG=(node packages/sdk/dist/og/cli.js anchor)
STATE="$HOME/originals-anchor/print-1"                         # new, empty directory
AUTHOR_KEYS="<absolute path to the key file brian-richter was created from>"
FILE="<absolute path to the work file>"                       # absolute: fund and broadcast read it again
DID=did:webvh:QmXNe1wV5iywioMujrM3KXC5mpbHKkgrFJnQncMRXg84V2:originals.build:authors:brian-richter
VERSION=1-QmXfDsVkyhKX3mVFTvy9f9fNqx42DnLG2uM74nkXWPeNvm
LOG_URL=https://originals.build/authors/brian-richter/did.jsonl
C=(--state "$STATE" --key "$AUTHOR_KEYS" --network mainnet --ord http://127.0.0.1:8787 --max-fee-rate 10)

# The key file must be mode 600 (it controls the DID). Must print 600.
stat -f %Lp "$AUTHOR_KEYS"                                     # macOS; on Linux: stat -c %a

# Read-only: the proxy answers (prints a block height).
curl -s http://127.0.0.1:8787/blockheight; echo
```

```bash
# 2. The author: adopt the live DID. Reads the URL and the key file; signs nothing. Never --name.
mkdir -p "$STATE" && chmod 700 "$STATE"
"${OG[@]}" author "${C[@]}" --adopt "$LOG_URL"
```

```bash
# 2b. Read-only author check. Must print OK twice; STOP (exit 2) means stop.
node packages/sdk/scripts/check-author-log.mjs --did "$DID" --version "$VERSION" "$LOG_URL" "$STATE"
```

```bash
# 3. Prepare. First check hourFee <= 10 (Timing rule). Reads the LIVE rate and locks it in; above 10
#    it stops and writes nothing. Signs the genesis entry LOCALLY and writes the funding key to $STATE (0600).
#    Prints the body, the permanence notice, the size, the fee, the funding address and the amount.
#    Sends nothing. The holder must be bc1p… (refused otherwise on mainnet).
"${OG[@]}" prepare "${C[@]}" --file "$FILE" --media-type <type> --title "<title>" \
  --body full --holder <Brian's full bc1p… holder address>
```

**Check the holder.** Before going on, show the holder's receive address **on the wallet's own screen**
(the hardware device, if there is one). Compare it, every character, with the `--holder` that
`prepare` printed. It must start with `bc1p`. If it differs, stop: delete `$STATE` (nothing is funded
yet) and redo steps 2, 2b and 3.

```bash
# 3b. Back up $STATE, encrypted, BEFORE funding (it is the only key to the funding address).
#     macOS native: prompts for a new password. Keep the .dmg off this machine (e.g. a USB key);
#     keep the password apart from it.
hdiutil create -encryption AES-256 -fs APFS -srcfolder "$STATE" -volname print-1-state \
  "$HOME/print-1-state-$(date +%Y%m%d%H%M).dmg"
```

The backup was tested on 3 Dec 2026 on a dummy directory. It mounts with the password, gives back a
byte-identical, 0600 file, and refuses a wrong password. Redo 3b if you re-run `prepare`.

**4. Fund (money moves, from Brian's wallet).** Send **one output of exactly the amount `prepare`
printed** to the printed `bc1p…` funding address. Not more (the surplus goes to the holder) and not less
(see Recovery). Use coin control: spend only plain bitcoin, never an output holding inscriptions or
rare sats. After this step, never run `prepare` again and never delete `$STATE`.

```bash
# 5. Fund. Run 2b again first: it must still print OK twice.
node packages/sdk/scripts/check-author-log.mjs --did "$DID" --version "$VERSION" "$LOG_URL" "$STATE"
#    Waits for the funding output to confirm once and finds its first sat (refusing one that already
#    carries an Original). Reads the live rate (stops above 10, signing nothing), checks the local copy,
#    then prints a summary ending "… sends the sat to <holder>" and ASKS. Compare that <holder> with the
#    wallet screen again, then type yes. It signs the anchoring entry. Nothing is sent.
"${OG[@]}" fund "${C[@]}"
```

```bash
# 6. Broadcast. LAST CHANCE: re-read fund's summary above (the file, title, sat, holder, fee) first.
#    Reads the live rate (stops above 10, signing and sending nothing). Otherwise it signs the commit and
#    reveal (if not yet signed) and SENDS them, with no further prompt unless its route check warns.
#    This is the point of no return. A re-run resends the same signed transactions; it never re-signs.
"${OG[@]}" broadcast "${C[@]}"
```

```bash
# 7. Verify (read-only). Waits for the reveal to be 6 deep (about 1 hour), resolves the author log,
#    writes the report.
"${OG[@]}" verify "${C[@]}" --out "$STATE/last-run.json"
```

`verify` prints `PASS` and exits 0 only if outcome is `verified`, bitcoin is `anchored`, state is
`current`, the transfer check passes, and the author log is served and reaches the versions the
entries name. `last-run.json` holds txids, the sat and the report, and no keys.

## Dry run

- **Step 3 (`prepare`) is the mainnet dry run.** It shows exactly what will be inscribed and what it
  costs, and nothing moves. To stop before step 4, delete `$STATE`. That also drops the adopted author,
  so redo steps 2 and 2b before preparing again. Never delete `$STATE` after step 4.
- **The same commands run on testnet4** with `--network testnet --ord <local ord with --index-sats>`.

## Verify

ordinals.com answers scripts (curl) with a Cloudflare 403. In a browser it works. The originals.build
`did:btco` page answers HTTP 200 for any sat, so its status code proves nothing; read the page itself.

```bash
REVEAL=<reveal txid from broadcast or last-run.json>; HOLDER=<the holder address>
# The inscription, through the proxy (Terminal A must be running): metaprotocol og, content type, the sat.
curl -s "http://127.0.0.1:8787/inscription/${REVEAL}i0"; echo
# The reveal pays the holder the expected value (1,000 postage + any surplus) …
curl -s "https://mempool.space/api/tx/$REVEAL" | node -e 'let s="";process.stdin.on("data",d=>s+=d).on("end",()=>{const t=JSON.parse(s);for(const o of t.vout)console.log(o.scriptpubkey_address,o.value);console.log("confirmed",t.status.confirmed,"block",t.status.block_height)})'
# … and is 6 deep: tip - block + 1 >= 6.
curl -s https://mempool.space/api/blocks/tip/height; echo
```

- In a browser: `https://ordinals.com/inscription/<reveal txid>i0` (metaprotocol `og`, the content type,
  the sat in `last-run.json`, at the holder address) and `https://ordinals.com/sat/<sat>`.
- `https://originals.build/originals/did:btco:<sat>` reads it from Bitcoin and verifies it in the
  browser: the page must say it verified, not just load.

## Recovery: funds at the funding address that will not be inscribed

`anchor sweep` sends everything at the funding address to an address you give. It uses the key in
`$STATE` and never prints it. Without `--send` it only shows the transaction. With `--send` it asks first
(type yes), sends, and marks `$STATE` finished: `fund` then refuses it. It refuses once a commit was
sent or is seen by the network. In that case the funds are already on their way to the holder: finish
with `broadcast`.

**Tested on regtest** (`og-anchor-regtest.ts --print`, locally on 3 Dec 2026 and in CI) for:
- **Funded, then aborted** (fund ran, nothing broadcast): swept in full, less the sweep fee.
- **Short payment:** `fund` waits for the full amount and times out; the short output is swept.
- **Wrong sat** (the funding output's first sat already carries an Original; `fund` refuses it, P9.34):
  swept, and that sat stays the first sat of the output it lands in.
- **Refused after a commit was sent.**

```bash
TO=<a bc1p… receive address of Brian's ordinals wallet>   # check it on the wallet's screen
"${OG[@]}" sweep "${C[@]}" --to "$TO"                      # preview: inputs, amount, fee, txid; sends nothing
"${OG[@]}" sweep "${C[@]}" --to "$TO" --send               # asks, then sends
```

- Sweep to an **ordinals** (taproot) wallet address. In the wrong-sat case the output carries an
  inscribed sat, and an ordinary wallet could spend it as fee.
- The sweep pays the live rate, capped by `--max-fee-rate 10` like every step. `--fee-rate N` sets
  another rate.
- Then start again with a new `$STATE` (e.g. `print-2`): steps 2 onward.
- A short payment can also be topped up instead: send one more output of the **full** amount, since `fund`
  takes the first single output large enough. The short one stays and is swept afterwards.

## Stop signs, and what to do

| Sign | When | Do |
|---|---|---|
| The author check (2b) prints `STOP` (not 200, a redirect, not the pinned DID or version, doesn't verify, not the log in `$STATE`, or `$STATE` missing) | before `prepare`, and again before `fund` | Don't prepare or fund. Find out what changed the served log, or fix `$STATE`'s path |
| `author --adopt` says the key file "cannot sign as that author" | step 2 | Wrong key file. Use the one brian-richter was created from (assertion key `z6MktEf9…`). Never create a new author for Print |
| `stat` does not print 600 | step 0 | `chmod 600 "$AUTHOR_KEYS"` and check who else could have read it |
| `STOP: the live fee rate is …` or `… is not a usable number` | `prepare`, `fund` or `broadcast` | Nothing was signed or sent. Wait, then run the same step again. Never remove `--max-fee-rate 10` |
| `prepare`'s total isn't what you expected, or more than 30 minutes passed | before step 4 | Don't fund. Re-run `prepare` (Timing rule) |
| The notice shows the wrong file, title or author | before step 4 | Don't fund. Delete `$STATE`; redo steps 2, 2b, 3 |
| The holder isn't `bc1p…`, or doesn't match the wallet screen | step 3, step 5's summary | Stop. Before step 4: delete `$STATE`, redo 2, 2b, 3. At step 5: answer no; nothing is signed; ask before going on |
| The wallet would spend an output holding inscriptions or rare sats | step 4 | Stop. Coin control: plain bitcoin only |
| Paid less than printed | `fund` waits | Recovery (sweep, or top up with one full output) |
| `fund` refuses the sat (already carries an Original) | `fund` | Recovery (sweep), then a new `$STATE` |
| `HTTP 403 from a Cloudflare challenge` | any step | Start the ord proxy (Terminal A) and pass `--ord` |
| `broadcast` says "submitted, not observed", or a tx drops out of the mempool | after step 6 | Run `broadcast` again: it resends the same signed transactions. Never delete `$STATE` |
| Fees spike after broadcast and it sits unconfirmed | after step 6 | Wait, and rebroadcast if dropped. There is no fee-bump (RBF/CPFP) step in the CLI; ask before attempting one by hand |
| `verify` not `PASS` | after 6 blocks | Keep `last-run.json` and `$STATE`, and report the diagnostics. The inscription is permanent |

**Rollback:** before step 6 nothing is inscribed. Money at the funding address comes back with
`anchor sweep` (Recovery). After step 6 the inscription is permanent and cannot be removed.

## Decisions for the owner (open)

- What to Print: the file, its media type and its title (all public and permanent). The cost table
  is then recomputed for that file's size.
- The full holder address (`bc1p…`). og-test-1 and og-test-2 used one shown here only as
  `bc1p0gv9…3p3w`; the runbook needs it in full, checked on the wallet screen.
- Where the key file that created brian-richter lives (`$AUTHOR_KEYS`), and which machine runs the CLI.
- Who provides the QuickNode endpoint file for the ord proxy.
- (Decided 3 December 2026: the live fee rate with a hard stop above 10 sat/vB; the author is Brian's own DID.)
