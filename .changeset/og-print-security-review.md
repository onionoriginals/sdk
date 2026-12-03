---
"@originals/sdk": patch
---

originals-og (Print security review M1–M3): flags are `--flag value` only, and `--flag=value` and unknown flags are refused. On mainnet every `anchor` step requires `--max-fee-rate`, and `anchor run` is refused. `fund` and `broadcast` refuse a locked fee rate above the cap before signing; a resend is never blocked. `sweep` checks on the chain that every input is unspent and nothing was ever spent from the funding address (new `ChainBackend.addressSpentCount`), before showing and again before sending, and fails closed. On mainnet, `broadcast` asks for a typed yes before the first send, showing the commit and reveal txids, the holder, the total fee and the postage; resends do not ask.
