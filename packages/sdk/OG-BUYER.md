# Check an Original before relying on an expected Bitcoin output

`originals-og buyer` is read-only. It takes an explicit Original ID, its
expected `did:btco` sat, and the expected purchase input outpoint. It reads
only the supplied sat and any extra sats explicitly listed, at one tip.

```text
originals-og buyer --original <did:og> --sat <did:btco> \
  --expected-outpoint <txid:vout> --signer-logs <path[,path]> \
  [--read-sats <did:btco[,did:btco]>] [--json]
```

Use explicitly trusted Ord and Bitcoin endpoints. For regtest pass `--ord`
and `--rpc-url`/`--rpc-auth` or `--esplora`. Extra reads can include named
did:btco signer sats and other candidate sats the purchaser already knows
about. Supplied DID histories are checked against the signed entries.

- **Publication history** is the P7.22 result over the supplied evidence,
  not a settlement check.
- **Expected purchase output** matches only when the selected anchor report
  and fresh index observation agree on the exact sat, tip, and outpoint. The
  old reveal destination or an address alone is not substituted.
- **Signer warnings** describe known same-output placements supported by
  admitted same-tip reads. They do not change the publication-history checks.
- When classification cannot finish within local limits there is an explicit
  unavailable result, with no partial purchase report. An unobserved output
  does not match an expected one.

The command exits zero only when history passes and expected output matches.
The result does not sign, transfer, prove settlement, or establish which
additional evidence might exist outside the reads you provided.
