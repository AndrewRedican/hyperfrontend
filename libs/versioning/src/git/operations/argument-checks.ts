import { createError } from '@hyperfrontend/immutable-api-utils/built-in-copy/error'

/**
 * The git option, placed before the subcommand, that reads every pathspec as a literal path, so
 * that staging `[id].ts` stages that file alone rather than `i.ts` and `d.ts` beside it.
 */
export const LITERAL_PATHSPECS = '--literal-pathspecs'

/**
 * Maximum path length.
 */
const MAX_PATH_LENGTH = 4096

/**
 * Tells whether a UTF-16 code unit is a control character: C0 or DEL.
 *
 * @param code - The code unit
 * @returns Whether it is a control character
 *
 * @example Tell a control character from text
 * ```typescript
 * isControlCharacter(0x07) // => true
 * isControlCharacter('é'.charCodeAt(0)) // => false
 * ```
 */
export function isControlCharacter(code: number): boolean {
  return code < 32 || code === 127
}

/**
 * Checks a path before it reaches git as one argument. No shell reads it, and every caller passes
 * it after `--` with {@link LITERAL_PATHSPECS}, so any character a file name holds is accepted.
 * A control character is refused: git cannot be handed NUL, and no real path holds the others.
 *
 * @param path - A file path as the caller will pass it to git
 * @param requiredMessage - The error for an empty path
 * @returns The path, unchanged
 *
 * @example Check a path
 * ```typescript
 * checkPath('app/[slug]/page.tsx', 'Path is required') // => 'app/[slug]/page.tsx'
 * checkPath('a\u0000b', 'Path is required') // throws: Invalid character in path at position 1: U+0000
 * ```
 */
export function checkPath(path: string, requiredMessage: string): string {
  if (!path || typeof path !== 'string') {
    throw createError(requiredMessage)
  }

  if (path.length > MAX_PATH_LENGTH) {
    throw createError(`Path exceeds maximum length of ${MAX_PATH_LENGTH}`)
  }

  for (let i = 0; i < path.length; i++) {
    const code = path.charCodeAt(i)
    if (isControlCharacter(code)) {
      throw createError(`Invalid character in path at position ${i}: U+${code.toString(16).toUpperCase().padStart(4, '0')}`)
    }
  }

  return path
}
