/**
 * Passages of the workspace's own package documentation, quoted as they stood when the prose
 * rules were calibrated, and the helper the prose rule specs place their expected positions with.
 *
 * @module rules/conventions/__test-utils__/prose-cases
 */

import { createError } from '@hyperfrontend/immutable-api-utils/built-in-copy/error'

/** Where an expected message starts and ends. */
export interface Span {
  /** The 1-based start line. */
  readonly line: number
  /** The 1-based start column. */
  readonly column: number
  /** The 1-based end line. */
  readonly endLine: number
  /** The 1-based end column, just past the last character. */
  readonly endColumn: number
}

/** A line and a column. */
interface Point {
  /** The 1-based line. */
  readonly line: number
  /** The 1-based column. */
  readonly column: number
}

/**
 * The 1-based line and column of an offset.
 *
 * @param text - The case's text
 * @param offset - A 0-based offset into it
 * @returns The line and column
 *
 * @example Place an offset on its line
 * ```ts
 * pointAt('a\nbc', 3) // => { line: 2, column: 2 }
 * ```
 */
function pointAt(text: string, offset: number): Point {
  const before = text.slice(0, offset)
  return { line: before.split(/\r?\n/).length, column: offset - before.lastIndexOf('\n') }
}

/**
 * Where a needle sits in a case's text, computed rather than counted.
 *
 * @param text - The case's text
 * @param needle - The characters the message covers
 * @param occurrence - Which occurrence of the needle, from 1
 * @returns The span of that occurrence
 *
 * @example Place a heading in a case
 * ```ts
 * spanOf('# A\n\n## A\n', '## A') // => { line: 3, column: 1, endLine: 3, endColumn: 5 }
 * ```
 */
export function spanOf(text: string, needle: string, occurrence = 1): Span {
  let start = -1
  for (let found = 0; found < occurrence; found += 1) {
    start = text.indexOf(needle, start + 1)
    if (start < 0) throw createError(`"${needle}" occurs fewer than ${occurrence} times`)
  }
  const from = pointAt(text, start)
  const to = pointAt(text, start + needle.length)
  return { line: from.line, column: from.column, endLine: to.line, endColumn: to.column }
}

/** `libs/versioning/src/git/operations/README.md`: two em dashes around an aside. */
export const GIT_OPERATIONS =
  'Typed wrappers around `git` shell commands — log, tag, commit, staging, status, and diff — returning structured data instead of raw text.\n'

/** `libs/logging/README.md`: a spaced hyphen joining two clauses. */
export const LOGGING_SUPPRESSION =
  'Logging operations can fail (network issues for remote transports, serialization errors for complex objects, disk space for file logs). A sink that throws would otherwise crash the caller in the middle of a log call. This library wraps every log function with error suppression - if logging fails, the error is swallowed and execution continues. Your application stays stable even when logging infrastructure fails.\n'

/** `libs/cryptography/README.md`: a spaced hyphen after a link, and filler-free prose otherwise. */
export const CRYPTOGRAPHY_RUNTIME =
  'Import from [`/browser`](https://www.hyperfrontend.dev/docs/libraries/cryptography/browser/) or [`/node`](https://www.hyperfrontend.dev/docs/libraries/cryptography/node/) based on your runtime - the function signatures remain identical.\n'

/** `tools/package/README.md`: em dashes after bold labels, which the label exemption does not cover. */
export const PACKAGE_LABELS =
  '- **npm as source of truth** — uses npm registry to determine current version, not git tags\n- **Idempotency** — skips if version is already published to npm\n'

/** `libs/versioning/ARCHITECTURE.md`: code-span labels with a spaced hyphen, and a hyphenated compound. */
export const VERSIONING_COMPONENTS =
  '**Key Components:**\n\n- `tokenize/` - Character-by-character markdown tokenizer\n- `parse/` - Token-to-AST parser\n'

/** `libs/utils/time/README.md`: a Key Features list, whose label separator is exempt. */
export const TIME_KEY_FEATURES = `## Key Features

- **[Controllable timers](https://www.hyperfrontend.dev/docs/libraries/utils/time/#api-createTimer)** - Pause, resume, and reset \`setTimeout\` operations with tracked remaining time
- **[Promise-based delays](https://www.hyperfrontend.dev/docs/libraries/utils/time/#api-sleep)** - Async/await compatible \`sleep()\` utility for sequential code flows, cut short by an abort signal when you pass one
- **[Time window normalization](https://www.hyperfrontend.dev/docs/libraries/utils/time/#api-normalizeToBaseTimeWindow)** - Bucket timestamps into fixed intervals (e.g., 5-minute windows for aggregation)
`

/** `libs/server/src/store/README.md`: arithmetic in a code block. */
export const STORE_QUERY = `\`\`\`ts
// the newest 200 of the last hour, oldest first
const failed = await lines.query({
  since: now - 3_600_000,
  contains: 'status=5',
  limit: 200,
})
\`\`\`
`

/** `libs/state-machine/CHANGELOG.md`: a version heading whose date follows a spaced hyphen, and a heading repeated under each version. */
export const STATE_MACHINE_CHANGELOG = `# Changelog

## [0.2.8](https://github.com/AndrewRedican/hyperfrontend/compare/47ed680...43aba60) - 2026-12-27

### Dependency Updates

## [0.2.7](https://github.com/AndrewRedican/hyperfrontend/compare/718263b...b38a6c7) - 2026-12-25

### Dependency Updates
`

/** `libs/cryptography/README.md`: a marketing adjective. */
export const CRYPTOGRAPHY_OVERVIEW =
  '@hyperfrontend/cryptography provides a comprehensive suite of cryptographic utilities designed for secure data handling in full-stack JavaScript applications.\n'

/** `libs/utils/data/README.md`: two marketing adjectives in consecutive paragraphs. */
export const DATA_OVERVIEW =
  '@hyperfrontend/data-utils provides industrial-strength utilities for inspecting, transforming, and comparing complex JavaScript data structures.\n\nThe library centers around a powerful `traverse()` function that recursively walks any data structure with configurable depth control, executing callbacks at each node.\n'

/** `libs/versioning/src/flow/README.md`: a self-referential opening. */
export const FLOW_OPENING =
  'This module provides a declarative flow execution engine for versioning workflows. Flows are sequences of steps that perform operations like fetching registry versions, analyzing commits, calculating bumps, generating changelogs, and creating git commits/tags.\n'

/** `libs/state-machine/ARCHITECTURE.md`: a document describing itself. */
export const STATE_MACHINE_OPENING =
  'This document provides a technical deep dive into the [`@hyperfrontend/state-machine`](https://www.hyperfrontend.dev/docs/libraries/state-machine/) library architecture.\n'

/** `libs/project-scope/src/heuristics/README.md`: an adjective the list below it makes concrete. */
export const HEURISTICS_CACHING =
  '## Caching\n\nAll detection functions use intelligent caching:\n\n- **TTL**: 60 seconds (appropriate for active development)\n'

/** `libs/server/src/store/README.md`: an opening that names the entry and states a property. */
export const STORE_OPENING = 'This entry runs on Node.js only. Every operation returns a promise.\n'

/** `libs/features/src/nx/executors/README.md`: a section heading that repeats the title. */
export const EXECUTORS_TITLE = `# executors

Build a hyperfrontend feature's shell package and run its dev server from Nx targets.

\`\`\`ts
import { runBuildExecutor, serveExecutor } from '@hyperfrontend/features/nx/executors'
\`\`\`

## Executors
`

/** `libs/network-protocol/ARCHITECTURE.md`: the same subsections under each component. */
export const PROTOCOL_SECTIONS = `## Topic

### Interface

### How It Works

### Example

## Channel

### Interface

### How It Works

### Example
`

/** `libs/forge/src/any-host/README.md`: a paragraph repeated for a second section with two clauses changed. */
export const ANY_HOST_REPEAT = `## Change requests

The answer is absent with a reason where the host does not say which it is, where it is Forge, which has no change requests, where no adapter is for its kind, and where the job names no repository or no server, which each host's page explains. After that, every reason is the adapter's own, such as a missing token. The options are checked first, every problem in one \`TypeError\`.

## Releases

The answer is absent with a reason where the host does not say which it is, where it is Forge, which has no release pages, where no adapter is for its kind, and where the job names no repository or no server. After that, every reason is the adapter's own, such as a missing token.
`

/** `libs/network-protocol/src/lib/queue/README.md`: the encoding and decoding paths, alike in shape and distinct in content. */
export const QUEUE_PATHS = `Each packet is checked with [\`isValidUnencryptedPacket\`](https://www.hyperfrontend.dev/docs/libraries/network-protocol/#api-isValidUnencryptedPacket), sealed, and the result checked with [\`isValidWirePacket\`](https://www.hyperfrontend.dev/docs/libraries/network-protocol/#api-isValidWirePacket) before [\`onSuccess\`](https://www.hyperfrontend.dev/docs/libraries/network-protocol/queue/#api-QueueCreatorArguments-prop-onSuccess).

Each frame is checked with [\`isValidWirePacket\`](https://www.hyperfrontend.dev/docs/libraries/network-protocol/#api-isValidWirePacket), opened, and the result checked with [\`isValidUnencryptedPacket\`](https://www.hyperfrontend.dev/docs/libraries/network-protocol/#api-isValidUnencryptedPacket) before [\`onSuccess\`](https://www.hyperfrontend.dev/docs/libraries/network-protocol/queue/#api-QueueCreatorArguments-prop-onSuccess).
`

/** `tools/lint/docs/rules/named-input-coverage.md`: two quoted messages that differ only in the path inside the code span. */
export const QUOTED_ERRORS = `A new directory, \`libs/builder/src/service\`, that neither list names:

**Error**: \`libs/builder/src/service is neither read by named input 'toolchain' nor declared outside it. List it in the input when a change to it changes what a build emits; otherwise name it in this rule's 'outside' option.\`

A new file beside the directories the input reads, \`libs/builder/src/bundle/rewrite.ts\`:

**Error**: \`libs/builder/src/bundle/rewrite.ts is neither read by named input 'toolchain' nor declared outside it. List it in the input when a change to it changes what a build emits; otherwise name it in this rule's 'outside' option.\`
`

/** `tools/lint/docs/rules/cross-platform.md`: list items parallel in shape. */
export const PARALLEL_ITEMS = `- Importing a file computed at runtime: \`import(pathToFileURL(absolutePath).href)\`.
- Preloading a file computed at runtime: \`['--import', pathToFileURL(absolutePath).href]\`.
`
