---
"@originals/sdk": patch
---

`originals-og anchor`: signet and testnet have no default ord explorer any more (signet.ordinals.com
and testnet4.ordinals.com no longer resolve), so they ask for `--ord <url>` with a clear message.
A Cloudflare challenge from an ord explorer is reported as one, with what to do, instead of its HTML.
Adds a mainnet Print runbook (docs/release/print-mainnet-runbook.md) and a QuickNode-backed ord proxy
script for mainnet runs.
