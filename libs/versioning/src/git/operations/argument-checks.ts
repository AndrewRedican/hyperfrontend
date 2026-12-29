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
