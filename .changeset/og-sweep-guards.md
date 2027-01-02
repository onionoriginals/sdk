---
"@originals/sdk": patch
---

originals-og: on mainnet `anchor sweep` sends only to a taproot (`bc1p`) address; `prepare` and `broadcast` refuse a swept state; `--fee-rate` without a positive number is an error (it was read as 1).
