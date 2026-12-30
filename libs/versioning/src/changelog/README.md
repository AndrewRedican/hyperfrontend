# changelog

Reads a CHANGELOG.md into a tree of entries, sections and items, edits that tree immutably, and writes it back as markdown or JSON.

## How the pieces fit

[`parseChangelog`](https://www.hyperfrontend.dev/docs/libraries/versioning/changelog/#api-parseChangelog) turns markdown into a [`Changelog`](https://www.hyperfrontend.dev/docs/libraries/versioning/changelog/#api-Changelog): a header, one entry per version, each entry's changes grouped into typed sections, and metadata about what the parser detected (the file's format, a repository URL, warnings). The [operations](https://www.hyperfrontend.dev/docs/libraries/versioning/changelog/operations/) edit that tree and always return a new one; the [comparisons](https://www.hyperfrontend.dev/docs/libraries/versioning/changelog/compare/) report whether two trees are equal or where they differ; [`serializeChangelog`](https://www.hyperfrontend.dev/docs/libraries/versioning/changelog/#api-serializeChangelog) writes a tree back out. Nothing in this entry touches the file system: read and write the file yourself, or let the [flow](https://www.hyperfrontend.dev/docs/libraries/versioning/flow/) do it.

## Round trips

The serializer writes one layout: sections in a fixed order, each under the heading it was parsed with, and items with one list marker and their references. A hand-written file comes back in that layout rather than byte for byte, and rewriting the serializer's own output changes nothing. That fixpoint is what lets a release tool rewrite the whole file on every release without it drifting.

Input past the [length limit](https://www.hyperfrontend.dev/docs/libraries/versioning/architecture/#input-limits) throws before parsing starts.

## Example

Release the unreleased entry and write the file back:

```typescript
import { parseChangelog, releaseUnreleased, serializeChangelog } from '@hyperfrontend/versioning/changelog'
import { readFileSync, writeFileSync } from 'node:fs'

const changelog = parseChangelog(readFileSync('CHANGELOG.md', 'utf-8'))
const released = releaseUnreleased(changelog, '1.4.0', '2026-03-02')

writeFileSync('CHANGELOG.md', serializeChangelog(released))
```

[`releaseUnreleased`](https://www.hyperfrontend.dev/docs/libraries/versioning/changelog/operations/#api-releaseUnreleased) throws when the file has no unreleased entry. To build an entry from commits instead, see [commits](https://www.hyperfrontend.dev/docs/libraries/versioning/commits/); to generate and write entries as part of a release, see [flow](https://www.hyperfrontend.dev/docs/libraries/versioning/flow/).
