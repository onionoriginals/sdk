---
"@originals/sdk": patch
"@originals/landing": patch
---

Security fixes from the Subq Savant review:

- **Credential chains:** `CredentialManager.verifyCredentialChain` fails closed. Every credential after the first must link to the previous one by `id`, `hash`, or both, and every field it gives must match. A missing or empty link is an error.
- **Key rotation:** after `KeyManager.rotateKeys` and `recoverFromCompromise`, no relationship references a retired key. `capabilityInvocation` and `capabilityDelegation` move to the new key, and old-key `keyAgreement` entries are dropped. The retired methods stay in `verificationMethod`, annotated `revoked` or `compromised`.
- **Signing:** `keySigner` checks, shows and signs one frozen snapshot of the signing request. Changing the request while `confirm` is awaited, or through a getter, cannot change what is signed.
- **Ord lookups:** `OrdHttpProvider.getInscriptionsBySatoshi` accepts only a canonical sat number. Anything else is rejected with `INVALID_SATOSHI` before any request is made.
- **Core RPC:** `createBitcoinCoreChainValidator` refuses plaintext HTTP to a Core endpoint that isn't on this machine (`CHAIN_VALIDATOR_CONFIG`).
- **Landing:** a public read of a hosted file never buffers more than its byte limit. An oversize Content-Length is refused before reading, and a stream is cancelled once it passes the limit.
