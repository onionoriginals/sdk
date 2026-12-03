---
"@originals/sdk": patch
---

originals-og: `anchor sweep --to <address> [--send]` returns what a funding address holds when it will not be inscribed (funded then aborted, a short payment, a taken sat); refused once a commit was sent. Esplora transaction status now reads `/tx/<txid>` (404 when unknown): mempool.space answers `/tx/<txid>/status` with `{"confirmed":false}` for any txid, which made `broadcast` skip sending. A fee rate that is missing or not a positive number now stops `prepare`, `fund` and `broadcast`. On mainnet, `prepare` refuses a holder that is not a taproot (`bc1p`) address.
