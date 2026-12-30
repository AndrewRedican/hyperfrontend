/** Page coordinates for click position. */
interface ClickPageCoordinates {
  /** X coordinate on the page. */
  pageX: number
  /** Y coordinate on the page. */
  pageY: number
}

/** Extended MouseEvent with guaranteed pageX and pageY coordinates. */
export type TMouseEvent = MouseEvent & ClickPageCoordinates

/**
 * Simulates a mouse press at the specified page coordinates.
 * Dispatches a bubbling, synthetic `mousedown` `MouseEvent` on the element under that point,
 * or on the document when nothing is there or the environment cannot hit-test, as jsdom cannot.
 * Its `pageX` and `pageY` are the coordinates given, so click-outside handlers see a real target.
 *
 * @param x - The horizontal page coordinate, in CSS pixels from the document's left edge
 * @param y - The vertical page coordinate, in CSS pixels from the document's top edge
 *
 * @example Simulating click at coordinates
 * ```typescript
 * // Test that a click outside a modal closes it
 * document.addEventListener('mousedown', (event) => {
 *   if (!modalElement.contains(event.target as Node)) {
 *     closeModal()
 *   }
 * })
 *
 * clickAtPosition(0, 0) // Simulate click at top-left corner
 * expect(modalElement).not.toBeVisible()
 * ```
 */
export function clickAtPosition(x: number, y: number): void {
  const clientX = x - window.scrollX
  const clientY = y - window.scrollY
  const target: EventTarget = document.elementFromPoint?.(clientX, clientY) ?? document
  target.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true, composed: true, clientX, clientY }))
}
