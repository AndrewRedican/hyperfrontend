/**
 * A README under a publishable library's sources stays short enough to read before the generated
 * API reference that follows it. Its prose is counted in words, headings, tables, fenced code and
 * HTML aside, and a README past the configured bound is reported. The bound marks an outlier for
 * review, not a target: a README whose length is earned is given a bound of its own.
 *
 * @module rules/workspace/lib-submodule-readme-length
 */

import type { MarkdownNode, RuleContext } from '@hyperfrontend/linter'
import { isInteger } from '@hyperfrontend/immutable-api-utils/built-in-copy/number'
import { defineRule } from '@hyperfrontend/linter'
import { wholeDocument } from '@hyperfrontend/linter/helpers'
import { sourceReadmeOf } from './shared/source-readmes.ts'

/** The rule's options. */
interface Options {
  /** The most words of prose a README under a library's sources may hold. */
  readonly maxProseWords?: number
}

/** Containers whose text is not prose: a heading names a section, a table cell holds data. */
const NOT_PROSE = ['heading', 'tableCell']

/** What each kind of README is called in a report. */
const CALLED = { submodule: 'sub-module README', internal: 'source-folder README' }

/**
 * The words in a run of text: whitespace-separated tokens holding a letter or a digit.
 *
 * @param text - A text node's value
 * @returns How many words it holds
 * @example
 * wordsIn('Retries — up to 3 times.') // 4
 */
function wordsIn(text: string): number {
  return text.split(/\s+/).filter((token) => /[A-Za-z0-9]/.test(token)).length
}

/**
 * Whether a node sits in prose: under no heading and no table cell.
 *
 * @param parents - The node's ancestors
 * @returns True for paragraph text, a list item's or a quotation's included
 * @example
 * inProse([root, paragraph]) // true
 */
function inProse(parents: readonly MarkdownNode[]): boolean {
  return !parents.some((parent) => NOT_PROSE.includes(parent.kind))
}

export default defineRule<Options | undefined, MarkdownNode>({
  id: 'workspace/lib-submodule-readme-length',
  language: 'markdown',
  fixable: false,
  create(context: RuleContext<Options | undefined, MarkdownNode>) {
    const bound = context.options?.maxProseWords
    if (typeof bound !== 'number' || !isInteger(bound) || bound < 1) {
      return {
        root() {
          context.report({
            ...wholeDocument(context.file),
            message:
              "This rule checks nothing without its 'maxProseWords' option: the most words of prose a README under a library's sources may hold.",
          })
        },
      }
    }
    const readme = sourceReadmeOf(context.file.path)
    if (readme === null) return {}
    let words = 0
    let title: MarkdownNode | null = null
    return {
      heading(node) {
        if (title === null && node.depth === 1) title = node
      },
      text(node, parents) {
        if (inProse(parents)) words += wordsIn(node.value as string)
      },
      inlineCode(_node, parents) {
        if (inProse(parents)) words += 1
      },
      'root:exit'() {
        if (words <= bound) return
        const firstLine = context.file.text.split(/\r?\n/)[0] as string
        const span =
          title === null ? { start: 0, end: firstLine.length } : { start: title.position.start.offset, end: title.position.end.offset }
        context.report({
          ...span,
          message: `This ${CALLED[readme.kind]} holds ${words} words of prose, more than the ${bound} it may hold. Cut what the API reference, ARCHITECTURE.md or a guide already says, and move per-symbol detail into the JSDoc the reference renders. A README whose length is earned gets a bound of its own in the project's lint config, with the reason.`,
        })
      },
    }
  },
})
