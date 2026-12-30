import { testRule } from '@hyperfrontend/linter/testing'
import { describe, expect, it } from '@hyperfrontend/testing'
import {
  ACTIONS_EXPLAINED,
  ACTIONS_ROLL_CALL,
  COMPARISON_TABLE,
  ENTRY_LIST,
  ENTRY_ROLL_CALL,
  ENTRY_TABLE,
  EXPLAINING_HEADINGS,
  EXPLAINING_LIST,
  FACTORY_LIST,
  HAND_COUNTS,
  HOST_API,
  INVENTORY_HEADINGS,
  NESTED_ROLL_CALL,
  OTHER_COUNTS,
  OUT_OF_SCOPE,
  PARSE_ROLL_CALL,
  PATH_EXPLAINED,
  QUEUE_INTERFACES,
  RELATION_TABLE,
  TWO_ROWS,
  USAGE_LIST,
} from './__test-utils__/source-readme-cases.ts'
import { createSourceReadmeWorkspace } from './__test-utils__/source-readme-workspace.ts'
import rule from './lib-readme-api-inventory.ts'

const workspace = createSourceReadmeWorkspace()
const QUEUE = workspace.file('libs/pub/src/lib/queue/README.md')
const HOST = workspace.file('libs/pub/src/host/README.md')
const ACTIONS = workspace.file('libs/pub/src/actions/README.md')
const PARSE = workspace.file('libs/pub/src/parse/README.md')
const ROOT = workspace.file('libs/pub/src/README.md')
const INTERNAL = workspace.file('libs/pub/src/lib/README.md')

/**
 * Lists names as the rule's messages do: the first four, then a count of the rest.
 *
 * @param names - Export names or entry paths
 * @returns Them as inline code, joined
 */
const listed = (names: readonly string[]): string => {
  const shown = names.slice(0, 4).map((name) => `\`${name}\``)
  return names.length > 4 ? `${shown.join(', ')} and ${names.length - 4} more` : shown.join(', ')
}

const MESSAGES = {
  heading: (title: string): string =>
    `"${title}" heads a hand-kept inventory. The API reference the site renders below this README lists every export with its signature and documentation: remove the section, or title it by what it explains.`,
  symbolHeading: (title: string): string =>
    `"${title}" heads a section on one export, which the API reference the site renders below this README documents from its JSDoc. Move what the section adds into that JSDoc, and keep here only how the export fits with the rest.`,
  exportList: (count: number, total: number, unit: string, names: readonly string[]): string =>
    `${count} of the ${total} ${unit} open with an export (${listed(names)}): a hand-kept copy of the API reference the site renders below this README. Remove the list; name an export in prose where the sentence says something about it.`,
  subpathList: (names: readonly string[]): string =>
    `This list names the package's own entry points (${listed(names)}), which the package README's API overview and the site's navigation already list. Remove it, or link the one entry a reader needs next in a sentence.`,
  rollCall: (names: readonly string[]): string =>
    `This sentence names ${names.length} exports one after another (${listed(names)}): a roll-call of what the API reference already lists. Name an export where the sentence says something about it, and let the reference enumerate.`,
  subpathRollCall: (names: readonly string[]): string =>
    `This sentence names ${names.length} of the package's own entry points one after another (${listed(names)}), which the package README's API overview and the site's navigation already list. Link the one entry a reader needs next where the sentence says why.`,
  declaration: (names: readonly string[]): string =>
    `This block copies the declaration of ${listed(names)}, which the API reference renders from the source and keeps current. Remove it; state the part a reader needs in a sentence or show it in use.`,
  count: (phrase: string): string =>
    `"${phrase}" is a hand count of the package's surface, wrong once an export or entry is added. Remove the number; the API reference and the package README's overview show what there is.`,
}

/**
 * The 1-based line and column where a needle starts in a text, from an offset on.
 *
 * @param text - The case's text
 * @param needle - What to find
 * @param from - The offset the search starts at
 * @returns Its line and column
 */
const at = (text: string, needle: string, from = 0): { line: number; column: number } => {
  const before = text.slice(0, text.indexOf(needle, from)).split(/\r?\n/)
  return { line: before.length, column: (before[before.length - 1] as string).length + 1 }
}

const HOST_EXPORTS = [
  'createShell',
  'builtInDisplayModes',
  'mountEmbedded',
  'DisplayMode',
  'ShellHandle',
  'CreateShellOptions',
  'ExperiencePlugin',
]
const PARSE_HELPERS = ['parseVersionFromHeading', 'parseCommitRefs', 'parseIssueRefs', 'parseBreakingFromItem', 'parseScopeFromItem']
const DESCRIBED_TWO =
  '| Export | Purpose |\n| --- | --- |\n| [`createQueue`](#a) | Builds a queue |\n| [`createOpenQueue`](#b) | Opens frames |\n'
const COUNT_IN_CELL = '| Thing | Note |\n| --- | --- |\n| a | It has seven exports |\n'
const COUNT_IN_EMPHASIS = 'It has *seven* exports.\n'
const COUNT_AFTER_BREAK = 'It has  \nseven exports.\n'
const COUNT_ACROSS_HTML = 'It has <b>seven</b> exports.\n'
const EMPTY_FIRST_CELL =
  '| Export | Purpose |\n| --- | --- |\n|  | Nothing |\n| [`createQueue`](#a) | Builds |\n| [`createSealQueue`](#b) | Seals |\n| [`createOpenQueue`](#c) | Opens |\n'
const NESTED_ENTRIES = '- [`/parse/line`](#line): lines\n- [`/parse/heading`](#heading): headings\n'
const ODD_ITEMS = '- *`createQueue`*: one\n- > `createSealQueue`: two\n- `createOpenQueue`: three\n'
const CODE_BLOCKS = [
  '```ts\nconst value = 1\n```',
  '```ts\ninterface {\n```',
  '```js\ninterface Queue {}\n```',
  '```\ninterface Queue {}\n```',
  '```ts\ninterface Mine { a: string }\n```',
  '```ts\nexport { createQueue }\n```',
  '```ts\n```',
].join('\n\n')
const QUEUE_HEADINGS = '# queue\n\n### createSealQueue\n\n## Cache\n'

testRule(rule, {
  valid: [
    ...EXPLAINING_HEADINGS.map((title) => ({
      name: `allows the heading "${title}"`,
      path: QUEUE,
      text: `# queue\n\n## ${title}\n\nText.\n`,
    })),
    { name: 'allows a title that shares its name with an inventory word', path: QUEUE, text: '# types\n\nText.\n' },
    { name: 'allows a heading that is a plain word an export shares', path: HOST, text: '# host\n\n## Cache\n' },
    { name: 'allows a table that relates exports to one another', path: QUEUE, text: RELATION_TABLE },
    { name: 'allows a table that compares two exports', path: QUEUE, text: TWO_ROWS },
    { name: 'allows a table that compares exports along a dimension of its own', path: QUEUE, text: COMPARISON_TABLE },
    { name: 'allows a described table of fewer exports than make an inventory', path: QUEUE, text: DESCRIBED_TWO },
    { name: 'allows list items that open a sentence on where each export goes', path: QUEUE, text: USAGE_LIST },
    { name: 'allows list items that explain how exports relate', path: ACTIONS, text: EXPLAINING_LIST },
    { name: 'allows a sentence that says something of each export it names', path: ACTIONS, text: `${ACTIONS_EXPLAINED}\n` },
    { name: 'allows exports named one by one with what each does', path: PARSE, text: `${PATH_EXPLAINED}\n` },
    ...OTHER_COUNTS.map((text) => ({ name: `allows the count in "${text}"`, path: QUEUE, text: `${text}\n` })),
    {
      name: "allows an entry's README to name the entries nested beneath it",
      path: PARSE,
      text: `${NESTED_ROLL_CALL}\n`,
      options: { minRollCall: 2 },
    },
    { name: "allows an entry's README to list the entries nested beneath it", path: PARSE, text: NESTED_ENTRIES, options: { minItems: 2 } },
    {
      name: 'allows an entry list in a package whose manifest names no package',
      path: workspace.file('libs/flat/src/README.md'),
      text: ENTRY_LIST,
    },
    { name: 'allows fenced code that declares nothing of the package', path: QUEUE, text: `${CODE_BLOCKS}\n` },
    ...OUT_OF_SCOPE.map(({ name, path }) => ({ name: `ignores ${name}`, path: workspace.file(path), text: HOST_API })),
  ],
  invalid: [
    ...INVENTORY_HEADINGS.map((title) => ({
      name: `reports the inventory heading "${title}"`,
      path: QUEUE,
      text: `# queue\n\n## ${title}\n\nText.\n`,
      errors: [{ message: MESSAGES.heading(title), line: 3, column: 1 }],
    })),
    {
      name: 'reports headings per export and the declarations copied under them',
      path: QUEUE,
      text: QUEUE_INTERFACES,
      errors: [
        { message: MESSAGES.heading('Key Interfaces'), ...at(QUEUE_INTERFACES, '## Key Interfaces') },
        { message: MESSAGES.symbolHeading('Queue<T>'), ...at(QUEUE_INTERFACES, '### `Queue<T>`') },
        { message: MESSAGES.declaration(['Queue']), ...at(QUEUE_INTERFACES, '```typescript\ninterface Queue') },
        {
          message: MESSAGES.declaration(['QueueOperation', 'QueueCreatorArguments', 'QueueCreatorValidity']),
          ...at(QUEUE_INTERFACES, '```typescript\ntype QueueOperation'),
        },
        { message: MESSAGES.heading('Factory Functions'), ...at(QUEUE_INTERFACES, '## Factory Functions') },
        { message: MESSAGES.symbolHeading('createQueue'), ...at(QUEUE_INTERFACES, '### createQueue<T>') },
      ],
    },
    {
      name: 'reports a heading that is a compound name of an export',
      path: QUEUE,
      text: QUEUE_HEADINGS,
      errors: [{ message: MESSAGES.symbolHeading('createSealQueue'), line: 3, column: 1 }],
    },
    {
      name: 'reports a table whose only other column describes each export',
      path: HOST,
      text: HOST_API,
      errors: [
        { message: MESSAGES.heading('API'), line: 1, column: 1 },
        { message: MESSAGES.exportList(7, 7, 'rows', HOST_EXPORTS), line: 3, column: 1 },
      ],
    },
    {
      name: 'reports a list whose items define the exports they open with',
      path: QUEUE,
      text: FACTORY_LIST,
      errors: [{ message: MESSAGES.exportList(3, 4, 'items', ['createQueue', 'createSealQueue', 'createOpenQueue']), line: 1, column: 1 }],
    },
    {
      name: 'reads a definition through emphasis and leaves an item that opens with a quotation',
      path: QUEUE,
      text: ODD_ITEMS,
      errors: [{ message: MESSAGES.exportList(2, 3, 'items', ['createQueue', 'createOpenQueue']), line: 1, column: 1 }],
      options: { minItems: 2 },
    },
    {
      name: 'reads a source-folder README against the whole package',
      path: INTERNAL,
      text: FACTORY_LIST,
      errors: [{ message: MESSAGES.exportList(3, 4, 'items', ['createQueue', 'createSealQueue', 'createOpenQueue']), line: 1, column: 1 }],
    },
    {
      name: "reports a described table of the package's own entries",
      path: ROOT,
      text: ENTRY_TABLE,
      errors: [{ message: MESSAGES.subpathList(['/node/channel', '/queue', '/host', '/parse']), ...at(ENTRY_TABLE, '| Path') }],
    },
    {
      name: "reports a list that defines the package's own entries",
      path: ROOT,
      text: ENTRY_LIST,
      errors: [{ message: MESSAGES.subpathList(['/queue', '/host', '/parse']), line: 1, column: 1 }],
    },
    {
      name: 'reports a roll-call of exports',
      path: PARSE,
      text: `${PARSE_ROLL_CALL}\n`,
      errors: [{ message: MESSAGES.rollCall(PARSE_HELPERS), ...at(PARSE_ROLL_CALL, '`parseVersionFromHeading`') }],
    },
    {
      name: 'reports each roll-call of a paragraph',
      path: ACTIONS,
      text: `${ACTIONS_ROLL_CALL}\n`,
      errors: [
        { message: MESSAGES.rollCall(['start', 'cancel', 'pause', 'success', 'fail']), ...at(ACTIONS_ROLL_CALL, '`start`') },
        { message: MESSAGES.rollCall(['START', 'CANCEL', 'PAUSE', 'SUCCESS', 'FAIL']), ...at(ACTIONS_ROLL_CALL, '`START`') },
      ],
    },
    {
      name: "reports a roll-call of the package's other entries",
      path: ROOT,
      text: `${ENTRY_ROLL_CALL}\n`,
      options: { minRollCall: 4 },
      errors: [{ message: MESSAGES.subpathRollCall(['/queue', '/host', '/parse', '/node/channel']), ...at(ENTRY_ROLL_CALL, '`/queue`') }],
    },
    ...HAND_COUNTS.map(({ text, phrase }) => ({
      name: `reports the hand count "${phrase}"`,
      path: QUEUE,
      text: `${text}\n`,
      errors: [{ message: MESSAGES.count(phrase), ...at(text, phrase) }],
    })),
    {
      name: 'reports a hand count in a heading',
      path: QUEUE,
      text: '# queue\n\n## Twelve helpers\n',
      errors: [{ message: MESSAGES.count('Twelve helpers'), line: 3, column: 4 }],
    },
    {
      name: 'reports a hand count in a table cell',
      path: QUEUE,
      text: COUNT_IN_CELL,
      errors: [{ message: MESSAGES.count('seven exports'), ...at(COUNT_IN_CELL, 'seven exports') }],
    },
    {
      name: 'reports a hand count across emphasis over its paragraph',
      path: QUEUE,
      text: COUNT_IN_EMPHASIS,
      errors: [{ message: MESSAGES.count('seven exports'), line: 1, column: 1 }],
    },
    {
      name: 'reports a hand count after a line break',
      path: QUEUE,
      text: COUNT_AFTER_BREAK,
      errors: [{ message: MESSAGES.count('seven exports'), ...at(COUNT_AFTER_BREAK, 'seven exports') }],
    },
    {
      name: 'reports a hand count across inline HTML over its paragraph',
      path: QUEUE,
      text: COUNT_ACROSS_HTML,
      errors: [{ message: MESSAGES.count('seven exports'), line: 1, column: 1 }],
    },
    {
      name: 'counts a row whose first cell is empty as naming nothing',
      path: QUEUE,
      text: EMPTY_FIRST_CELL,
      errors: [{ message: MESSAGES.exportList(3, 4, 'rows', ['createQueue', 'createSealQueue', 'createOpenQueue']), line: 1, column: 1 }],
    },
  ],
})

describe('workspace/lib-readme-api-inventory', () => {
  it('removes the disposable workspace', () => {
    workspace.remove()
    expect(true).toBe(true)
  })
})
