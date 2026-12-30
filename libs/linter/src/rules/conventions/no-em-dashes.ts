/**
 * No em dash in Markdown prose, and no spaced hyphen or en dash standing in for one: a colon, a
 * semicolon, parentheses or a full stop says how the two parts relate.
 *
 * @module rules/conventions/no-em-dashes
 */

import type { RuleContext } from '../../engine/rule'
import type { MarkdownNode } from '../../markdown/model'
import { defineRule } from '../../engine/rule'

/** What every message suggests in place of the dash. */
const REMEDY = 'use a colon, a semicolon, parentheses or a full stop, whichever says how the two parts relate.'

/** An em dash as written in the source: the character or one of its entities. */
const EM_DASH = /—|&mdash;|&#8212;|&#x2014;/gi

/** A dash with a space or tab before it, as written in the source, followed by a space, a tab or a line break. */
const SPACED_DASH = /(?<=[ \t])(?:--|-|–)(?=[ \t]|\r?\n)/g

/** A number or a single letter: an operand of arithmetic or a bound of a range, possibly bracketed or followed by punctuation. */
const OPERAND = /^[([]?(?:\d[\d.,]*%?|\p{L})[)\],.;:]?$/u

/** The names of the spaced dashes. */
const DASH_NAMES: Readonly<Record<string, string>> = { '-': 'hyphen', '--': 'double hyphen', '–': 'en dash' }

/** The nodes a paragraph's label may be: bold text or a link. */
const LABELS = ['strong', 'link']

/**
 * The word that ends just before an offset of a text, skipping the spaces in between.
 *
 * @param source - The text
 * @param offset - Where the spaces before the dash begin, counting back from the dash
 * @returns The word, or an empty string when the text begins first
 *
 * @example Find the operand before a minus sign
 * ```ts
 * wordBefore('length - 1', 7) // => 'length'
 * ```
 */
function wordBefore(source: string, offset: number): string {
  let end = offset
  while (end > 0 && (source[end - 1] === ' ' || source[end - 1] === '\t')) end -= 1
  let start = end
  while (start > 0 && !/\s/.test(source[start - 1] as string)) start -= 1
  return source.slice(start, end)
}

/**
 * The word that starts after an offset of a text, skipping the whitespace and blockquote markers
 * in between.
 *
 * @param source - The text
 * @param offset - Just after the dash
 * @returns The word, or an empty string when the text ends first
 *
 * @example Find the operand after a minus sign
 * ```ts
 * wordAfter('length - 1', 8) // => '1'
 * ```
 */
function wordAfter(source: string, offset: number): string {
  let start = offset
  while (start < source.length && /[\s>]/.test(source[start] as string)) start += 1
  let end = start
  while (end < source.length && !/\s/.test(source[end] as string)) end += 1
  return source.slice(start, end)
}

/**
 * Whether two words around a spaced hyphen read as arithmetic or a range rather than as clauses:
 * a number after the dash (`length - 1`, `3 - 5`), or a single letter or number on both sides
 * (`x - y`).
 *
 * @param before - The word before the dash
 * @param after - The word after the dash
 * @returns Whether the dash is a minus sign or a range
 *
 * @example Tell a minus sign from a dash
 * ```ts
 * isArithmetic('length', '1') // => true
 * isArithmetic('Phase', 'Setup') // => false
 * ```
 */
function isArithmetic(before: string, after: string): boolean {
  return /^[([]?\d/.test(after) || (OPERAND.test(before) && OPERAND.test(after))
}

/**
 * Whether a text node opens with the separator after a list item's label: the hyphen in
 * `- **Label** - text`.
 *
 * @param node - The text node
 * @param parents - Its ancestors, nearest last
 * @returns Whether the node follows a bold or linked label that opens a list item
 *
 * @example Recognise a Key Features separator
 * ```ts
 * // for the text node ' - text' of '- **Label** - text'
 * followsLabel(node, parents) // => true
 * ```
 */
function followsLabel(node: MarkdownNode, parents: readonly MarkdownNode[]): boolean {
  const paragraph = parents[parents.length - 1] as MarkdownNode
  const item = parents[parents.length - 2] as MarkdownNode
  if (paragraph.kind !== 'paragraph' || item.kind !== 'listItem' || (item.children as readonly MarkdownNode[])[0] !== paragraph)
    return false
  const [label, text] = paragraph.children as readonly MarkdownNode[]
  return text === node && LABELS.includes((label as MarkdownNode).kind)
}

/**
 * Whether a text node is a bare address the parser turned into a link: its text is the link's
 * target, give or take the scheme the parser adds.
 *
 * @param node - The text node
 * @param parents - Its ancestors, nearest last
 * @returns Whether the text is a URL or an email address rather than prose
 *
 * @example Recognise a bare address
 * ```ts
 * // for the text node of 'www.example.com/a—b'
 * isAddress(node, parents) // => true
 * ```
 */
function isAddress(node: MarkdownNode, parents: readonly MarkdownNode[]): boolean {
  const parent = parents[parents.length - 1] as MarkdownNode
  const value = node.value as string
  return parent.kind === 'link' && [value, `http://${value}`, `mailto:${value}`].includes(parent.url as string)
}

/**
 * Whether a text node is a table cell holding nothing but an em dash, the mark of a value that
 * does not apply.
 *
 * @param node - The text node
 * @param parents - Its ancestors, nearest last
 * @returns Whether the dash is a placeholder rather than punctuation
 *
 * @example Recognise a placeholder cell
 * ```ts
 * // for the cell of '| — |'
 * isPlaceholder(node, parents) // => true
 * ```
 */
function isPlaceholder(node: MarkdownNode, parents: readonly MarkdownNode[]): boolean {
  const cell = parents[parents.length - 1] as MarkdownNode
  return cell.kind === 'tableCell' && cell.children?.length === 1 && node.value === '—'
}

export default defineRule<undefined, MarkdownNode>({
  id: 'no-em-dashes',
  language: 'markdown',
  fixable: false,
  create(context: RuleContext<undefined, MarkdownNode>) {
    return {
      text(node, parents) {
        if (isAddress(node, parents) || isPlaceholder(node, parents)) return
        const offset = node.position.start.offset
        const source = context.file.text.slice(offset, node.position.end.offset)
        if ((node.value as string).includes('—')) {
          for (const match of source.matchAll(EM_DASH)) {
            context.report({
              start: offset + match.index,
              end: offset + match.index + match[0].length,
              message: `Em dash in prose: ${REMEDY}`,
            })
          }
        }
        for (const match of source.matchAll(SPACED_DASH)) {
          const dash = match[0]
          const end = match.index + dash.length
          const before = wordBefore(source, match.index)
          const after = wordAfter(source, end)
          if (isArithmetic(before, after)) continue
          if (dash === '-' && before === '' && followsLabel(node, parents)) continue
          context.report({
            start: offset + match.index,
            end: offset + end,
            message: `Spaced ${DASH_NAMES[dash]} standing in for an em dash: ${REMEDY}`,
          })
        }
      },
    }
  },
})
