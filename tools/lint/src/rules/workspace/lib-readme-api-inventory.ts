/**
 * A README under a publishable library's sources explains its entry and leaves enumeration to the
 * generated API reference the documentation site renders beside it, which lists every export with
 * its signature and documentation. The rule reports the hand-kept copies of that reference: an
 * inventory heading, a table whose only other columns describe the export or entry each row opens
 * with, a list whose items each define one, a sentence that names exports or entries one after
 * another, a declaration copied from the source, and a hand count of the package's surface. A
 * table that compares exports along a dimension of its own, a list whose items say how exports
 * are used, and the entries nested beneath the README's own entry are documentation, not copies.
 *
 * @module rules/workspace/lib-readme-api-inventory
 */

import type { MarkdownNode, Node, RuleContext } from '@hyperfrontend/linter'
import type { PackageEntry, SourceReadme } from './shared/source-readmes.ts'
import { createRegExp } from '@hyperfrontend/immutable-api-utils/built-in-copy/regexp'
import { createSet } from '@hyperfrontend/immutable-api-utils/built-in-copy/set'
import { createWeakMap } from '@hyperfrontend/immutable-api-utils/built-in-copy/weak-map'
import { defineRule } from '@hyperfrontend/linter'
import { parseCode } from '@hyperfrontend/linter/helpers'
import { moduleExports } from '@hyperfrontend/workspace/lint'
import { packageEntries, sourceReadmeOf } from './shared/source-readmes.ts'
import { withoutTrailing } from './shared/trailing.ts'

/** The rule's options. */
interface Options {
  /** The fewest items opening with an export, or naming an entry point, that make a list an inventory. */
  readonly minItems?: number
  /** The fewest distinct exports one sentence names before it reads as a roll-call. */
  readonly minRollCall?: number
}

/** The thresholds when the options leave them out. */
const DEFAULTS = { minItems: 3, minRollCall: 5 }

const namesByEntries = /*#__PURE__*/ createWeakMap<readonly PackageEntry[], ReadonlySet<string>>()

/** Headings, normalised, that title an enumeration of the entry's surface. */
const INVENTORY_HEADINGS = createSet([
  'api',
  'api reference',
  'api overview',
  'public api',
  'exported api',
  'exports',
  'exported functions',
  'exported types',
  'entry points',
  'entrypoints',
  'subpaths',
  'sub-modules',
  'submodules',
  'directory structure',
  'directory layout',
  'file structure',
  'file layout',
  'folder structure',
  'module structure',
  'project structure',
  'module overview',
  'key functions',
  'key interfaces',
  'key types',
  'core types',
  'interfaces',
  'types',
  'functions',
  'constants',
  'factory functions',
  'helper functions',
  'utility functions',
  'validation functions',
  'validation helpers',
  'what is here',
])

/** Stands in for inline code in flattened prose, so a quoted value is never read as words. */
const CODE_MARK = '·'

/** Number words from five up, for a hand count written out. */
const NUMBER_WORD =
  '(?:(?:twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety)(?:-(?:one|two|three|four|five|six|seven|eight|nine))?|five|six|seven|eight|nine|ten|eleven|twelve|thirteen|fourteen|fifteen|sixteen|seventeen|eighteen|nineteen|a hundred|hundreds)'

/**
 * A count of five or more, then up to two qualifying words, then a name for the package's
 * surface. A bound ("at most five entry points") and a version ("version 5 types") count
 * something else, and "types of" sorts rather than counts. A count the same sentence goes on to enumerate, after a colon, is checked
 * where it stands and is left alone.
 */
// lint-disable-next-line no-unsafe-regex -- the template interpolates NUMBER_WORD, a constant of literal words
const HAND_COUNT = createRegExp(
  `(?<!\\b(?:at most|at least|up to|no more than|more than|fewer than|version)\\s)\\b(?:[5-9]|[1-9]\\d+|${NUMBER_WORD})\\s+(?:of\\s+(?:these|its|the|our|their)\\s+)?(?:[a-z][a-z-]*\\s+){0,2}?(?:entry[- ]?points?|subpaths?|sub-?modules?|functions|exports|helpers|types|interfaces)\\b(?!\\s+of\\b)`,
  'gi'
)

/**
 * Column titles that only describe the row's subject. A table whose columns after the first are
 * all of these adds nothing the subject's own documentation does not say.
 */
const DESCRIPTION_COLUMNS = createSet([
  'about',
  'description',
  'details',
  'does',
  'notes',
  'purpose',
  'role',
  'summary',
  'use',
  'used for',
  'what it does',
  'what it is',
])

/** What may follow a list item's opening name to make the item a definition of that name. */
const DEFINITION_MARKS = [':', '-', '–', '—']

/** Languages whose fenced blocks are read as TypeScript. */
const TYPESCRIPT = ['ts', 'typescript']

/**
 * The inline code a phrasing node opens with, looking through links and emphasis.
 *
 * @param node - A paragraph, table cell or inline node
 * @returns The inline code node, or null when the node opens with anything else
 * @example
 * openingCode(paragraphOf('[`createQueue`](url) builds one.')) // the `createQueue` node
 */
function openingCode(node: MarkdownNode | undefined): MarkdownNode | null {
  if (node === undefined) return null
  if (node.kind === 'inlineCode') return node
  if (
    node.kind === 'paragraph' ||
    node.kind === 'tableCell' ||
    node.kind === 'link' ||
    node.kind === 'strong' ||
    node.kind === 'emphasis'
  ) {
    return openingCode(
      (node.children as readonly MarkdownNode[]).find((child) => !(child.kind === 'text' && (child.value as string).trim() === ''))
    )
  }
  return null
}

/**
 * The text a phrasing node opens with as a reader sees it, inline code included, up to the first
 * space.
 *
 * @param node - A paragraph, table cell or inline node
 * @returns The first word, or an empty string
 * @example
 * openingWord(cellOf('`@scope/pkg/queue` (ESM)')) // '@scope/pkg/queue'
 */
function openingWord(node: MarkdownNode): string {
  return renderText(node).trim().split(/\s+/)[0] as string
}

/**
 * The text a node renders, inline code as written.
 *
 * @param node - Any phrasing node
 * @returns Its text
 * @example
 * renderText(headingOf('## The `queue` API')) // 'The queue API'
 */
function renderText(node: MarkdownNode): string {
  if (node.kind === 'text' || node.kind === 'inlineCode') return node.value as string
  return (node.children ?? []).map(renderText).join('')
}

/**
 * The text a node renders with inline code replaced by a mark, and markup and HTML dropped.
 *
 * @param node - Any phrasing or block node
 * @returns What a reader sees, inline code aside
 * @example
 * flatten(paragraphOf('It has 24 `x` subpaths.')) // 'It has 24 · subpaths.'
 */
function flatten(node: MarkdownNode): string {
  if (node.kind === 'inlineCode') return CODE_MARK
  if (node.kind === 'text') return node.value as string
  if (node.kind === 'break') return '\n'
  return (node.children ?? []).map(flatten).join('')
}

/**
 * The identifier an inline code value names: its leading name, before a call, a member or a
 * type argument.
 *
 * @param value - The inline code's text
 * @returns The name, or an empty string
 * @example
 * identifierOf('createQueue(options)') // 'createQueue'
 */
function identifierOf(value: string): string {
  return /^[A-Za-z_$][\w$]*/.exec(value.trim())?.[0] ?? ''
}

/**
 * The entry key a reference names, when it names one of the package's own entries.
 *
 * @param reference - A word such as `/queue`, `./queue` or `@scope/pkg/queue`
 * @param subpaths - The package's entry keys without their `./`
 * @param packageName - The name the package publishes under, or null when its manifest has none
 * @returns The key, or null
 * @example
 * subpathNamed('@scope/pkg/queue', createSet(['queue']), '@scope/pkg') // 'queue'
 */
function subpathNamed(reference: string, subpaths: ReadonlySet<string>, packageName: string | null): string | null {
  let key = withoutTrailing(reference, ',.;:)')
  if (packageName !== null && key.startsWith(`${packageName}/`)) key = key.slice(packageName.length + 1)
  else if (key.startsWith('./')) key = key.slice(2)
  else if (key.startsWith('/')) key = key.slice(1)
  // why: a bare word names an entry only when it has the entry's own nesting; `queue` alone is as likely a value or a variable
  else if (!key.includes('/')) return null
  key = key.replace(/\/$/, '')
  return subpaths.has(key) ? key : null
}

/**
 * A heading or column title as it is compared: lower case, single-spaced, closing punctuation
 * aside.
 *
 * @param node - A heading or a table cell
 * @returns Its words, normalised
 * @example
 * titleOf(cellOf('What it does:')) // 'what it does'
 */
function titleOf(node: MarkdownNode): string {
  return withoutTrailing(renderText(node).trim().toLowerCase(), ' \t:.').replace(/\s+/g, ' ')
}

/**
 * Whether a table's columns after the first only describe what each row opens with, as
 * "Export | Purpose" does, rather than compare the rows along a dimension of their own.
 *
 * @param table - A table node, its header row first
 * @returns True when every later column title is a description's
 * @example
 * describesOnly(tableOf('| Export | Purpose |\n| - | - |\n| `a` | Builds one |')) // true
 */
function describesOnly(table: MarkdownNode): boolean {
  const header = ((table.children as readonly MarkdownNode[])[0] as MarkdownNode).children as readonly MarkdownNode[]
  return header.length > 1 && header.slice(1).every((cell) => DESCRIPTION_COLUMNS.has(titleOf(cell)))
}

/**
 * Whether a list item defines the name it opens with: the name stands alone, or a colon or a dash
 * follows it, as in "`createQueue`: processes one message". An item whose name opens a sentence
 * says how the export is used instead.
 *
 * @param first - The item's first block
 * @returns True for a definition
 * @example
 * definesOpening(paragraphOf('[`a`](#a): builds one')) // true
 */
function definesOpening(first: MarkdownNode | undefined): boolean {
  if (first?.kind !== 'paragraph') return false
  const children = first.children as readonly MarkdownNode[]
  const opening = children.findIndex((child) => !(child.kind === 'text' && (child.value as string).trim() === ''))
  const next = children[opening + 1]
  if (next === undefined) return true
  return next.kind === 'text' && DEFINITION_MARKS.includes((next.value as string).trimStart().charAt(0))
}

/**
 * The items of a list, or the body rows of a table, each as the node whose opening is read.
 *
 * @param node - A list or a table
 * @returns The first block of each item, or the first cell of each row after the header
 * @example
 * openings(listOf('- `a` one\n- `b` two')) // the two paragraphs
 */
function openings(node: MarkdownNode): readonly (MarkdownNode | undefined)[] {
  const children = node.children as readonly MarkdownNode[]
  if (node.kind === 'table') return children.slice(1).map((row) => (row.children as readonly MarkdownNode[])[0])
  return children.map((item) => (item.children as readonly MarkdownNode[])[0])
}

/**
 * Whether a run of text may stand between two names of a roll-call: list punctuation and at most
 * one conjunction.
 *
 * @param gap - The text since the last name
 * @returns True for ", ", " and " or "), ("
 * @example
 * isListGap(', and ') // true
 */
function isListGap(gap: string): boolean {
  const words = gap
    .replace(/[\s,/()]+/g, ' ')
    .trim()
    .toLowerCase()
  return words === '' || words === 'and' || words === 'or'
}

/** One name of a roll-call: the inline code that writes it and the name it stands for. */
interface Called {
  /** The inline code node. */
  readonly node: MarkdownNode
  /** The export or entry key it names. */
  readonly name: string
}

/**
 * The runs of names a paragraph gives one after another, joined by nothing but list punctuation
 * and a conjunction ("`a`, `b`, `c` and `d`"). Any other word, an inline code that names nothing
 * or the end of a sentence ends a run.
 *
 * @param paragraph - The paragraph to read
 * @param nameOf - The name an inline code value stands for, or null
 * @returns Each run's names, in order
 * @example
 * rollCalls(paragraphOf('Use `a`, `b` and `c`. Then `d`.'), exportOf) // [[a, b, c], [d]]
 */
function rollCalls(paragraph: MarkdownNode, nameOf: (value: string) => string | null): readonly (readonly Called[])[] {
  const runs: Called[][] = []
  let run: Called[] = []
  let gap = ''
  const close = (): void => {
    if (run.length > 0) runs.push(run)
    run = []
    gap = ''
  }
  const visit = (node: MarkdownNode): void => {
    if (node.kind === 'inlineCode') {
      const name = nameOf(node.value as string)
      if (name === null) close()
      else {
        if (!isListGap(gap)) close()
        run.push({ node, name })
        gap = ''
      }
    } else if (node.kind === 'text') {
      gap += node.value as string
      if (/[.!?;:](?=\s|$)/.test(gap)) close()
    } else for (const child of node.children ?? []) visit(child)
  }
  visit(paragraph)
  close()
  return runs
}

/**
 * The names a fenced TypeScript block declares, when its top-level statements are interface and
 * type declarations alone.
 *
 * @param code - The block's text
 * @returns The declared names, or null when the block holds anything else or does not parse
 * @example
 * declaredTypes('export interface Queue { size: number }') // ['Queue']
 */
function declaredTypes(code: string): readonly string[] | null {
  const tree = parseCode(code, '.ts').tree
  if (tree === null) return null
  const names: string[] = []
  for (const statement of tree.body as readonly Node[]) {
    const declaration = statement.kind === 'ExportNamedDeclaration' ? (statement.declaration as Node | null) : statement
    if (declaration?.kind !== 'TSInterfaceDeclaration' && declaration?.kind !== 'TSTypeAliasDeclaration') return null
    names.push((declaration.id as Node).name as string)
  }
  return names.length > 0 ? names : null
}

/**
 * Whether a heading is nothing but the name of an export: written as inline code, or as a
 * compound identifier or one with type parameters or call parentheses, so a plain word that an
 * export happens to share ("Cache") stays a topic.
 *
 * @param heading - A heading below the title
 * @param names - The exports the README's entry has
 * @returns True for "`Router`", "RoutingOptions", "Channel<T>" or "createQueue()"
 * @example
 * namesOneExport(headingOf('### ChannelStore<T>'), names) // true
 */
function namesOneExport(heading: MarkdownNode, names: ReadonlySet<string>): boolean {
  const children = heading.children as readonly MarkdownNode[]
  const only = children.length === 1 ? (children[0] as MarkdownNode) : null
  const text = renderText(heading).trim()
  const bare = text.replace(/<[^<>]*>$|\(\)$/, '')
  if (identifierOf(bare) !== bare || !names.has(bare)) return false
  return only?.kind === 'inlineCode' || bare !== text || /[a-z][A-Z]/.test(bare)
}

/**
 * The names a set of entries exports, a default export aside, read once per entry list.
 *
 * @param entries - Entries from one classification
 * @returns Every exported name
 * @example
 * exportedNames(sourceReadmeOf(path)!.entries).has('createQueue') // true
 */
function exportedNames(entries: readonly PackageEntry[]): ReadonlySet<string> {
  const known = namesByEntries.get(entries)
  if (known !== undefined) return known
  const names = createSet<string>()
  for (const entry of entries) for (const item of moduleExports(entry.source)) if (item.name !== 'default') names.add(item.name)
  namesByEntries.set(entries, names)
  return names
}

/**
 * Lists names for a message, the first few and a count of the rest.
 *
 * @param names - Export names or entry paths
 * @returns Them as inline code, joined
 * @example
 * listed(['a', 'b']) // '`a`, `b`'
 */
function listed(names: readonly string[]): string {
  const shown = names.slice(0, 4).map((name) => `\`${name}\``)
  return names.length > 4 ? `${shown.join(', ')} and ${names.length - 4} more` : shown.join(', ')
}

/**
 * The messages of the rule, one per shape of inventory.
 */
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
 * The rule's listeners for one README.
 *
 * @param context - The rule context
 * @param readme - What the README documents
 * @returns A listener per node kind the rule reads
 */
function listenersFor(
  context: RuleContext<Options | undefined, MarkdownNode>,
  readme: SourceReadme
): Record<string, (node: MarkdownNode, parents: readonly MarkdownNode[]) => void> {
  const minItems = context.options?.minItems ?? DEFAULTS.minItems
  const minRollCall = context.options?.minRollCall ?? DEFAULTS.minRollCall
  const entryNames = exportedNames(readme.entries)
  const packageNames = exportedNames(packageEntries(readme.project))
  const subpaths = createSet(packageEntries(readme.project).flatMap(({ subpath }) => (subpath === '.' ? [] : [subpath.slice(2)])))
  const source = context.file.text
  const reported = createSet<MarkdownNode>()
  const own = readme.kind === 'submodule' ? readme.entries.flatMap(({ subpath }) => (subpath === '.' ? [] : [subpath.slice(2)])) : []

  /**
   * The entry a reference names, unless it is nested beneath the README's own entry, whose
   * README says what it gathers.
   *
   * @param reference - A word such as `/queue` or `@scope/pkg/queue`
   * @returns The entry key, or null
   */
  const otherEntry = (reference: string): string | null => {
    const key = subpathNamed(reference, subpaths, readme.packageName)
    return key === null || own.some((mine) => key.startsWith(`${mine}/`)) ? null : key
  }

  /**
   * Reports over the whole of a node.
   *
   * @param node - The heading, list, table or block reported
   * @param message - What the report says
   */
  const reportNode = (node: MarkdownNode, message: string): void => {
    context.report({ start: node.position.start.offset, end: node.position.end.offset, message })
  }

  /**
   * Reads a list or a table for an inventory of exports, then of the package's entries.
   *
   * @param node - The list or table
   */
  const readList = (node: MarkdownNode): void => {
    const opened = openings(node)
    // why: a comparison table, or a list item that opens a sentence with a name, documents that export rather than copying the reference
    const counted = (node.kind === 'table' ? (describesOnly(node) ? opened : []) : opened.filter(definesOpening)) as readonly MarkdownNode[]
    const exportsNamed = counted
      .map((first) => identifierOf((openingCode(first)?.value as string | undefined) ?? ''))
      .filter((name) => entryNames.has(name))
    if (exportsNamed.length >= minItems && exportsNamed.length * 2 > opened.length) {
      reported.add(node)
      reportNode(node, MESSAGES.exportList(exportsNamed.length, opened.length, node.kind === 'table' ? 'rows' : 'items', exportsNamed))
      return
    }
    const entriesNamed = counted.map((first) => otherEntry(openingWord(first))).filter((key): key is string => key !== null)
    if (entriesNamed.length >= minItems && entriesNamed.length * 2 > opened.length) {
      reported.add(node)
      reportNode(node, MESSAGES.subpathList(entriesNamed.map((key) => `/${key}`)))
    }
  }

  /**
   * Reads a block's text for hand counts of the package's surface.
   *
   * @param node - A paragraph, heading or table cell
   */
  const readCount = (node: MarkdownNode): void => {
    const text = flatten(node)
    for (const match of text.matchAll(HAND_COUNT)) {
      if (
        text
          .slice(match.index + match[0].length)
          .trimStart()
          .startsWith(':')
      )
        continue
      const at = source.indexOf(match[0], node.position.start.offset)
      const inside = at !== -1 && at + match[0].length <= node.position.end.offset
      context.report({
        start: inside ? at : node.position.start.offset,
        end: inside ? at + match[0].length : node.position.end.offset,
        message: MESSAGES.count(match[0]),
      })
    }
  }

  return {
    heading(node) {
      const title = renderText(node).trim()
      // why: the title names the folder, and a folder may share its name with an inventory word, as `types` does
      if (node.depth === 1) return
      if (INVENTORY_HEADINGS.has(titleOf(node))) reportNode(node, MESSAGES.heading(title))
      else if (namesOneExport(node, entryNames)) reportNode(node, MESSAGES.symbolHeading(title))
      else readCount(node)
    },
    list: readList,
    table: readList,
    tableCell: readCount,
    paragraph(node, parents) {
      readCount(node)
      if (parents.some((parent) => reported.has(parent))) return
      /**
       * Reports each run of names long enough to read as a roll-call.
       *
       * @param nameOf - The name an inline code value stands for, or null
       * @param message - The message for the names of a run
       */
      const readRuns = (nameOf: (value: string) => string | null, message: (names: readonly string[]) => string): void => {
        for (const run of rollCalls(node, nameOf)) {
          const distinct = [...createSet(run.map(({ name }) => name))]
          if (distinct.length < minRollCall) continue
          const first = (run[0] as Called).node
          const last = (run[run.length - 1] as Called).node
          context.report({ start: first.position.start.offset, end: last.position.end.offset, message: message(distinct) })
        }
      }
      readRuns((value) => (entryNames.has(identifierOf(value)) ? identifierOf(value) : null), MESSAGES.rollCall)
      readRuns((value) => {
        const key = otherEntry(value)
        return key === null ? null : `/${key}`
      }, MESSAGES.subpathRollCall)
    },
    code(node) {
      if (!TYPESCRIPT.includes((node.lang ?? '').toLowerCase())) return
      const names = declaredTypes(node.value as string)
      if (names !== null && names.every((name) => packageNames.has(name))) reportNode(node, MESSAGES.declaration(names))
    },
  }
}

export default defineRule<Options | undefined, MarkdownNode>({
  id: 'workspace/lib-readme-api-inventory',
  language: 'markdown',
  fixable: false,
  create(context: RuleContext<Options | undefined, MarkdownNode>) {
    const readme = sourceReadmeOf(context.file.path)
    return readme === null ? {} : listenersFor(context, readme)
  },
})
