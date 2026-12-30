/**
 * No Markdown paragraph that repeats an earlier paragraph of the same file: two paragraphs that
 * share most of their three-word phrases say one thing twice.
 *
 * @module rules/conventions/no-near-duplicate-paragraphs
 */

import type { RuleContext } from '../../engine/rule'
import type { MarkdownNode } from '../../markdown/model'
import { createMap } from '@hyperfrontend/immutable-api-utils/built-in-copy/map'
import { round } from '@hyperfrontend/immutable-api-utils/built-in-copy/math'
import { createSet } from '@hyperfrontend/immutable-api-utils/built-in-copy/set'
import { defineRule } from '../../engine/rule'

/** The rule's options. */
interface Options {
  /** The share of three-word phrases, from 0 to 1, at which a paragraph repeats an earlier one. */
  readonly threshold?: number
  /** The fewest words a paragraph needs to be compared at all. */
  readonly minWords?: number
}

/** The default share of shared phrases. */
const DEFAULT_THRESHOLD = 0.4

/** The default length below which a paragraph is too short to compare. */
const DEFAULT_MIN_WORDS = 12

/** The words in a phrase. */
const SHINGLE = 3

/** A paragraph already read. */
interface Read {
  /** Its line. */
  readonly line: number
  /** How many distinct phrases it holds. */
  readonly size: number
}

/** The earlier paragraph a paragraph repeats most closely. */
interface Match {
  /** Its line. */
  readonly line: number
  /** The share of three-word phrases the two hold in common. */
  readonly similarity: number
}

/**
 * The words a node renders, in order: its text split at whitespace, each piece lower-cased with
 * the punctuation around it trimmed, and each code span whole as one word, so a quoted message
 * or a path counts once however long it is.
 *
 * @param node - A paragraph, or a node under it
 * @returns The words a reader sees
 *
 * @example Read the words of a paragraph with a link and a code span
 * ```ts
 * // for the paragraph 'Read [the Guide](guide.md) in docs/guide.md, with `npm run build`.'
 * wordsOf(node) // => ['read', 'the', 'guide', 'in', 'docs/guide.md', 'with', 'npm run build']
 * ```
 */
function wordsOf(node: MarkdownNode): string[] {
  if (node.kind === 'inlineCode') return [(node.value as string).replace(/\s+/g, ' ')]
  if (node.kind !== 'text') return (node.children ?? []).flatMap(wordsOf)
  return (node.value as string)
    .toLowerCase()
    .split(/\s+/)
    .map((word) => word.replace(/^[\p{P}\p{S}]+|[\p{P}\p{S}]+$/gu, ''))
    .filter((word) => word !== '')
}

/**
 * The distinct three-word phrases of a text, letter case and punctuation set aside.
 *
 * @param words - The text's words, in order
 * @returns Each run of three consecutive words, joined by a space
 *
 * @example Collect the phrases of four words
 * ```ts
 * shingles(['a', 'b', 'c', 'd']) // => Set { 'a b c', 'b c d' }
 * ```
 */
function shingles(words: readonly string[]): Set<string> {
  const phrases = createSet<string>()
  for (let index = 0; index + SHINGLE <= words.length; index += 1) phrases.add(words.slice(index, index + SHINGLE).join(' '))
  return phrases
}

export default defineRule<Options | undefined, MarkdownNode>({
  id: 'no-near-duplicate-paragraphs',
  language: 'markdown',
  fixable: false,
  create(context: RuleContext<Options | undefined, MarkdownNode>) {
    const threshold = context.options?.threshold ?? DEFAULT_THRESHOLD
    const minWords = context.options?.minWords ?? DEFAULT_MIN_WORDS
    const read: Read[] = []
    const holders = createMap<string, number[]>()
    return {
      paragraph(node) {
        const words = wordsOf(node)
        if (words.length < minWords) return
        const phrases = shingles(words)
        const shared = createMap<number, number>()
        for (const phrase of phrases) {
          for (const holder of holders.get(phrase) ?? []) shared.set(holder, (shared.get(holder) ?? 0) + 1)
        }
        let best: Match | undefined
        for (const [holder, count] of shared) {
          const earlier = read[holder] as Read
          const similarity = count / (earlier.size + phrases.size - count)
          if (similarity >= threshold && (best === undefined || similarity > best.similarity)) best = { line: earlier.line, similarity }
        }
        const index = read.push({ line: node.position.start.line, size: phrases.size }) - 1
        for (const phrase of phrases) {
          const list = holders.get(phrase)
          if (list === undefined) holders.set(phrase, [index])
          else list.push(index)
        }
        if (best === undefined) return
        context.report({
          start: node.position.start.offset,
          end: node.position.end.offset,
          message: `This paragraph repeats the one on line ${best.line}, sharing ${round(best.similarity * 100)}% of their three-word phrases: keep one, or make this one say something the other does not.`,
        })
      },
    }
  },
})
