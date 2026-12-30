/**
 * The regression corpus of the source-README rules: which READMEs of the disposable workspace
 * each rule reads, and passages from package documentation, as published and before it was
 * revised, that are inventories, length or dependency claims, beside passages that only resemble
 * them. Documentation links are shortened to their anchors; the rest is as written.
 *
 * @module rules/workspace/__test-utils__/source-readme-cases
 */

/** A README of the disposable workspace and what it is. */
export interface ScopeCase {
  /** What the case shows. */
  readonly name: string
  /** The workspace-relative path. */
  readonly path: string
}

/** READMEs under a publishable library's sources: each documents an entry, or a source folder. */
export const SUBMODULE_READMES: readonly ScopeCase[] = [
  { name: 'a README beside the source of an entry', path: 'libs/pub/src/lib/queue/README.md' },
  { name: 'a README where the entry key names the folder', path: 'libs/pub/src/queue/README.md' },
  { name: 'a README of an entry whose target is a condition', path: 'libs/pub/src/host/README.md' },
  { name: 'a README of an entry under nested conditions', path: 'libs/pub/src/node/channel/README.md' },
  { name: 'the README of the root entry', path: 'libs/pub/src/README.md' },
  { name: 'the README of an exports map that is one target', path: 'libs/flat/src/README.md' },
  { name: 'the README of an exports map of conditions alone', path: 'libs/conditions/src/README.md' },
  { name: "an isomorphic package's shared README of its platform twins", path: 'libs/pub/src/channel/README.md' },
]

/** READMEs under a publishable library's sources that no entry is built from. */
export const INTERNAL_READMES: readonly ScopeCase[] = [
  { name: 'a source folder that holds no entry', path: 'libs/pub/src/lib/README.md' },
  { name: 'the folder of an entry whose target is missing', path: 'libs/pub/src/missing/README.md' },
  { name: 'a library with no exports map', path: 'libs/bare/src/README.md' },
]

/** Files the source-README rules never read. */
export const OUT_OF_SCOPE: readonly ScopeCase[] = [
  { name: "a package's own README", path: 'libs/pub/README.md' },
  { name: 'a README outside the sources', path: 'libs/pub/docs/guide/README.md' },
  { name: 'another Markdown file under the sources', path: 'libs/pub/src/lib/queue/NOTES.md' },
  { name: 'a README under the sources of a library that does not publish', path: 'libs/utils/src/README.md' },
]

/** `libs/forge/src/address/README.md`: 81 words of prose, the link's text counted and its target not. */
export const ADDRESS = [
  '# address',
  '',
  'Names a repository on any host and the addresses of its pages, without knowing which host it is.',
  '',
  "It holds the model the rest of the package writes addresses with: a point in history, a repository's address, the addresses of its pages, and the contract a host's address scheme meets. It names no host: the schemes of the hosts the package knows are in [`/hosts`](#hosts).",
  '',
  'It is pure. Nothing here opens a connection, reads a clock or imports a Node.js built-in.',
  '',
].join('\n')

/** `libs/server/src/shield/README.md`: 44 words of prose, then fenced code that counts for nothing. */
export const SHIELD = [
  '# shield',
  '',
  'Keep hostile clients out of a service: refuse excluded addresses, catch requests only a scanner sends, and report clients that keep going past a rate limit.',
  '',
  'Every exclusion carries stable reason codes with what was seen, and one policy decides how long it holds.',
  '',
  '```ts',
  "import { defineReasons, excludedClients, localShield, tripwire } from '@hyperfrontend/server/shield'",
  '',
  "const shield = localShield({ service: 'hello', catalog: defineReasons() })",
  '```',
  '',
].join('\n')

/**
 * Prose in every container that counts, and text in every one that does not: 15 words in all,
 * inline code as one word each, an image, HTML, a heading, a table and a definition counting for
 * nothing.
 */
export const MARKUP = [
  '# queue',
  '',
  '## A heading of many words that never counts',
  '',
  'One `createQueue(label, options)` two ![an image description](x.png) three.',
  '',
  '- four *five*',
  '- **six** [seven](https://example.com/eight/nine)',
  '',
  '> ten eleven',
  '',
  '| Table | Words |',
  '| ----- | ----- |',
  '| never | count |',
  '',
  '<!-- an HTML comment of words -->',
  '',
  '<p align="center">a block of HTML words</p>',
  '',
  '[definition]: https://example.com',
  '',
  'Twelve, thirteen — fourteen 15 `x`.',
  '',
].join('\n')

/** Headings that title an inventory, from package documentation before it was revised. */
export const INVENTORY_HEADINGS = [
  'API',
  'Key Interfaces',
  'Factory Functions',
  'Validation Helpers',
  'What is here',
  'Entry Points',
  'Constants:',
]

/** Headings that name what a section explains, from published documentation. */
export const EXPLAINING_HEADINGS = [
  'Types of tokens',
  'Usage',
  'The contracts',
  'Failures',
  'What throws and what is reported',
  'Queue Types',
]

/** `libs/network-protocol/src/lib/queue/README.md` before it was revised: a heading per export and its copied declaration. */
export const QUEUE_INTERFACES = [
  '# Queue',
  '',
  '## Key Interfaces',
  '',
  '### `Queue<T>`',
  '',
  '```typescript',
  'interface Queue<T extends object> {',
  '  readonly addMessage: (message: T) => void // Enqueue; starts processing when autoStart is on',
  '  readonly isRunning: () => boolean // Whether the queue is processing',
  '}',
  '```',
  '',
  '### `QueueOperation`, `QueueCreatorArguments`, `QueueCreatorValidity`',
  '',
  '```typescript',
  'type QueueOperation = PacketSealer | PacketOpener',
  '',
  'interface QueueCreatorArguments<T = any> {',
  '  label: string',
  '}',
  '',
  'export interface QueueCreatorValidity {',
  '  label: boolean',
  '}',
  '```',
  '',
  '## Factory Functions',
  '',
  '### createQueue<T>',
  '',
  '```typescript',
  'function createQueue<T extends Record<string, any>>(processMessage: MessageHandler<T>, autoStart = true): Queue<T>',
  '```',
  '',
  '```ts',
  "import { createQueue } from '@hyperfrontend/network-protocol/queue'",
  '',
  'const queue = createQueue<{ id: string }>(async (message) => {',
  '  await handle(message)',
  '})',
  '```',
  '',
].join('\n')

/** `libs/features/src/host/README.md` before it was revised: an export table under an inventory heading. */
export const HOST_API = [
  '## API',
  '',
  '| Export                                     | Purpose                                                                    |',
  '| ------------------------------------------ | -------------------------------------------------------------------------- |',
  '| [`createShell`](#api-createShell)          | Build a shell handle from an explicit [`modes`](#api-modes) map.           |',
  '| [`builtInDisplayModes`](#api-builtInModes) | The all-modes map, for hosts that want every mode available.               |',
  '| [`mountEmbedded`](#api-mountEmbedded) …    | The four mount functions, one per display mode.                            |',
  '| [`DisplayMode`](#api-DisplayMode)          | The four built-in modes.                                                   |',
  '| [`ShellHandle`](#api-ShellHandle)          | Type of the handle returned by [`createShell`](#api-createShell).          |',
  '| [`CreateShellOptions`](#api-Options)       | Options accepted by [`createShell`](#api-createShell).                     |',
  '| [`ExperiencePlugin`](#api-Plugin)          | Opt-in extension point for layering transitions onto display modes.        |',
  '',
].join('\n')

/** `libs/network-protocol/src/lib/queue/README.md` before it was revised: a list of the factories, each opening with its export. */
export const FACTORY_LIST = [
  '- **`createQueue`**: processes one message at a time, in arrival order.',
  '- [`createSealQueue`](#api-createSealQueue): plaintext packets in, sealed frames out.',
  '- [**`createOpenQueue`**](#api-createOpenQueue): sealed frames in, opened packets out.',
  '-',
  '',
].join('\n')

/** `libs/server/src/store/README.md`: interfaces beside their implementations, which relates exports rather than listing them. */
export const RELATION_TABLE = [
  '| Interface                | Holds                         | In memory              |',
  '| ------------------------ | ----------------------------- | ---------------------- |',
  '| [`Queue`](#api-Queue)    | Jobs delivered at least once  | [`createQueue`](#a)    |',
  '| [`MessageHandler`](#b)   | A handler of one message      | SQLite                 |',
  '| [`QueueOperation`](#c)   | A seal or an open             | SQLite                 |',
  '',
].join('\n')

/** `libs/server/src/environment/README.md`: a table of two exports, fewer than make an inventory. */
export const TWO_ROWS = [
  '| Declared with              | When the variable is unset                    |',
  '| -------------------------- | --------------------------------------------- |',
  '| [`createQueue`](#required) | A problem, reported as missing                |',
  '| [`createOpenQueue`](#opt)  | The fallback, as given and without being read |',
  '',
].join('\n')

/** `libs/state-machine/src/selectors/README.md`: list items that name exports while explaining how states overlap. */
export const EXPLAINING_LIST = [
  '- A paused process is also in progress, and so is a retry or a restart.',
  '- [`cancel`](#api-cancelled) holds only when there was no earlier outcome.',
  '- [`success`](#api-done) is on whenever a success or failure is recorded and nothing runs.',
  '- [`fail`](#api-failed) stays on after a cancelled retry.',
  '- A restart clears every flag but the halted one.',
  '- A retry keeps the outcome it retries.',
  '- Nothing here reads a clock.',
  '',
].join('\n')

/** `libs/network-protocol/src/browser/README.md` before it was revised: a table of the package's own entry points. */
export const ENTRY_TABLE = [
  '## Entries',
  '',
  '| Path               | Description                                                          |',
  '| ------------------ | -------------------------------------------------------------------- |',
  '| `node/channel`     | Channel factory and store pre-wired with the sender and receiver     |',
  '| `/queue`           | Outbound pipeline: packets in, sealed frames out                     |',
  '| `@scope/pub/host`  | The shell a host page opens                                          |',
  '| `./parse/`         | The changelog parser                                                 |',
  '| `queue`            | A bare word, which names no entry                                    |',
  '| `/nothing`         | A path the package does not export                                   |',
  '',
].join('\n')

/** `libs/versioning/src/changelog/parse/README.md` before it was revised: a parenthesised roll-call of five exports. */
export const PARSE_ROLL_CALL =
  '[`tokenize`](#api-tokenize) walks markdown character-by-character to emit a typed `Token[]` stream: headings, list items, links, and section markers. Per-line helpers ([`parseVersionFromHeading`](#a), [`parseCommitRefs`](#b), [`parseIssueRefs`](#c), [`parseBreakingFromItem`](#d), [`parseScopeFromItem`](#e)) extract the structured fragments embedded in entry headers and bullet items.'

/** `libs/state-machine/src/actions/README.md` before it was revised: two roll-calls in one paragraph. */
export const ACTIONS_ROLL_CALL =
  '[`start`](#a), [`cancel`](#b), [`pause`](#c), [`success`](#d), and [`fail`](#e) are the canonical action creators consumed by the reducer. [`START`](#f), [`CANCEL`](#g), [`PAUSE`](#h), [`SUCCESS`](#i), and [`FAIL`](#j) are the matching string-constant action types.'

/** `libs/state-machine/src/actions/README.md` as revised: four exports share one property, and a fifth contrasts with them. */
export const ACTIONS_EXPLAINED =
  "[`start`](#a), [`pause`](#b), [`cancel`](#c) and [`success`](#d) carry an optional payload; [`fail`](#e) puts its argument in an error field instead. The type constants hold descriptive strings (`'process started'`, not `'START'`)."

/** `libs/project-scope/src/core/path/README.md` as revised: five exports, each with what it does. */
export const PATH_EXPLAINED =
  '[`tokenize`](#a) turns a native path into its portable spelling, [`parseCommitRefs`](#b) and [`parseIssueRefs`](#c) produce a portable path anchored at a root, and [`parseChangelog`](#d) or [`parseScopeFromItem`](#e) turn a portable path back into a native one.'

/** A root README's sentence that names the package's other entries one after another. */
export const ENTRY_ROLL_CALL =
  'This entry re-exports [`/queue`](#queue), [`/host`](#host), [`/parse`](#parse) and [`/node/channel`](#channel), and adds a cache.'

/** `libs/project-scope/src/core/README.md`: an entry's README names the entries nested beneath it, which it gathers. */
export const NESTED_ROLL_CALL = 'This entry re-exports [`/parse/line`](#line) and [`/parse/heading`](#heading), and adds a cache.'

/** `libs/project-scope/src/project/root/README.md`: exports compared by where each one stops, a dimension of the table's own. */
export const COMPARISON_TABLE = [
  '| Finder                    | Stops at the first directory holding |',
  '| ------------------------- | ------------------------------------ |',
  '| [`createQueue`](#a)       | `.git`                               |',
  '| [`createSealQueue`](#b)   | A `project.json`                     |',
  '| [`createOpenQueue`](#c)   | One of the workspace markers         |',
  '',
].join('\n')

/** `libs/server/src/shield/README.md`: list items that open a sentence on where each export goes. */
export const USAGE_LIST = [
  '- [`createQueue`](#a) first after the health and readiness probes.',
  '- [`createSealQueue`](#b) around each rate limit that counts clients by address.',
  '- [`createOpenQueue`](#c) after the router.',
  '',
].join('\n')

/** A list of the package's own entries, each item a definition of one. */
export const ENTRY_LIST = [
  '- [`/queue`](#queue): the outbound pipeline',
  '- [`/host`](#host) - the shell a host page opens',
  '- `/parse`',
  '',
].join('\n')

/** A passage and the phrase a rule reports in it. */
export interface PhraseCase {
  /** The passage. */
  readonly text: string
  /** The phrase reported, as written. */
  readonly phrase: string
}

/** Hand counts of a package's surface, from package documentation before it was revised, with the phrase reported. */
export const HAND_COUNTS: readonly PhraseCase[] = [
  { text: 'There are 24 of these subpaths, each named after the global or family of globals it copies.', phrase: '24 of these subpaths' },
  { text: 'Two layers, not nineteen functions, and choosing between them is most of the work.', phrase: 'nineteen functions' },
  { text: 'Ten secondary entry points sit beside the root one.', phrase: 'Ten secondary entry points' },
  { text: 'The package has twenty-four exports.', phrase: 'twenty-four exports' },
]

/** Numbers beside the same nouns that count something other than the package's surface. */
export const OTHER_COUNTS = [
  'Storage a service keeps its state in, as six small interfaces: key-value entries, an audit log, blobs, JSON documents, a job queue and lines of text.',
  'The text output of the analyze command lists at most five entry points and eight config files.',
  'A token is one of five types of tokens.',
  'The four functions run in order.',
  'It reads `5` helpers from the configuration.',
  'Version 5 types its options strictly.',
]

/** Claims that a package has no dependencies, from package documentation before it was revised, with the phrase reported. */
export const DEPENDENCY_CLAIMS: readonly PhraseCase[] = [
  { text: '- **Zero dependencies** - Self-contained encoding operations', phrase: 'Zero dependencies' },
  { text: '- **Zero External Dependencies** - Self-contained implementation', phrase: 'Zero External Dependencies' },
  { text: 'None: zero external dependencies.', phrase: 'zero external dependencies' },
  { text: 'Zero-dependency JSON Schema Draft v4 validation and schema generation utilities.', phrase: 'Zero-dependency' },
  { text: 'There is no framework here and no third-party dependency: no provider to mount.', phrase: 'no third-party dependency' },
  { text: 'It parses every file with parsers of its own and installs no dependencies.', phrase: 'installs no dependencies' },
  { text: '### Dependency-Free Security for Minimal Attack Surface', phrase: 'Dependency-Free' },
  { text: '### UUID Generation Without External Dependencies', phrase: 'Without External Dependencies' },
  { text: '- **No third-party runtime dependencies** - Only two utility packages', phrase: 'No third-party runtime dependencies' },
  { text: 'Dependencies: none.', phrase: 'Dependencies: none' },
]

/** Sentences that mention dependencies without claiming the package has none. */
export const DEPENDENCY_MENTIONS = [
  'A state setter called by an effect with no dependency array loops.',
  'It reports a manifest with no dependency section at all.',
  'It reads npm-style ranges the way npm does, with no dependency on the semver package.',
  'The checks find no dependency cycles and valid names.',
  'The value `zero dependencies` is a literal.',
  'Dependencies are bundled into the package.',
]
