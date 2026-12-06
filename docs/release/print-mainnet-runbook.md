# Print on Bitcoin mainnet: runbook

"Print" puts an Original on Bitcoin. `originals-og anchor` (packages/sdk/src/og/cli.ts) signs a
did:og Original (og:1.0-draft.1), inscribes it on its own sat with the file in full, and verifies it
back from Bitcoin. There is no separate "Print" feature in this repository or in originals.build;
this is that flow. The owner runs every mainnet step: nobody else funds, signs or broadcasts.
**`anchor run` is refused on mainnet** (the CLI stops before anything runs): it would chain every step.
This runbook runs them one at a time.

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

- **Where the rate is set.** `prepare` reads the live rate (mempool.space `hourFee`, or Esplora's
  six-block estimate if that is unavailable) and locks it in;
  the funding amount and every signature depend on it. Do not pass `--fee-rate`.
- **The hard stop**, `--max-fee-rate 10` on every step. **On mainnet the CLI requires it**: every
  `anchor` step without it, or with a value that isn't a positive number, stops before any network read.
  A typo cannot drop it: `--max-fee-rate=10` (with `=`) and any unknown flag (e.g. `--max-feerate`) are
  refused, never ignored.
  - `prepare` refuses to lock in a rate above 10. It writes no funding key and prints no address.
  - `fund` and `broadcast` first check the **locked** rate, the one `prepare` saved, against the cap.
    This catches a `$STATE` prepared without the cap or under a higher one. `STOP: the locked fee rate is
    N sat/vB, above the limit …`: nothing is signed; that state cannot be inscribed under this cap, so use
    Recovery.
  - `fund` reads the live rate again **before signing**. On the first send, `broadcast` checks before
    signing and refreshes the live rate and route after confirmation.
  - A stop prints `STOP: the live fee rate is N sat/vB, above the limit of 10 sat/vB; nothing was signed
    or sent`. After the broadcast prompt, signed transactions may already be saved and the stop says
    `nothing was sent`. Run the same step again later.
  - A missing or invalid rate (`STOP: no usable live fee estimate for the six-block target` or
    `STOP: the live fee rate is not a usable number`)
    stops the same way. The cap never fails open: on mainnet it is mandatory, it checks both the locked and
    the live rate, and a misspelt or `=`-style flag is an error.
- **Rose but still within 10:** `fund` and `broadcast` go ahead at the locked rate, and say so.
- **After the commit is out:** once `broadcast` has sent it, or the network already holds it, a re-run only
  resends the same signed transactions, with no rate check (live or locked), so a spike never strands a
  commit.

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
**Paste one numbered step at a time**, and wait for it to finish. Three steps ask for confirmation:
- `fund` (step 5): type `yes` to save the anchoring entry that it signed in memory.
- `broadcast` (step 6), on mainnet: before the first send. It shows the commit txid, every reveal txid,
  the holder, the total fee, the postage and a fresh confirmation code. Type that code to approve the
  send. A re-run that only resends a route already submitted skips this prompt.
- `sweep --send` (Recovery): type `yes` to send the sweep.

Each reads its answer from a real terminal (a TTY). On mainnet piped input and `--yes` cannot confirm
these prompts. Wait for each question before typing its answer.

**Versions and the commit.**
- **The commit:** run the exact commit Brian's run sheet pins, the head of #1103 when it was reviewed
  (or its merge commit, if it has merged by then), and nothing else. Step 0 checks it out detached and
  confirms it.
- **bun 1.2.22:** the repository's `packageManager`, and what the local runs and the unit-test CI used.
  The regtest CI job uses bun 1.3.5.
- **node ≥ 20.10:** `engines`; CI tests 20.10.0. The CLI runs under `node`.
- **macOS:** the backup steps use `hdiutil`, and `stat -f` is macOS syntax.
- **No local bitcoind or ord is needed on mainnet.** The chain comes from mempool.space, and ord comes
  from QuickNode through the proxy. (Testnet4 needed a local ord, with `-txindex` on its bitcoind.)

**Keep the machine awake.** `verify` waits about an hour, and `fund` waits for a confirmation. Both
terminals prefix their long-running commands with `caffeinate -i`, which keeps macOS from sleeping while
that command runs. Keep the lid open and the machine on power.

**The QuickNode endpoint file**, `~/originals-keys/quicknode-endpoint`:
- one line: the endpoint's full `https://…` URL, token included;
- the endpoint is Bitcoin **mainnet**, with the **Ordinals & Runes** add-on enabled (the proxy calls its
  `ord_*` methods);
- mode **600**.

The proxy refuses to start if the file is readable by others or isn't a single `https://` URL. It never
prints the URL. Whoever provides it: write it with
`(umask 077; cat > ~/originals-keys/quicknode-endpoint)`, paste, then Ctrl-D. Never put it in a chat
or a repository.

**Terminal A: the ord proxy** (ordinals.com answers scripts with a Cloudflare 403). It listens on
127.0.0.1:8787 only. Leave it running.

```bash
cd <the sdk repository>
git fetch origin && git checkout --detach <pinned commit>  # the same commit as Terminal B
caffeinate -i bun packages/sdk/scripts/ord-quicknode-proxy.ts
```

**Terminal B: everything else.**

```bash
# 0. Setup (read-only). The pinned commit, the tool versions, exact dependencies, then build.
cd <the sdk repository>
PIN=<pinned commit, the full 40-character sha from the run sheet>
git fetch origin && git checkout --detach "$PIN"
test "$(git rev-parse HEAD)" = "$PIN" && test -z "$(git status --porcelain)" && echo "OK: at $PIN, clean" || echo "STOP: not at the pinned commit, or local changes"
bun --version                                                  # 1.2.22
node --version                                                 # v20.10 or later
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
To restore it, see "Restore `$STATE` from a backup" under Recovery.

**4. Fund (money moves, from Brian's wallet).** Send **one output of exactly the amount `prepare`
printed** to the printed `bc1p…` funding address. Not more (the surplus goes to the holder) and not less
(see Recovery). Use coin control: spend only plain bitcoin, never an output holding inscriptions or
rare sats. After this step, never run `prepare` again and never delete `$STATE`.

```bash
# 5. Fund. Run 2b again first: it must still print OK twice.
node packages/sdk/scripts/check-author-log.mjs --did "$DID" --version "$VERSION" "$LOG_URL" "$STATE"
#    Waits for the funding output to confirm once and finds its first sat (refusing one that already
#    carries an Original). Reads the live rate (stops above 10), signs the anchoring entry in memory,
#    checks the local copy and prints a summary ending "… sends the sat to <holder>". Compare that holder
#    with the wallet screen again, then type yes to save the signed entry. Nothing is sent.
caffeinate -i "${OG[@]}" fund "${C[@]}"
```

```bash
# 5b. A second encrypted backup, after fund and before broadcast. $STATE now also holds the funding
#     outpoint, the sat and the signed anchoring entry. Same password rules as 3b.
hdiutil create -encryption AES-256 -fs APFS -srcfolder "$STATE" -volname print-1-state \
  "$HOME/print-1-state-funded-$(date +%Y%m%d%H%M).dmg"
```

```bash
# 6. Broadcast. LAST CHANCE: re-read fund's summary above (the file, title, sat, holder, fee) first.
#    Checks the locked and the live rate (stops above 10, signing and sending nothing), signs the commit
#    and reveal (if not yet signed), runs its route check, then ASKS before the first send. It shows
#    the commit txid, each reveal txid, the holder, the total fee and the postage. Compare the holder with
#    the wallet screen, then type the fresh code shown. A wrong code stops before broadcast.
#    After the code, it checks the route and live rate again before sending. A re-run of a submitted
#    route resends the same signed transactions without asking or re-signing.
"${OG[@]}" broadcast "${C[@]}"
```

```bash
# 7. Verify (read-only). Waits for the reveal to be 6 deep (about 1 hour), resolves the author log,
#    writes the report.
caffeinate -i "${OG[@]}" verify "${C[@]}" --out "$STATE/last-run.json"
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

Use this when Print aborts after money was sent to the funding address and before step 6
(`broadcast`): funded then aborted, a short payment, or `fund` refused the sat because it already carries
an Original. `anchor sweep` sends everything at the funding address to an address you give. It uses the
key in `$STATE` and never prints it.

If a commit was submitted, finish with `broadcast`. `sweep` refuses a recorded submission or any spend
visible to the backend. It checks `$STATE` and asks the backend to confirm both conditions:

- Every output it would spend must be unspent.
- The active chain and the backend's current mempool must each show zero outputs spent from the funding address.

It checks both before showing the transaction, and again right before sending. If a check fails or
cannot be made, it stops: `do not sweep: … Finish with broadcast, or ask`. Keep the manual guard (step 2
below) as a second check.

A restored backup can predate submission. A commit that dropped out of the backend's mempool can be
absent from both checks while other nodes still have it. If broadcast ran or its outcome is uncertain,
stop recovery and resolve that submission first. `broadcast` and `sweep --send` hold the same local
funding-address lock under the same home directory, including when run from separate state copies.
Stop writers on other machines and accounts before recovery. An interrupted process can leave a lock
directory behind. Use the path in the error and remove that empty directory only after confirming all
writers have stopped and resolving any uncertain submission.

Without `--send` it only shows the transaction. With `--send` it asks first (type yes), sends, and marks
`$STATE` finished. **`--send` must stay last on the line.** The CLI reads a bare word after a flag as
that flag's value, so `--send <anything>` is not `--send`, and the command only previews.

**Tested on regtest** (`og-anchor-regtest.ts --print`, locally on 3 Dec 2026 and in CI) for:
- **Funded, then aborted** (fund ran, nothing broadcast): swept in full, less the sweep fee.
- **Short payment:** `fund` waits for the full amount and times out; the short output is swept.
- **Wrong sat** (the funding output's first sat already carries an Original; `fund` refuses it, P9.34):
  swept, and that sat stays the first sat of the output it lands in.
- **Refused after a commit was sent.**

### The steps

1. **Stop all other writers for this funding address.** Stop the step that is waiting (Ctrl-C in
   Terminal B, e.g. a `fund` waiting on a short payment). Keep `$STATE`. If it is lost or damaged,
   first restore it (below).
2. **Guard, before any sweep:** on mempool.space, the funding address must have **no outgoing
   transaction**. If something already spent from it (a commit that was broadcast, or an earlier sweep),
   do not sweep: finish with `broadcast`, or ask. Also open
   `https://mempool.space/address/<funding address>` in a browser: every transaction listed must be
   incoming. The check was tested on 3 Dec 2026 against testnet4: it printed STOP for the spent testnet4
   funding address and OK for an unspent one.

   ```bash
   FUNDING=$(node -e 'console.log(JSON.parse(require("fs").readFileSync(process.argv[1],"utf8")).reveal.fundingAddress)' "$STATE/anchor-state.json")
   curl -s "https://mempool.space/api/address/$FUNDING" | node -e 'let s="";process.stdin.on("data",d=>s+=d).on("end",()=>{const a=JSON.parse(s);const out=a.chain_stats.spent_txo_count+a.mempool_stats.spent_txo_count;console.log(out===0?"OK: no outgoing transaction":"STOP: "+out+" output(s) already spent from "+a.address+": do not sweep")})'
   ```

3. **Preview, check, then send.** Show `$TO` on the wallet's own screen and compare every character.
   The preview prints the inputs, the amount, the fee and the txid, and sends nothing. Check them, then
   send. Type yes when asked.

   ```bash
   TO=<a bc1p… receive address of Brian's ordinals wallet>   # check it on the wallet's screen
   "${OG[@]}" sweep "${C[@]}" --to "$TO"                      # preview: inputs, amount, fee, txid; sends nothing
   "${OG[@]}" sweep "${C[@]}" --to "$TO" --send               # --send last; asks, then sends
   ```

4. **After the sweep:**
   - The CLI prints `Sent <txid>.` Watch `https://mempool.space/tx/<txid>` until it confirms. Rerun the
     guard: it must now print STOP (the funding output is spent), which is expected.
   - `$STATE` is finished: `prepare`, `fund`, `broadcast` and a second `sweep` all refuse it. Keep it,
     and its backups, as the record of the sweep. Don't reuse it, and don't delete it.
   - **Then start again with a new `$STATE`** (e.g. `print-2`): set `STATE` and `C` again for the new
     path, then steps 2 onward (2, 2b, 3, 3b, …), with a new funding address and a new amount. Never send
     to the old funding address again.

**Notes:**
- Sweep to an **ordinals** (taproot) wallet address. In the wrong-sat case the output carries an
  inscribed sat, and an ordinary wallet could spend it as fee. On mainnet the CLI refuses any
  destination that is not `bc1p…`.
- By default, the sweep pays the live rate. **`--max-fee-rate 10` (in `$C`) still caps it**. Above 10
  sat/vB it stops, sending nothing. `--fee-rate N` sets another rate under the same cap. Mainnet always
  requires `--max-fee-rate`. Ask Brian before setting a higher cap.
- **Prefer the sweep for a short payment.** Topping it up also works: send one more output of the
  **full** amount, since `fund` takes the first single output large enough. But once that Print is
  broadcast, `sweep` refuses the state (a commit was sent), so this CLI can no longer move the short
  output. It stays at the funding address, spendable only with the key in `$STATE`. Top up only if
  Brian accepts leaving that amount there; otherwise sweep, then start again with a new `$STATE`.

### Restore `$STATE` from a backup

Use this when `$STATE` is lost or damaged after funding. Restore into a **new, empty** path and never
over an existing `$STATE`. Use the newest backup: 5b if it exists, else 3b. Tested on 3 Dec 2026 on a
dummy directory: the restored directory was byte-identical to the original, and `anchor-state.json`
kept mode 600.

```bash
BACKUP="<path to print-1-state-….dmg>"
STATE="$HOME/originals-anchor/print-1-restored"               # must not exist yet
test ! -e "$STATE" || echo "STOP: $STATE exists; pick a new path"
mkdir -p "$(dirname "$STATE")"
MNT=$(mktemp -d /tmp/print-restore.XXXXXX)
hdiutil attach -readonly -nobrowse -mountpoint "$MNT" "$BACKUP"   # prompts for the backup's password
ditto "$MNT" "$STATE" && chmod 700 "$STATE"
hdiutil detach "$MNT" && rmdir "$MNT"
stat -f %Lp "$STATE/anchor-state.json"                        # must print 600
C=(--state "$STATE" --key "$AUTHOR_KEYS" --network mainnet --ord http://127.0.0.1:8787 --max-fee-rate 10)
```

Then, by what the restored state holds:
- **Broadcast never ran**:
  - from 3b (taken before fund), run step 5 `fund`. It finds the funding output and signs the
    anchoring entry;
  - from 5b (after fund), run step 6 `broadcast`.
- **Broadcast already ran from the lost `$STATE`** (the guard says STOP): **stop and ask; don't run
  `fund`, `broadcast` or `sweep`.** The restored state's signed transactions were never compared
  against the ones on the network. From 3b, `fund` would sign a new anchoring entry, and so a different
  commit. Neither case has been tested.
- **Recovery cases:** run the guard, then `sweep`.

## Stop signs, and what to do

| Sign | When | Do |
|---|---|---|
| The author check (2b) prints `STOP` (not 200, a redirect, not the pinned DID or version, doesn't verify, not the log in `$STATE`, or `$STATE` missing) | before `prepare`, and again before `fund` | Don't prepare or fund. Find out what changed the served log, or fix `$STATE`'s path |
| `author --adopt` says the key file "cannot sign as that author" | step 2 | Wrong key file. Use the one brian-richter was created from (assertion key `z6MktEf9…`). Never create a new author for Print |
| `stat` does not print 600 | step 0 | `chmod 600 "$AUTHOR_KEYS"` and check who else could have read it |
| `STOP: the live fee rate is …`, `… is not a usable number`, or `no usable live fee estimate …` | `prepare`, `fund`, `broadcast` or `sweep` | Nothing was sent. Wait, then run the same step again with `--max-fee-rate 10` |
| `prepare`'s total isn't what you expected, or more than 30 minutes passed | before step 4 | Don't fund. Re-run `prepare` (Timing rule) |
| The notice shows the wrong file, title or author | before step 4 | Don't fund. Delete `$STATE`; redo steps 2, 2b, 3 |
| The holder isn't `bc1p…`, or doesn't match the wallet screen | step 3, step 5's summary | Stop. Before step 4: delete `$STATE`, redo 2, 2b, 3. At step 5: answer no to discard the in-memory entry and ask before going on |
| The wallet would spend an output holding inscriptions or rare sats | step 4 | Stop. Coin control: plain bitcoin only |
| Paid less than printed | `fund` waits | Recovery: sweep, then a new `$STATE` (a top-up leaves the short output stranded; see the Recovery notes) |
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
