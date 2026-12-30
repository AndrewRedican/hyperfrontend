/**
 * No marketing adjectives and no self-referential openings in Markdown prose: "robust" and "This
 * module provides" take a reader's attention and state no property.
 *
 * @module rules/conventions/no-filler-prose
 */

import type { RuleContext } from '../../engine/rule'
import type { MarkdownNode } from '../../markdown/model'
import { defineRule } from '../../engine/rule'

/**
 * Any word or phrase that praises without stating a property, as a whole word: not part of a
 * longer word or a hyphenated compound. The words of a phrase are joined by a hyphen or by any
 * whitespace, so `state-of-the-art` and a phrase wrapped over two lines match; `next-generation`
 * needs its hyphen, so the plain next generation of a key is left alone; `powerful` is not
 * followed by `feature`, the Permissions Policy's name for a browser capability behind a grant.
 */
const FILLER =
  /(?<![\p{L}\p{N}-])(?:best(?:-|\s+)in(?:-|\s+)class|blazing(?:-|\s+)fast|comprehensive|cutting(?:-|\s+)edge|effortless(?:ly)?|enterprise(?:-|\s+)grade|game(?:-|\s+)changing|industrial(?:-|\s+)strength|intelligent|next-generation|powerful(?!\s+features?(?![\p{L}\p{N}]))|revolutionary|robust|seamless(?:ly)?|state(?:-|\s+)of(?:-|\s+)the(?:-|\s+)art|world(?:-|\s+)class)(?![\p{L}\p{N}-])/giu

/** A paragraph that opens by naming the text it sits in and what that text does. */
const SELF_REFERENCE =
  /^This\s+(?:entry\s+point|module|package|library|entry|document|README|file|page|section)\s+(?:provides|documents|describes|contains|covers|explains|offers|is\s+an?)(?![\p{L}\p{N}])/iu

/**
 * A phrase as the message quotes it: its whitespace collapsed to single spaces.
 *
 * @param phrase - The phrase as written in the source
 * @returns The phrase on one line
 *
 * @example Quote a wrapped phrase on one line
 * ```ts
 * quoted('blazing\n  fast') // => 'blazing fast'
 * ```
 */
function quoted(phrase: string): string {
  return phrase.replace(/\s+/g, ' ')
}

export default defineRule<undefined, MarkdownNode>({
  id: 'no-filler-prose',
  language: 'markdown',
  fixable: false,
  create(context: RuleContext<undefined, MarkdownNode>) {
    const { text } = context.file
    return {
      text(node, parents) {
        const link = parents[parents.length - 1] as MarkdownNode
        const value = node.value as string
        // why: a bare address the parser turned into a link is a URL, not prose.
        if (link.kind === 'link' && [value, `http://${value}`, `mailto:${value}`].includes(link.url as string)) return
        const offset = node.position.start.offset
        for (const match of text.slice(offset, node.position.end.offset).matchAll(FILLER)) {
          context.report({
            start: offset + match.index,
            end: offset + match.index + match[0].length,
            message: `"${quoted(match[0])}" is a marketing word that states no property: state the property instead.`,
          })
        }
      },
      paragraph(node) {
        const offset = node.position.start.offset
        const match = SELF_REFERENCE.exec(text.slice(offset, node.position.end.offset))
        if (match === null) return
        context.report({
          start: offset,
          end: offset + match[0].length,
          message: `"${quoted(match[0])}" opens with the text describing itself: state the property instead.`,
        })
      },
    }
  },
})
