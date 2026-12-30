import { sqrt } from '@hyperfrontend/immutable-api-utils/built-in-copy/math'

/** How much further apart two fingers must spread before it counts as a pinch-out, ignoring small jitter. */
const PINCH_OUT_RATIO = 1.2

/** Callback function invoked when a gesture is detected. */
export type Callback = () => void

/**
 * Calls back when the user presses Escape or spreads two fingers at least 20% further apart,
 * the gestures that usually dismiss an overlay. Escape pressed to cancel text composition, as in
 * an input method editor, is ignored. The touch listeners are passive, so they never delay scrolling.
 *
 * @param callback - The function to execute when a gesture is detected (Escape key or pinch-out gesture)
 * @returns A cleanup function to remove all event listeners
 *
 * @example Detecting gestures for overlay
 * ```typescript
 * const closeOverlay = () => {
 *   overlay.style.display = 'none'
 * }
 *
 * // Listen for Escape key or pinch-out gesture
 * const cleanup = createGestureListener(closeOverlay)
 *
 * // Remove listeners when overlay is destroyed
 * cleanup()
 * ```
 */
export function createGestureListener(callback: Callback) {
  let initialDistance: number | null = null

  const handleKeyDown = (event: KeyboardEvent): void => {
    if (event.key === 'Escape' && !event.isComposing) {
      callback()
    }
  }

  const handleTouchStart = (event: TouchEvent): void => {
    if (event.touches.length >= 2) {
      const touch1 = event.touches[0]
      const touch2 = event.touches[1]
      initialDistance = getDistance(touch1, touch2)
    }
  }

  const handleTouchMove = (event: TouchEvent): void => {
    if (event.touches.length >= 2 && initialDistance !== null) {
      const touch1 = event.touches[0]
      const touch2 = event.touches[1]
      const currentDistance = getDistance(touch1, touch2)

      if (currentDistance >= initialDistance * PINCH_OUT_RATIO) {
        callback()
        initialDistance = null
      }
    }
  }

  // lint-disable-next-line typescript/no-unused-vars
  const handleTouchEnd = (_: TouchEvent): void => {
    initialDistance = null
  }

  const getDistance = (touch1: Touch, touch2: Touch): number => {
    const dx = touch1.clientX - touch2.clientX
    const dy = touch1.clientY - touch2.clientY
    return sqrt(dx * dx + dy * dy)
  }

  const passive = { passive: true }
  document.addEventListener('keydown', handleKeyDown)
  document.addEventListener('touchstart', handleTouchStart, passive)
  document.addEventListener('touchmove', handleTouchMove, passive)
  document.addEventListener('touchend', handleTouchEnd, passive)
  document.addEventListener('touchcancel', handleTouchEnd, passive)

  return () => {
    document.removeEventListener('keydown', handleKeyDown)
    document.removeEventListener('touchstart', handleTouchStart)
    document.removeEventListener('touchmove', handleTouchMove)
    document.removeEventListener('touchend', handleTouchEnd)
    document.removeEventListener('touchcancel', handleTouchEnd)
  }
}
