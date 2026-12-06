---
"@originals/sdk": patch
---

`originals-og` requires `--max-fee-rate` for mainnet anchoring and rejects `anchor run` on mainnet. Invalid flag syntax reports the flag name without the supplied value. Operations that need a live estimate stop if Esplora has no usable rate. `fund` and first-time `broadcast` refuse a locked rate above the cap. On mainnet, first-time `broadcast` displays the commit and reveal txids, holder, total fee and postage, then asks for a fresh confirmation code and rechecks the route and fee before sending. Resends keep their existing rate and skip the first-send confirmation. `sweep` checks its inputs and the funding address for spends visible in the active chain and current mempool. `sweep --send` and `broadcast` share a local funding-address lock.
