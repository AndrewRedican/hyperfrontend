/**
 * @module search-text
 *
 * How search reads text: as whole words, with identifiers split at their
 * case boundaries, plural and verb endings folded, and multi-word keywords
 * also answering to their initials. Everything here is deterministic and
 * dictionary-free, so a match can always be explained by the words on the
 * page.
 */

import { createSet } from '@hyperfrontend/immutable-api-utils/built-in-copy/set'

/**
 * Words that carry no meaning in a search on their own. They are dropped
 * from a query that has other words, so "encrypt a string with a password"
 * matches on what it asks for; a query of nothing but these keeps them.
 */
const STOP_WORDS = createSet([
  'a',
  'an',
  'and',
  'are',
  'can',
  'do',
  'does',
  'for',
  'how',
  'i',
  'in',
  'is',
  'it',
  'me',
  'my',
  'of',
  'on',
  'or',
  'the',
  'to',
  'with',
])

/**
 * Normalize text for matching: lowercase, with every run of
 * non-alphanumeric characters collapsed to a single space.
 *
 * @param text - Raw text
 * @returns Normalized text
 *
 * @example
 * ```typescript
 * normalize('@hyperfrontend/nexus!!') // 'hyperfrontend nexus'
 * ```
 */
export function normalize(text: string): string {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()
}

/**
 * Split a query into normalized tokens.
 *
 * @param query - Raw user query
 * @returns Normalized tokens; empty for a blank query
 *
 * @example
 * ```typescript
 * tokenize('Retry policy') // ['retry', 'policy']
 * ```
 */
export function tokenize(query: string): string[] {
  const normalized = normalize(query)
  return normalized ? normalized.split(' ') : []
}

/**
 * The words a query is matched by: its tokens without stop words, unless
 * nothing else is left, in which case the tokens as typed.
 *
 * @param query - Raw user query
 * @returns Normalized query words, duplicates removed, in typed order
 *
 * @example
 * ```typescript
 * queryWords('encrypt a string with a password') // ['encrypt', 'string', 'password']
 * queryWords('how to') // ['how', 'to']
 * ```
 */
export function queryWords(query: string): string[] {
  const tokens = [...createSet(tokenize(query))]
  const meaningful = tokens.filter((token) => !STOP_WORDS.has(token))
  return meaningful.length > 0 ? meaningful : tokens
}

/**
 * True for an ASCII capital letter.
 *
 * @param char - One character
 * @returns Whether it is A to Z
 */
function isUpper(char: string): boolean {
  return char >= 'A' && char <= 'Z'
}

/**
 * True for an ASCII small letter.
 *
 * @param char - One character
 * @returns Whether it is a to z
 */
function isLower(char: string): boolean {
  return char >= 'a' && char <= 'z'
}

/**
 * Split a run of letters and digits at its case boundaries: before a capital
 * that follows a small letter or a digit (`createBroker`), and before the
 * last capital of an acronym that a small letter follows (`JSONSchema`).
 * One pass, no regex, so a long run of capitals costs no more than its length.
 *
 * @param chunk - Letters and digits only
 * @returns Lowercase parts, in order
 */
function splitCase(chunk: string): string[] {
  const parts: string[] = []
  let start = 0
  for (let index = 1; index < chunk.length; index++) {
    const previous = chunk[index - 1]
    const current = chunk[index]
    const next = chunk[index + 1] ?? ''
    const afterWord = isUpper(current) && !isUpper(previous)
    const endsAcronym = isUpper(current) && isUpper(previous) && isLower(next)
    if (afterWord || endsAcronym) {
      parts.push(chunk.slice(start, index).toLowerCase())
      start = index
    }
  }
  parts.push(chunk.slice(start).toLowerCase())
  return parts
}

/**
 * Split text into lowercase words, breaking identifiers at their case
 * boundaries as well as at punctuation, and keeping each split identifier
 * whole too, so `createBroker` is the words `create`, `broker` and
 * `createbroker`, and `NX_CONFIG_FILES` is `nx`, `config` and `files`.
 *
 * @param text - Raw text, as written
 * @returns Words, duplicates removed, in first-seen order
 *
 * @example
 * ```typescript
 * textWords('NexusLoggerOptions') // ['nexus', 'logger', 'options', 'nexusloggeroptions']
 * textWords('Content-Security-Policy') // ['content', 'security', 'policy']
 * ```
 */
export function textWords(text: string): string[] {
  const words: string[] = []
  for (const chunk of text.split(/[^A-Za-z0-9]+/)) {
    if (!chunk) continue
    const parts = splitCase(chunk)
    words.push(...parts)
    if (parts.length > 1) words.push(chunk.toLowerCase())
  }
  return [...createSet(words)]
}

/**
 * Fold a word's plural or verb ending so its forms compare equal:
 * `sessions` and `session`, `retries`, `retrying` and `retry`,
 * `releases`, `released` and `release`.
 *
 * Deliberately crude and ending-only: it never merges two words that differ
 * before their ending, so it cannot surprise a reader with an unrelated hit.
 *
 * @param word - Lowercase word
 * @returns The word without its ending, or the word when it has none worth folding
 *
 * @example
 * ```typescript
 * stem('retries') // 'retry'
 * stem('releases') // 'releas'
 * stem('release') // 'releas'
 * ```
 */
export function stem(word: string): string {
  if (word.length > 4 && word.endsWith('ies')) return `${word.slice(0, -3)}y`
  if (word.length > 5 && word.endsWith('ing')) return word.slice(0, -3)
  if (word.length > 4 && word.endsWith('ed')) return word.slice(0, -2)
  if (word.length > 4 && word.endsWith('es')) return word.slice(0, -2)
  if (word.length > 3 && word.endsWith('e')) return word.slice(0, -1)
  if (word.length > 3 && word.endsWith('s') && !word.endsWith('ss')) return word.slice(0, -1)
  return word
}

/**
 * The initials of a keyword of three or more words, which is how such a
 * keyword is usually abbreviated: `Content-Security-Policy` answers to
 * `csp`. Shorter keywords have no initialism, since two letters name too
 * many things to be a reliable match.
 *
 * @param term - A keyword, as written
 * @returns The lowercase initials, or undefined for a keyword under three words
 *
 * @example
 * ```typescript
 * initialism('Content-Security-Policy') // 'csp'
 * initialism('static server') // undefined
 * ```
 */
export function initialism(term: string): string | undefined {
  const words = tokenize(term)
  return words.length >= 3 ? words.map((word) => word[0]).join('') : undefined
}
