---
"@originals/auth": patch
"@originals/code": patch
---

Update `@turnkey/sdk-server` to 8.11.0. Since 8.9 the SDK sends a
`CREATE_SUB_ORGANIZATION_V8` activity but maps its result from
`createSubOrganizationResultV9`, so a V8 result reached auth with no
sub-organization ID and new-user sign-in failed. `getOrCreateTurnkeySubOrg` now
also reads the ID from whichever `createSubOrganizationResultV<n>` member the
completed activity carries, and still fails closed when none has one.
