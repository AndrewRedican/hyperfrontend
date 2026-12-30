/**
 * Package documentation carries no maintainer commentary: no references to internal decisions,
 * plans or phases, agreements, working notes, temporary remarks, history a reader never saw, or
 * this repository's own statistics and planning files. Read in every Markdown file of a project
 * under `libs` or `tools` except a changelog: prose, headings, table cells, link targets, inline
 * code that names a planning path, and the comments inside fenced code.
 *
 * @module rules/workspace/no-internal-commentary
 */

import type { MarkdownNode, RuleContext } from '@hyperfrontend/linter'
import type { CommentaryMatch } from './shared/internal-commentary.ts'
import { basename, dirname, relative, sep } from 'node:path'
import { max } from '@hyperfrontend/immutable-api-utils/built-in-copy/math'
import { defineRule } from '@hyperfrontend/linter'
import { workspaceRootOf } from '@hyperfrontend/workspace/lint'
import { ADVICE, findCommentary, isPlanHeading, isPlanningPath, opensWithDecisionLabel } from './shared/internal-commentary.ts'

/** The top-level directories whose projects publish or ship documentation. */
const DOCUMENTED = ['libs', 'tools']

/** Stands in for inline code in flattened prose, so a quoted value is never read as a phrase. */
const CODE_MARK = '·'

/** Fence languages whose lines start a comment with `#` rather than `//`. */
const HASH_COMMENTS = ['sh', 'bash', 'shell', 'zsh', 'console', 'yaml', 'yml', 'toml', 'python', 'py', 'dockerfile', 'ini', 'conf']

/**
 * The text a node renders, with inline code replaced by a mark and markup stripped.
 *
 * @param node - The node to flatten
 * @returns What a reader sees, inline code aside
 * @example
 * flatten(paragraph) // 'Bundled once per · flow.'
 */
function flatten(node: MarkdownNode): string {
  if (node.kind === 'inlineCode') return CODE_MARK
  if (node.kind === 'html' || node.kind === 'image' || node.kind === 'imageReference') return ''
  if (node.kind === 'text') return node.value as string
  if (node.kind === 'break') return '\n'
  return (node.children as readonly MarkdownNode[]).map(flatten).join('')
}

/**
 * The comment part of one line of fenced code, if it has one.
 *
 * @param line - One line of the fence's text
 * @param hash - Whether the fence's language comments with `#`
 * @returns The offset in the line where the comment starts, or -1
 * @example
 * commentStart('trackDependencyChanges: true, // enable Phase 4', false) // 30
 */
function commentStart(line: string, hash: boolean): number {
  const trimmed = line.trimStart()
  if (trimmed.startsWith('*') || trimmed.startsWith('/*')) return line.length - trimmed.length
  if (hash && trimmed.startsWith('#')) return line.length - trimmed.length
  return line.indexOf('//')
}

/**
 * Removes matches that overlap an earlier one, so one phrase is reported once.
 *
 * @param matches - Matches in order of position
 * @returns The matches that start after the previous one ended
 * @example
 * distinct([{ index: 0, text: 'Locked per Decision' }, { index: 11, text: 'Decision #38' }]) // the first only
 */
function distinct(matches: readonly CommentaryMatch[]): readonly CommentaryMatch[] {
  const kept: CommentaryMatch[] = []
  let reach = -1
  for (const match of matches) {
    if (match.index < reach) continue
    kept.push(match)
    reach = match.index + match.text.length
  }
  return kept
}

/**
 * Whether the rule reads this file: Markdown under a documented project directory, not a changelog.
 *
 * @param path - The file's path
 * @returns True when the file is package documentation
 * @example
 * isPackageDocumentation('/repo/libs/builder/README.md') // true
 */
function isPackageDocumentation(path: string): boolean {
  if (!path.endsWith('.md') || basename(path) === 'CHANGELOG.md') return false
  const root = workspaceRootOf(dirname(path))
  if (root === null) return false
  return DOCUMENTED.includes(relative(root, path).split(sep)[0] as string)
}

export default defineRule<undefined, MarkdownNode>({
  id: 'workspace/no-internal-commentary',
  language: 'markdown',
  fixable: false,
  create(context: RuleContext<undefined, MarkdownNode>) {
    if (!isPackageDocumentation(context.file.path)) return {}
    const source = context.file.text

    /**
     * Reports a phrase, over its own characters where the source spells it as the text does,
     * otherwise over the node that holds it.
     *
     * @param node - The node the phrase was found in
     * @param match - The phrase
     */
    const report = (node: MarkdownNode, match: CommentaryMatch): void => {
      const { start, end } = node.position
      const at = source.indexOf(match.text, start.offset)
      const inside = at !== -1 && at + match.text.length <= end.offset
      context.report({
        start: inside ? at : start.offset,
        end: inside ? at + match.text.length : end.offset,
        message: `"${match.text}" ${ADVICE[match.kind]}.`,
      })
    }

    /**
     * Reads the flattened text of a block for commentary.
     *
     * @param node - A paragraph, heading or table cell
     */
    const readBlock = (node: MarkdownNode): void => {
      for (const match of distinct(findCommentary(flatten(node)))) report(node, match)
    }

    return {
      paragraph(node, parents) {
        readBlock(node)
        const parent = parents[parents.length - 1]
        const text = flatten(node)
        if (parent?.kind === 'listItem' && parent.children?.[0] === node && opensWithDecisionLabel(text)) {
          report(node, { kind: 'decision', text: text.trimStart().split(/[:.)]/)[0] as string, index: 0 })
        }
      },
      heading(node) {
        const text = flatten(node)
        if (isPlanHeading(text)) report(node, { kind: 'plan', text: text.trim(), index: 0 })
        else readBlock(node)
      },
      tableCell(node) {
        readBlock(node)
      },
      inlineCode(node) {
        if (isPlanningPath(node.value as string)) report(node, { kind: 'insider', text: node.value as string, index: 0 })
      },
      link(node) {
        if (isPlanningPath(node.url as string)) report(node, { kind: 'insider', text: node.url as string, index: 0 })
      },
      definition(node) {
        if (isPlanningPath(node.url as string)) report(node, { kind: 'insider', text: node.url as string, index: 0 })
      },
      code(block) {
        const hash = HASH_COMMENTS.includes((block.lang ?? '').toLowerCase())
        let cursor = block.position.start.offset
        for (const line of (block.value as string).split(/\r?\n/)) {
          // why: a fence inside a list or a quote loses its indentation in the block's text, so each line is found again in the file; the parser keeps the rest of a line as written, and the cursor stands in should that ever change
          const lineAt = max(source.indexOf(line, cursor), cursor)
          cursor = lineAt + line.length
          const from = commentStart(line, hash)
          if (from === -1) continue
          for (const match of distinct(findCommentary(line.slice(from), true))) {
            const start = lineAt + from + match.index
            context.report({
              start,
              end: start + match.text.length,
              message: `"${match.text}" ${ADVICE[match.kind]}.`,
            })
          }
        }
      },
    }
  },
})
