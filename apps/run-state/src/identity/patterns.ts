import type { ClaimPattern } from '../settings'
import { isSafeInteger } from '@hyperfrontend/immutable-api-utils/built-in-copy/number'
import { createSet } from '@hyperfrontend/immutable-api-utils/built-in-copy/set'

/** What a claim that matched its pattern gave. */
export interface PatternMatch {
  /** The change request the pattern captured, or null for a pattern that captures none. */
  readonly change: string | null
}

/** Tests one claim against the pattern it was built from: the match, or null for a claim that does not match whole. */
export type ClaimMatcher = (claim: string) => PatternMatch | null

// note: The longest claim a pattern is tried on; a longer one matches nothing.
const LONGEST_CLAIM = 1024

/** One piece of a claim pattern. */
interface Piece {
  /** `text` stands for itself, `any` for any run of characters, and `change` for a change request's id, which is captured. */
  readonly kind: 'text' | 'any' | 'change'
  /** What a piece of text must be; empty for the other two. */
  readonly text: string
}

// note: The pieces a pattern's two placeholders stand for.
const ANY: Piece = { kind: 'any', text: '' }
const CHANGE: Piece = { kind: 'change', text: '' }

// note: A character a change request's id may hold, and the most it may hold.
const CHANGE_CHARACTER = /^[A-Za-z0-9._-]$/
const LONGEST_CHANGE = 64

/**
 * Reads a claim as text: a text as it is, a whole number as its digits. An issuer may write an id as either.
 *
 * @param value - The claim as the token's JSON gave it.
 * @returns The text, or null for a claim that is missing, empty, too long or of another type.
 *
 * @example Reading an id an issuer writes as a number
 * ```typescript
 * claimText(1137650466) // => '1137650466'
 * claimText('refs/heads/main') // => 'refs/heads/main'
 * claimText({ id: 7 }) // => null
 * ```
 */
export function claimText(value: unknown): string | null {
  const text = isSafeInteger(value) ? `${value as number}` : value
  return typeof text === 'string' && text.length >= 1 && text.length <= LONGEST_CLAIM ? text : null
}

/**
 * Builds the test of a claim pattern: `*` stands for any run of characters, `{change}` for one run of letters, digits, `.`, `_` and `-`,
 * which is captured, and every other character for itself. The whole claim must match. Each run is tried longest first, and a piece that
 * failed from one place is not tried from there again, so no pattern takes more than a few passes over a claim.
 *
 * @param pattern - The pattern, as the settings write it.
 * @returns The test.
 *
 * @example Pinning a ref and capturing the change request it names
 * ```typescript
 * const matches = compilePattern('refs/pull/{change}/merge')
 * matches('refs/pull/218/merge') // => { change: '218' }
 * matches('refs/pull/218/head') // => null
 * compilePattern('*\/ci-main.yml@refs/heads/main')('acme/app/.github/workflows/ci-main.yml@refs/heads/main') // => { change: null }
 * ```
 */
export function compilePattern(pattern: ClaimPattern): ClaimMatcher {
  const pieces: Piece[] = pattern
    .split('{change}')
    .flatMap((part, index) => [
      ...(index === 0 ? [] : [CHANGE]),
      ...part.split('*').flatMap((text, inner) => [...(inner === 0 ? [] : [ANY]), { kind: 'text' as const, text }]),
    ])
  return (claim) => {
    const failed = createSet<number>()
    const changeEnd = (at: number): number => {
      let end = at
      while (end < claim.length && end - at < LONGEST_CHANGE && CHANGE_CHARACTER.test(claim.charAt(end))) {
        end++
      }
      return end
    }
    const from = (index: number, at: number): PatternMatch | null => {
      const key = index * (claim.length + 1) + at
      const found = failed.has(key) ? null : matchPiece(index, at)
      if (found === null) {
        failed.add(key)
      }
      return found
    }
    const matchPiece = (index: number, at: number): PatternMatch | null => {
      const piece = pieces[index]
      if (piece === undefined) {
        return at === claim.length ? { change: null } : null
      }
      if (piece.kind === 'text') {
        return claim.startsWith(piece.text, at) ? from(index + 1, at + piece.text.length) : null
      }
      const captures = piece.kind === 'change'
      for (let end = captures ? changeEnd(at) : claim.length; end >= (captures ? at + 1 : at); end--) {
        const rest = from(index + 1, end)
        if (rest !== null) {
          return captures ? { change: claim.slice(at, end) } : rest
        }
      }
      return null
    }
    return from(0, 0)
  }
}
