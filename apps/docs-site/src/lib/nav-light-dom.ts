/** Class of every header control that carries the pointer light. */
export const NAV_LIGHT_CLASS = 'nav-light'

/**
 * Light the header's controls from wherever the pointer is over them.
 *
 * The same idea as the light on a code block, scaled down to a word: one
 * listener for the whole document, and what it writes is where the pointer
 * is inside the control it is over, as two lengths. The stylesheet draws the
 * wash there and clips it to the control, so each link is lit only inside its
 * own area. A control the pointer is not over keeps its last position, which
 * is never seen, because its wash is faded out.
 *
 * Nothing attaches on a coarse pointer, which has no hover to carry a light
 * with, or for a visitor who has asked for less motion; the stylesheet then
 * centres the wash, so hover and keyboard focus still light the control, it
 * just does not follow anything.
 *
 * @returns A function that removes the listener
 * @example Lighting the header for as long as it is mounted
 * ```ts
 * useEffect(() => attachNavLight(), [])
 * ```
 */
export function attachNavLight(): () => void {
  if (!window.matchMedia('(pointer: fine)').matches || window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
    return () => undefined
  }
  let pending = 0
  const onMove = (event: PointerEvent): void => {
    if (pending !== 0) return
    const { clientX, clientY, target } = event
    pending = window.requestAnimationFrame(() => {
      pending = 0
      const control = target instanceof Element ? target.closest<HTMLElement>(`.${NAV_LIGHT_CLASS}`) : null
      if (control === null) return
      const box = control.getBoundingClientRect()
      control.style.setProperty('--nav-x', `${(clientX - box.left).toFixed(1)}px`)
      control.style.setProperty('--nav-y', `${(clientY - box.top).toFixed(1)}px`)
    })
  }
  document.addEventListener('pointermove', onMove, { passive: true })
  return () => {
    document.removeEventListener('pointermove', onMove)
    if (pending !== 0) window.cancelAnimationFrame(pending)
  }
}
