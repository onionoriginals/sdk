---
"@originals/sdk": patch
"@originals/vh": patch
"@originals/host": patch
"@originals/auth": patch
"@originals/code": patch
---

Lint with `@eslint/js` 10. Its recommended set adds `no-useless-assignment`
and `preserve-caught-error`: dead initial values before a `try` that assigns
on every path are removed, and errors rethrown from a `catch` now carry the
caught error as `cause`. Messages and error types are unchanged.
