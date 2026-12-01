---
---

Update the dev-tools group (@types/bun 1.4.5, @types/node 26.6.11, eslint
10.16.0, @typescript-eslint/parser and @typescript-eslint/eslint-plugin
8.74.0, prettier 3.10.1, @types/react 19.3.3), and move the
`typescript-eslint` package the ESLint configs load to 8.74.0 as well (it was
still resolving 8.63.0). The `minimatch` override floor rises to ^11.0.5,
which eslint 10.16.0 requires. TypeScript stays on 6.0.3 in `packages/*`:
typescript-eslint 8.74.0 supports only `typescript <6.1.0`. No published
package changes.
