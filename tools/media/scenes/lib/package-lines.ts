import { keys } from '@hyperfrontend/immutable-api-utils/built-in-copy/object'
import { SCOPE } from './libraries'

/**
 * One line per package, saying what it is for in the fewest words that are
 * still the package's own. The readme banner and the link card both set it.
 *
 * The manifest description is the fallback, and it is a fallback because a
 * description written for a registry search result runs long for a strip that
 * has one line's worth of room beside a name set at thirty pixels.
 */
export const TAGLINES: Record<string, string> = {
  [`${SCOPE}builder`]: 'Bundles a TypeScript library into ESM, CJS, IIFE and UMD, and writes the manifest that ships with it.',
  [`${SCOPE}cryptography`]: 'Password and key encryption with one call, the same in the browser and in Node.js.',
  [`${SCOPE}features`]: 'Embed another team’s app in yours over a typed, supervised channel: the micro-frontend SDK, CLI and dev server.',
  [`${SCOPE}forge`]: 'Host your own Git repositories, control who has access, and mirror them to GitHub or any other host.',
  [`${SCOPE}linter`]: 'Lints TypeScript, JavaScript, JSON and Markdown with parsers of its own, and installs no dependencies.',
  [`${SCOPE}logging`]: 'Levelled logging over any sink, with channels and timers; how much survives is decided at run time.',
  [`${SCOPE}network-protocol`]: 'A session-keyed, replay-proof envelope for cross-window and cross-process messages, on any transport.',
  [`${SCOPE}nexus`]: 'Contract-validated messaging between windows, frames and workers, over a real handshake.',
  [`${SCOPE}project-scope`]: 'Reads a repository it has never seen, scores what it finds, and stages writes until you commit them.',
  [`${SCOPE}questions`]: 'Terminal prompts that return a value, never an exception: text, select, confirm, multiselect.',
  [`${SCOPE}server`]: 'Build Node.js HTTP services that start, stop and fail cleanly, with sign-in, storage and scheduled jobs built in.',
  [`${SCOPE}state-machine`]: 'The lifecycle of an async operation as a store, with the states a lone isLoading cannot tell apart.',
  [`${SCOPE}testing`]: 'A lightweight Jest-like testing library built on native Node capabilities.',
  [`${SCOPE}versioning`]: 'From conventional commits to the bump, the version and the changelog entry, with nobody choosing.',
  [`${SCOPE}workspace`]: 'Runs, selects and versions the projects of a monorepo from a graph of what reaches what.',
  [`${SCOPE}data-utils`]: 'Walk, compare and repair data structures, circular references included.',
  [`${SCOPE}function-utils`]: 'Wrappers that change what a call does without changing what it looks like.',
  [`${SCOPE}immutable-api-utils`]: 'Built-ins captured before untrusted code runs, and properties no later code can reassign.',
  [`${SCOPE}json-utils`]: 'JSON Schema validation that reports every violation at once, with the pointer that found it.',
  [`${SCOPE}list-utils`]: 'FIFO and LIFO lists of objects held by reference, with the filtering and iteration to match.',
  [`${SCOPE}random-generator-utils`]: 'Seeded, reproducible random draws from real distributions, plus UUIDs.',
  [`${SCOPE}string-utils`]: 'Base64 and friends that encode UTF-8 first, identical in the browser and in Node.js.',
  [`${SCOPE}time-utils`]: 'Timers that pause and resume, one clock for many subscribers, and a sleep a signal can cut short.',
  [`${SCOPE}ui-utils`]: 'DOM utilities that hand back their own teardown: styles, gestures, element lifecycle, colour.',
}

/** How a supported runtime is named on a pill. */
const RUNTIME_LABELS: Record<string, string> = {
  node: 'Node.js',
  browser: 'Browser',
  webWorker: 'Web Worker',
}

/**
 * The runtimes a package supports, as pill labels.
 *
 * @param environments - Support level by runtime, as the project declares it.
 * @returns One label per runtime the project declares full or partial support for.
 */
export function runtimeFacets(environments: Record<string, string>): readonly string[] {
  return keys(RUNTIME_LABELS)
    .filter((key) => environments[key] === 'full' || environments[key] === 'partial')
    .map((key) => RUNTIME_LABELS[key] ?? key)
}
