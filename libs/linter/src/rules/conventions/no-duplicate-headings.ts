/**
 * No Markdown heading that repeats an earlier heading at the same level under the same parent, or
 * the document's title: a reader cannot tell the sections apart, and neither can a link to one.
 *
 * @module rules/conventions/no-duplicate-headings
 */

import type { RuleContext } from '../../engine/rule'
import type { MarkdownNode } from '../../markdown/model'
import { createMap } from '@hyperfrontend/immutable-api-utils/built-in-copy/map'
import { defineRule } from '../../engine/rule'

/** A heading already read. */
interface Seen {
  /** Its level. */
  readonly depth: number
  /** Its text as compared. */
  readonly key: string
  /** Its line. */
  readonly line: number
  /** The text of each heading beneath it, keyed by level and text, with the line it is on. */
  readonly children: Map<string, number>
}

/**
 * The text a heading renders: its text and inline code, inline markup stripped.
 *
 * @param node - The heading, or a node beneath it
 * @returns The characters a reader sees
 *
 * @example Read a heading with inline markup
 * ```ts
 * // for the heading `## The *quick* \`fox\``
 * headingText(node) // => 'The quick fox'
 * ```
 */
function headingText(node: MarkdownNode): string {
  if (node.kind === 'html') return ''
  return node.value ?? (node.children ?? []).map(headingText).join('')
}

/**
 * The text two headings are compared by: letter case, runs of whitespace and the punctuation or
 * symbols around it set aside.
 *
 * @param text - The heading's text
 * @returns The text as compared
 *
 * @example Compare two spellings of a heading
 * ```ts
 * normalised('  Usage:  ') // => 'usage'
 * normalised('Getting   Started!') // => 'getting started'
 * ```
 */
function normalised(text: string): string {
  return text
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .replace(/^[\p{P}\p{S} ]+|[\p{P}\p{S} ]+$/gu, '')
}

export default defineRule<undefined, MarkdownNode>({
  id: 'no-duplicate-headings',
  language: 'markdown',
  fixable: false,
  create(context: RuleContext<undefined, MarkdownNode>) {
    const root: Seen = { depth: 0, key: '', line: 0, children: createMap() }
    const open: Seen[] = [root]
    let title: Seen | undefined
    return {
      heading(node, parents) {
        // why: a heading inside a blockquote quotes another document, such as a before-and-after sample, and is no section of this one.
        if (parents.some((parent) => parent.kind === 'blockquote')) return
        const depth = node.depth as number
        const text = headingText(node).replace(/\s+/g, ' ').trim()
        const key = normalised(text)
        const { start, end } = node.position
        const report = (message: string): void => context.report({ start: start.offset, end: end.offset, message })
        while ((open[open.length - 1] as Seen).depth >= depth) open.pop()
        const parent = open[open.length - 1] as Seen
        const seen: Seen = { depth, key, line: start.line, children: createMap() }
        if (parent === root && title === undefined && depth === 1 && root.children.size === 0) title = seen
        open.push(seen)
        if (key === '') return
        const sibling = parent.children.get(`${depth} ${key}`)
        if (sibling !== undefined) {
          report(
            `This heading repeats "${text}" from line ${sibling} under the same parent: merge the two sections, or name what sets them apart.`
          )
          return
        }
        parent.children.set(`${depth} ${key}`, start.line)
        if (title !== undefined && depth > 1 && title.key === key) {
          report(`This heading repeats the document title from line ${title.line}: name what the section covers instead.`)
        }
      },
    }
  },
})
