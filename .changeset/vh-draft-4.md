---
"@originals/vh": minor
---

Originals draft 4 (`og:1.0-draft.4`), as the new entry `@originals/vh/draft4`.

It checks a log, a file that carries its log, a bundle and a website, and it writes and signs entries, carries logs in files and plans inscriptions. Every entry has two signatures, Ed25519 and ML-DSA-44, which adds the dependency `@noble/post-quantum`. Draft 1 stays in `@originals/vh/og` and is unchanged, but for the two fixes below. The two formats are not converted into each other.

Two checks that draft 1 uses too are stricter:

- A text block is refused for more HTML and Markdown files in which a browser or a Markdown program would not see it as a comment, such as after an element that is never closed.
- Fetching refuses the IPv6 addresses for documentation in `3fff::/20`, and all others outside `2000::/3`.
