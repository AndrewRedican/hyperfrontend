/**
 * Every isomorphic export of a publishable library, a value each platform of a mirrored entry
 * declares for itself, carries the same documentation on every platform: the JSDoc block before
 * each declaration, overloads included, and the blocks on its public members. Each platform
 * keeps the whole text, so an editor shows complete documentation whichever entry point a
 * consumer imports; what only one platform's implementation does belongs in that entry point's
 * module header.
 *
 * @module rules/workspace/lib-isomorphic-docs
 */

import type { Fix, Node, RuleContext, Suggestion } from '@hyperfrontend/linter'
import type { MirroredExport } from './shared/isomorphic.ts'
import { readFileSync } from 'node:fs'
import { dirname, extname, resolve } from 'node:path'
import { createMap } from '@hyperfrontend/immutable-api-utils/built-in-copy/map'
import { createSet } from '@hyperfrontend/immutable-api-utils/built-in-copy/set'
import { defineRule } from '@hyperfrontend/linter'
import { childrenOf, parseCode, tokenBefore } from '@hyperfrontend/linter/helpers'
import { isPublishableLibrary, parsedModule, projectRootOf, workspaceRootOf } from '@hyperfrontend/workspace/lint'
import { RUNTIME_NAMES, displayPath, isShared, isomorphicGroups, mirroredNames } from './shared/isomorphic.ts'

/** A JSDoc block: where it sits and its text, delimiters included. */
interface Block {
  /** The offset of its opening slash. */
  readonly start: number
  /** The offset after its closing slash. */
  readonly end: number
  /** Its text as written. */
  readonly text: string
}

/** Where a comment sits in its file. */
interface Span {
  /** The offset of its first character. */
  readonly start: number
  /** The offset after its last character. */
  readonly end: number
}

/** A source file as the comparison reads it. */
interface Source {
  /** The file's text. */
  readonly text: string
  /** Its program, with tokens. */
  readonly program: Node
  /** Its block comments, in source order. */
  readonly comments: readonly Span[]
}

/** The documentation of one declaration of an isomorphic export. */
interface Documentation {
  /** The statement that declares it. */
  readonly statement: Node
  /** The block directly before the statement, or null. */
  readonly leading: Block | null
  /** The blocks inside the statement, outside any function body. */
  readonly inner: readonly Block[]
}

/** The linted file, as the linter holds it between the passes of a fix. */
interface LiveFile {
  /** Its absolute path. */
  readonly file: string
  /** Its text, program and comments. */
  readonly source: Source
}

/** The edits offered for a difference. */
interface Edits {
  /** The fix, when one edit is safe to apply unasked. */
  readonly fix?: Fix
  /** The edits an author chooses between. */
  readonly suggestions: Suggestion[]
}

/** One platform's documentation of an isomorphic export. */
interface Documented {
  /** The runtime. */
  readonly runtime: string
  /** The file declaring it. */
  readonly file: string
  /** One documentation per declaration, in source order. */
  readonly declarations: readonly Documentation[]
  /** The text compared across platforms. */
  readonly fingerprint: string
}

/**
 * What the rule reports for an export documented differently from a mirror.
 *
 * @param name - The exported name
 * @param runtime - The platform linted
 * @param others - The mirrors documented differently, each with where
 * @returns The message
 */
export function differentDocs(name: string, runtime: string, others: readonly string[]): string {
  return `'${name}' is documented differently on ${RUNTIME_NAMES[runtime]} and ${others.join(', ')}. An isomorphic export carries the same documentation on every platform; say what only one platform's implementation does in its entry point's module header.`
}

const sources = /*#__PURE__*/ createMap<string, Source>()

/**
 * A file's text, program and comments, read once. Only a file holding a declaration the module
 * graph found is read, so the file parses.
 *
 * @param file - Where the file sits on disk
 * @returns Its text, its parsed program and its comments
 */
function sourceOf(file: string): Source {
  const known = sources.get(file)
  if (known !== undefined) return known
  const text = readFileSync(file, 'utf8')
  const source = { text, program: parsedModule(file) as Node, comments: parseCode(text, extname(file)).comments }
  sources.set(file, source)
  return source
}

/**
 * Whether a comment is a JSDoc block.
 *
 * @param text - The file's text
 * @param comment - Where the comment sits
 * @returns True for a block opening with `/**`
 */
function isJsdoc(text: string, comment: Span): boolean {
  return text.startsWith('/**', comment.start) && !text.startsWith('/**/', comment.start)
}

/**
 * The top-level statement holding a declaration.
 *
 * @param node - A declaration or declarator
 * @returns The statement directly inside the program
 */
function statementOf(node: Node): Node {
  let current = node
  while (current.parent !== undefined && current.parent !== null && current.parent.kind !== 'Program') current = current.parent
  return current
}

/**
 * The ranges of the function bodies inside a node, whose comments are implementation notes.
 *
 * @param node - The node searched
 * @param found - Where the ranges go
 */
function functionBodies(node: Node, found: [number, number][]): void {
  const body = node.body as Node | undefined
  if ((node.kind.includes('Function') || node.kind === 'ArrowFunctionExpression') && body !== undefined && body !== null) {
    found.push([body.start, body.end])
    return
  }
  for (const child of childrenOf(node)) functionBodies(child, found)
}

/**
 * The documentation of one declaration.
 *
 * @param source - The file holding it
 * @param node - The declaring node
 * @returns Its blocks
 */
function documentationOf(source: Source, node: Node): Documentation {
  const statement = statementOf(node)
  const block = (comment: Span): Block => ({
    start: comment.start,
    end: comment.end,
    text: source.text.slice(comment.start, comment.end),
  })
  const previous = tokenBefore(source.program, statement.start)
  const from = previous === null ? 0 : previous.end
  const before = source.comments.filter((comment) => comment.start >= from && comment.end <= statement.start)
  const last = before[before.length - 1]
  const bodies: [number, number][] = []
  functionBodies(statement, bodies)
  const inner = source.comments.filter(
    (comment) =>
      comment.start >= statement.start &&
      comment.end <= statement.end &&
      isJsdoc(source.text, comment) &&
      !bodies.some(([start, end]) => comment.start >= start && comment.end <= end)
  )
  return { statement, leading: last !== undefined && isJsdoc(source.text, last) ? block(last) : null, inner: inner.map(block) }
}

/**
 * A block's text with every line trimmed, so indentation does not count as a difference.
 *
 * @param block - The block, or null
 * @returns The normalised text, empty for no block
 */
function normalised(block: Block | null): string {
  return block === null
    ? ''
    : block.text
        .split(/\r?\n/)
        .map((line) => line.trim())
        .join('\n')
}

/**
 * The local name a declaring node binds.
 *
 * @param node - A declaration or declarator
 * @returns The name, or null
 */
function localName(node: Node): string | null {
  const id = node.id as Node | null | undefined
  return id?.kind === 'Identifier' ? (id.name as string) : null
}

/**
 * The top-level declarations of a program binding a name: every overload of a function, or the
 * one class, function or variable.
 *
 * @param program - The program searched, top-level statements only
 * @param name - The name the declarations bind in the module
 * @returns The declaring nodes, in source order
 */
function declarationsNamed(program: Node, name: string): Node[] {
  const found: Node[] = []
  for (const statement of program.body as readonly Node[]) {
    const declaration = statement.kind === 'ExportNamedDeclaration' ? (statement.declaration as Node | null) : statement
    if (declaration === null) continue
    if (declaration.kind === 'VariableDeclaration')
      found.push(...(declaration.declarations as Node[]).filter((item) => localName(item) === name))
    else if (localName(declaration) === name) found.push(declaration)
  }
  return found
}

/**
 * One platform's documentation of an export. The linted file is read as the linter holds it,
 * which differs from the file on disk between the passes of a fix.
 *
 * @param platform - The export on that platform
 * @param live - The linted file, as the linter holds it
 * @returns The documentation, or null when the linted file no longer holds the declaration
 */
function documented(platform: MirroredExport, live: LiveFile): Documented | null {
  const declarations: Documentation[] = []
  for (const declaration of platform.declarations) {
    if (declaration.file === live.file) {
      const name = localName(declaration.node as Node)
      const nodes = name === null ? [] : declarationsNamed(live.source.program, name)
      if (nodes.length === 0) return null
      if (declarations.length === 0) declarations.push(...nodes.map((node) => documentationOf(live.source, node)))
      continue
    }
    declarations.push(documentationOf(sourceOf(declaration.file), declaration.node as Node))
  }
  const fingerprint = declarations
    .map(({ leading, inner }) => [normalised(leading), ...inner.map(normalised)].join('\n\u0000\n'))
    .join('\n\u0001\n')
  return { runtime: platform.runtime, file: platform.declarations[0]?.file as string, declarations, fingerprint }
}

/**
 * The line a declaration's documentation starts on, for a message.
 *
 * @param documentation - One platform's documentation
 * @returns The 1-based line of its first block, or of its statement when it has none
 */
function lineOf(documentation: Documented): number {
  const first = documentation.declarations[0] as Documentation
  const offset = first.leading?.start ?? first.statement.start
  return sourceOf(documentation.file).text.slice(0, offset).split(/\r?\n/).length
}

/**
 * A block's text re-indented for the statement it will document.
 *
 * @param text - The block, as another platform writes it
 * @param indent - The whitespace before the statement on its line
 * @returns The text, its lines after the first indented to the statement
 */
function reindented(text: string, indent: string): string {
  return text
    .split(/\r?\n/)
    .map((line, index) => (index === 0 ? line : `${indent} ${line.trimStart()}`))
    .join('\n')
}

/**
 * The edits that make this platform's documentation another's. They need one declaration on
 * each platform and the same member blocks, so only the block before the declaration differs;
 * anything else needs an author. A platform with no block of its own gets a fix when the
 * differing mirrors offer one text, and a suggestion per text otherwise; a platform with a
 * block gets a suggestion per text.
 *
 * @param context - The rule context
 * @param own - This platform's documentation
 * @param others - The mirrors documented differently
 * @returns The fix and the suggestions
 */
function editsFor(context: RuleContext<undefined, Node>, own: Documented, others: readonly Documented[]): Edits {
  const mine = own.declarations[0] as Documentation
  const members = (documentation: Documentation): string => documentation.inner.map(normalised).join('\n')
  const comparable =
    own.declarations.length === 1 &&
    others.every(({ declarations }) => declarations.length === 1 && members(declarations[0] as Documentation) === members(mine))
  if (!comparable) return { suggestions: [] }
  const lineStart = context.file.text.lastIndexOf('\n', mine.statement.start - 1) + 1
  const indent = context.file.text.slice(lineStart, mine.statement.start)
  const offered = others.filter(({ declarations }) => declarations[0]?.leading !== null)
  const texts = [...createSet(offered.map(({ declarations }) => (declarations[0] as Documentation).leading?.text as string))]
  const span = mine.leading ?? { start: mine.statement.start, end: mine.statement.start }
  const replacement = (text: string): string =>
    mine.leading === null ? `${reindented(text, indent)}\n${indent}` : reindented(text, indent)
  if (mine.leading === null && texts.length === 1) {
    return { fix: { start: span.start, end: span.end, text: replacement(texts[0] as string) }, suggestions: [] }
  }
  return {
    suggestions: texts.map((text) => ({
      message: `Use the ${offered
        .filter(({ declarations }) => declarations[0]?.leading?.text === text)
        .map(({ runtime }) => RUNTIME_NAMES[runtime])
        .join(' and ')} documentation`,
      fix: { start: span.start, end: span.end, text: replacement(text) },
    })),
  }
}

export default defineRule<undefined, Node>({
  id: 'workspace/lib-isomorphic-docs',
  language: 'code',
  fixable: true,
  create(context) {
    const libraryRoot = projectRootOf(dirname(context.file.path))
    if (libraryRoot === null || !isPublishableLibrary(libraryRoot)) return {}
    const groups = isomorphicGroups(libraryRoot)
    if (groups.length === 0) return {}
    const file = resolve(context.file.path)
    // why: the library's package.json is a workspace root's last marker, so a root is always found.
    const workspaceRoot = workspaceRootOf(libraryRoot) as string
    return {
      Program(program) {
        const live = { file, source: { text: context.file.text, program, comments: context.file.comments } }
        for (const entry of groups.flatMap(({ entries }) => entries)) {
          for (const name of mirroredNames(entry)) {
            const complete =
              name.platforms.length === entry.mirrors.length &&
              name.platforms.length > 1 &&
              !name.platforms.some(({ typeOnly }) => typeOnly) &&
              name.platforms.every(({ declarations }) => declarations.every(({ node }) => node !== null))
            if (!complete || isShared(name)) continue
            const own = name.platforms.find(({ declarations }) => declarations.some((declaration) => declaration.file === file))
            if (own === undefined) continue
            const all = name.platforms.map((platform) => documented(platform, live))
            if (all.some((item) => item === null)) continue
            const mine = all.find((item) => item?.runtime === own.runtime) as Documented
            const others = (all as Documented[]).filter((item) => item.runtime !== own.runtime && item.fingerprint !== mine.fingerprint)
            if (others.length === 0) continue
            const first = mine.declarations[0] as Documentation
            const at = first.leading ?? first.statement
            const where = others.map(
              (other) => `${RUNTIME_NAMES[other.runtime]} (${displayPath(workspaceRoot, other.file)}:${lineOf(other)})`
            )
            context.report({
              start: at.start,
              end: at.end,
              message: differentDocs(name.name, own.runtime, where),
              ...editsFor(context, mine, others),
            })
          }
        }
      },
    }
  },
})
