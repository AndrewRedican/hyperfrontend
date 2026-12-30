# parse

Tokenizer and parser for converting Keep-a-Changelog markdown into structured [`Changelog`](https://www.hyperfrontend.dev/docs/libraries/versioning/changelog/models/#api-Changelog) objects.

[`tokenize`](https://www.hyperfrontend.dev/docs/libraries/versioning/changelog/parse/#api-tokenize) walks markdown character by character into a typed token stream, and [`parseChangelog`](https://www.hyperfrontend.dev/docs/libraries/versioning/changelog/parse/#api-parseChangelog) assembles entries, sections and items from it in file order. Helpers such as [`parseVersionFromHeading`](https://www.hyperfrontend.dev/docs/libraries/versioning/changelog/parse/#api-parseVersionFromHeading) and [`parseCommitRefs`](https://www.hyperfrontend.dev/docs/libraries/versioning/changelog/parse/#api-parseCommitRefs) read a single heading or item, for callers that work a line at a time.
