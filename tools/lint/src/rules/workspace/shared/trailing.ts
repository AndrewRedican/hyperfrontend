/**
 * Removes a run of characters from the end of a text by reading back from its end, so a long run
 * costs one pass where an unanchored regular expression would retry it from every position.
 *
 * @module rules/workspace/shared/trailing
 */

/**
 * A text with any run of the given characters at its end removed.
 *
 * @param text - The text to trim
 * @param characters - Each character that may be removed
 * @returns The text without them at its end
 * @example
 * withoutTrailing('Next steps:', ' :.') // 'Next steps'
 */
export function withoutTrailing(text: string, characters: string): string {
  let end = text.length
  while (end > 0 && characters.includes(text[end - 1] as string)) end -= 1
  return text.slice(0, end)
}
