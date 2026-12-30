/**
 * What a page's description is held to, and how one is read from the
 * Markdown a page renders.
 *
 * A description is the sentence a search result prints under the title and a
 * link card prints under the image: read alone, beside pages it does not
 * know, by someone deciding whether to open it. It is written for that, a
 * whole sentence or two that fit the space, never a fragment and never cut.
 *
 * @module lib/page-description
 */

/** Shortest description that still says what the page holds rather than naming it. */
export const DESCRIPTION_MIN_LENGTH = 70

/** Longest description a search result prints whole; past it, the sentence is cut where the reader cannot see why. */
export const DESCRIPTION_MAX_LENGTH = 160

/** Abbreviations whose full stop ends no sentence. */
const ABBREVIATION = /\b(?:e\.g|i\.e|vs|etc|cf)\.$/i

/** Leading characters of a block that is structure rather than prose: a heading, HTML, an image, a badge, a quote, a list, a table. */
const STRUCTURE_LEAD = /^(?:#|<|!\[|\[!\[|>|[-*+] |\d+\. |\|)/

/**
 * Remove fenced code blocks, so a description never quotes code.
 *
 * @param markdown - Raw Markdown
 * @returns The Markdown without its fenced blocks
 */
function stripCodeFences(markdown: string): string {
  const kept: string[] = []
  let inFence = false
  for (const line of markdown.split('\n')) {
    if (line.trimStart().startsWith('```')) {
      inFence = !inFence
      continue
    }
    if (!inFence) kept.push(line)
  }
  return kept.join('\n')
}

/**
 * Remove HTML tags until none is left, so a tag split by another cannot rejoin once the inner
 * one is gone.
 *
 * @param text - Text that may hold HTML
 * @returns The text without a tag
 */
function stripTags(text: string): string {
  let current = text
  let previous: string
  do {
    previous = current
    current = current.replace(/<[^<>]+>/g, '')
  } while (current !== previous)
  return current
}

/**
 * The text a paragraph renders: link text without its target, code without
 * its backticks, emphasis without its markers, no images and no HTML.
 *
 * @param paragraph - One Markdown paragraph
 * @returns The plain text a reader sees
 */
function renderPlain(paragraph: string): string {
  return stripTags(paragraph.replace(/!\[[^\]]*\]\([^)]*\)/g, '').replace(/\[([^[\]]*)\]\([^)]*\)/g, '$1'))
    .replace(/`([^`]*)`/g, '$1')
    .replace(/\*\*([^*]+)\*\*/g, '$1')
    .replace(/__([^_]+)__/g, '$1')
    .replace(/(^|[^\w*])[*_]([^*_\s][^*_]*?)[*_](?=[^\w*]|$)/g, '$1$2')
    .replace(/\s+/g, ' ')
    .trim()
}

/**
 * Split plain text into its sentences.
 *
 * @param text - Plain text
 * @returns The sentences, in order
 */
function sentencesOf(text: string): string[] {
  const sentences: string[] = []
  let current = ''
  // why: a sentence may open with an export's name in lower case once its backticks are gone, so any word after a full stop starts one, short of the abbreviations
  for (const piece of text.split(/(?<=[.!?])\s+(?=\S)/)) {
    current = current === '' ? piece : `${current} ${piece}`
    if (!ABBREVIATION.test(current)) {
      sentences.push(current)
      current = ''
    }
  }
  if (current !== '') sentences.push(current)
  return sentences
}

/**
 * The description a Markdown document gives itself: the leading whole
 * sentences of its first paragraph of prose that fit the snippet, or its
 * first sentence whole when even that does not fit. A description is never
 * cut inside a sentence; one that is too long is the document's to shorten,
 * and the build's metadata check reports it.
 *
 * @param markdown - Raw Markdown
 * @returns The description, or null when the document opens with no prose
 *
 * @example
 * ```typescript
 * leadDescription('# format\n\nRenders a draft into the exact message Git stores. Pure: no I/O.\n')
 * // 'Renders a draft into the exact message Git stores. Pure: no I/O.'
 * ```
 */
export function leadDescription(markdown: string): string | null {
  for (const block of stripCodeFences(markdown).split(/\n[ \t]*\n/)) {
    const paragraph = block.replace(/\s+/g, ' ').trim()
    if (paragraph === '' || STRUCTURE_LEAD.test(paragraph)) continue
    const text = renderPlain(paragraph)
    if (text === '') continue
    const [first, ...rest] = sentencesOf(text)
    let description = first as string
    for (const sentence of rest) {
      const longer = `${description} ${sentence}`
      if (longer.length > DESCRIPTION_MAX_LENGTH) break
      description = longer
    }
    return description
  }
  return null
}

/**
 * What keeps a description from serving as one.
 *
 * @param description - A page's description
 * @returns Each problem found, in words a writer can act on; empty when there is none
 *
 * @example
 * ```typescript
 * descriptionProblems('Nx build executor.')
 * // ['18 characters, under the 70 a description needs to say what the page holds']
 * ```
 */
export function descriptionProblems(description: string | undefined): string[] {
  if (description === undefined || description.trim() === '') return ['no description']
  const problems: string[] = []
  const { length } = description
  if (length < DESCRIPTION_MIN_LENGTH)
    problems.push(`${length} characters, under the ${DESCRIPTION_MIN_LENGTH} a description needs to say what the page holds`)
  if (length > DESCRIPTION_MAX_LENGTH)
    problems.push(`${length} characters, past the ${DESCRIPTION_MAX_LENGTH} a search result prints whole`)
  if (description.endsWith('…') || description.endsWith('...')) problems.push('cut short with an ellipsis')
  else if (!/[.!?]["')’”]?$/.test(description)) problems.push('does not end as a sentence ends')
  if (/[`<>]|\*\*|\]\(|(?:^|\s)_\w/.test(description)) problems.push('carries Markdown or HTML a snippet would print literally')
  return problems
}
