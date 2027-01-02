---
"@originals/sdk": patch
---

`originals-og anchor`: `--max-fee-rate <sat/vB>` stops before anything is signed or sent when the fee rate
is above the cap. `prepare` refuses to lock in a higher rate, and `fund` and `broadcast` read the live
rate again first. A rebroadcast of transactions already sent is never blocked. `author --adopt <url>`
signs as an author DID already published, after checking that the key file holds its assertion key.
