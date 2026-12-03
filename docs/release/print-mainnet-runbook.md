# Print on Bitcoin mainnet: runbook

"Print" puts an Original on Bitcoin: `originals-og anchor` (packages/sdk/src/og/cli.ts) signs a
did:og Original (og:1.0-draft.1), inscribes it on a sat with its file in full, and verifies it back
from Bitcoin. There is no separate "Print" feature in this repository or in originals.build; this is
that flow. The owner runs the mainnet step. The CLI never broadcasts without a typed `yes`, never
prints keys, and on mainnet ignores `--yes`.

It was proven end to end on testnet4 on 2–3 December 2026 (see "Testnet4 proof" below), with the
fixes in this pull request.

## What you need

| What | Where | Notes |
|---|---|---|
| The SDK, built | this repository | `bun install && bun run build` |
| Author key file | e.g. `~/originals-keys/author-keys.json`, mode 0600 | `originals-og keygen --out <file>` makes one. Never share or commit it. |
| Author DID, served | `https://originals.build/authors/<name>/did.jsonl` | `author` writes `did.jsonl` to the state dir; it must be served at that URL before `prepare` (originals.build serves `apps/landing/authors/<name>/did.jsonl`). `og-test-1` is already served. |
| Holder address | an ordinals-capable taproot wallet (`bc1p…`), e.g. Sparrow or Xverse | It receives the sat. Use a wallet that does not spend inscribed sats as fees. |
| Funding wallet | any mainnet wallet | Sends one output of at least the amount `prepare` prints. |
| An ord index that answers scripts | QuickNode proxy below, or your own `ord --index-sats server` | ordinals.com answers scripts with a Cloudflare challenge (403). |
| QuickNode endpoint | `~/originals-keys/quicknode-endpoint`, mode 0600 | Needs the Ordinals & Runes add-on. Contains its token: never paste it anywhere. |

## Cost estimate (2 December 2026)

Measured, not modelled: og-test-2 (mainnet, 226-byte text body) used a 111 vB commit and a 723 vB
reveal, 834 vB in all. A 251-byte body was estimated by `prepare` at 842 vB. Each extra byte of
body adds about 0.25 vB.

Sources, read 2026-12-03 06:53 UTC (2 December, Pacific): fee rates from
`https://mempool.space/api/v1/fees/recommended` (fastest 4, half-hour 3, hour 1 sat/vB); BTC/CAD
81,149 from `https://mempool.space/api/v1/prices`.

| Fee rate | Inscription fees (842 vB) | In CAD |
|---|---|---|
| 1 sat/vB | 842 sats | $0.68 |
| 4 sat/vB | 3,368 sats | $2.73 |
| 10 sat/vB | 8,420 sats | $6.83 |

Also: 1,000 sats of postage ($0.81) stay on the sat in the holder's wallet (not spent), and the
funding wallet pays its own fee to send the funding output (about 140 vB at the rate you pick).
`prepare` prints the exact amount for the rate it reads at that moment; re-check rates on the day.

## Commands, in order

From the repository root. `STATE` holds the signed transactions and the reveal key until the reveal
confirms: keep it (mode 0700), do not delete it, do not commit it.

```sh
bun install && bun run build

# 1. An ord index that answers scripts (leave running in its own terminal; listens on 127.0.0.1 only).
bun packages/sdk/scripts/ord-quicknode-proxy.ts

# 2. Common flags.
OG=(node packages/sdk/dist/og/cli.js anchor)
STATE=~/originals-anchor/print-1
C=(--state "$STATE" --key ~/originals-keys/author-keys.json --network mainnet --ord http://127.0.0.1:8787)

# 3. Author DID (skip if reusing a served author; see "Decisions"). Serve the did.jsonl it writes, then answer yes.
"${OG[@]}" author "${C[@]}" --name <author-name>

# 4. Prepare: signs the genesis entry, prints the body, the permanence notice, the cost and the
#    funding address. Nothing is sent. Read the notice: the body and log become public and permanent.
"${OG[@]}" prepare "${C[@]}" --file <work.md> --media-type text/markdown --title "<Title>" \
  --body full --holder <your bc1p… address>

# 5. Fund: send ONE output of at least the printed amount to the printed bc1p… address. Then:
"${OG[@]}" fund "${C[@]}"        # waits for 1 confirmation, finds the sat, signs; asks you to type yes

# 6. Broadcast: sends the commit and reveal (asks you to type yes; a re-run resends the same signed txs).
"${OG[@]}" broadcast "${C[@]}"

# 7. Verify from Bitcoin: waits for 6 confirmations (~1 hour), resolves the author log, writes last-run.json.
"${OG[@]}" verify "${C[@]}" --out "$STATE/last-run.json"
```

`verify` exits 0 and prints `PASS` only when the report is `outcome verified`, `bitcoin anchored`,
`state current`, the transfer check passes and the author log is served and reaches the versions the
entries name. `last-run.json` holds txids, the sat and the report; no keys.

## Dry run first

There is no mainnet dry-run flag; the dry run is the same commands on testnet4, with the same file:

1. Run `bitcoind -testnet4` and `ord --chain testnet4 --index-sats server --address 127.0.0.1 --http-port 8091`
   (testnet4 has no public ord: testnet4.ordinals.com no longer resolves). First sync takes hours.
2. Use `--network testnet --ord http://127.0.0.1:8091` and a fresh `STATE`.
3. Fund from a testnet4 faucet (bitcoinfaucet.uo1.net worked on 2 December 2026).
4. Steps 4–7 as above; `fund` and `broadcast` accept `--yes` off mainnet.

On mainnet, `prepare` is itself a dry run of the costs: it signs only the genesis entry and sends
nothing. Stop there if the amount or the notice is wrong.

## Verify on a block explorer

- Commit and reveal: `https://mempool.space/tx/<txid>` (both txids are in `last-run.json`,
  `transactions`). The reveal must show 6+ confirmations.
- The inscription: `https://ordinals.com/inscription/<reveal txid>i0` in a browser, metaprotocol `og`,
  on the sat `last-run.json` names.
- The Original: originals.build reads it at `/originals/did:btco:<sat>`.

## If something goes wrong

- A transaction is dropped from the mempool: run `broadcast` again. It resends the same signed
  transactions; it never re-signs.
- Fees spike after `prepare`: do not fund; run `prepare` again in a fresh `STATE` later.
- `fund` refuses a sat that already carries an Originals inscription: fund again from another output.
- `HTTP 403 from a Cloudflare challenge`: pass `--ord` (step 1).

## Decisions for the owner

- Author: publish a new author DID under your name, or reuse `og-test-1`.
- Fee rate: the CLI uses mempool.space's current rate unless `--fee-rate` is given.
- Holder wallet: which wallet receives the sat.

## Testnet4 proof (2–3 December 2026)

Recorded in the pull request that added this runbook: the funding, commit and reveal txids, their
blocks on mempool.space/testnet4, and the `verify` report.
