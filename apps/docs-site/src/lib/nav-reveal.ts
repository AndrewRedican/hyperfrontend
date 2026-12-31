/**
 * Where a scrolling navigation column must move to show its active entry.
 *
 * @module lib/nav-reveal
 */

/** A vertical extent on screen, as `getBoundingClientRect` reports it. */
export interface VerticalSpan {
  /** Distance from the viewport's top edge to the span's top edge */
  top: number
  /** Distance from the viewport's top edge to the span's bottom edge */
  bottom: number
}

/**
 * How far a scrolling column must scroll to bring an entry into view.
 *
 * An entry already wholly visible stays where the reader left it, so moving
 * between pages that are both on screen never jolts the column. An entry
 * outside it, or cut by its edge, is brought to the middle, where the entries
 * around it are visible too and the reader sees where in the tree they are.
 *
 * @param container - The scrolling column's visible extent
 * @param target - The active entry's extent
 * @returns The change to the column's `scrollTop`; zero when the entry is already in view
 *
 * @example
 * ```typescript
 * revealOffset({ top: 0, bottom: 400 }, { top: 900, bottom: 940 }) // 720: the entry's middle lands on the column's middle
 * revealOffset({ top: 0, bottom: 400 }, { top: 100, bottom: 140 }) // 0
 * ```
 */
export function revealOffset(container: VerticalSpan, target: VerticalSpan): number {
  if (target.top >= container.top && target.bottom <= container.bottom) return 0
  const containerMiddle = (container.top + container.bottom) / 2
  const targetMiddle = (target.top + target.bottom) / 2
  return targetMiddle - containerMiddle
}

/**
 * Scroll a navigation column so its current page's entry is in view.
 *
 * Only the column moves. `scrollIntoView` would also scroll every scrolling
 * ancestor, the window among them, and a sticky sidebar's page would jump.
 * The move is instant: it happens as a page opens, before the reader has
 * looked at the column, so there is nothing to animate for them.
 *
 * @param container - The scrolling column
 * @param selector - Finds the active entry inside it
 */
export function revealActiveEntry(container: HTMLElement | null, selector = '[aria-current="page"]'): void {
  const target = container?.querySelector<HTMLElement>(selector)
  if (!container || !target) return
  const offset = revealOffset(container.getBoundingClientRect(), target.getBoundingClientRect())
  if (offset !== 0) container.scrollTop += offset
}
