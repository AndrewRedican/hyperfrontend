import { createMap } from '@hyperfrontend/immutable-api-utils/built-in-copy/map'
import { createSet } from '@hyperfrontend/immutable-api-utils/built-in-copy/set'

/**
 * How many packages can wear a colour of their own at once.
 *
 * The categorical palette has eight hues that stay apart for every kind of
 * colour vision, and a ninth would be one of them again under another name.
 * A package chosen past the eighth is drawn in the neutral the unchosen wear,
 * and is told apart by its label.
 */
export const SLOT_COUNT = 8

/**
 * Give each chosen package a colour slot, keeping the slot of every package that already had one.
 *
 * A colour belongs to a package for as long as it stays chosen: taking another
 * package out, or adding one, never repaints the ones that remain. A newly
 * chosen package takes the lowest slot nobody holds.
 *
 * @param chosen - The chosen packages, in the order chosen
 * @param held - The slots as they stood before the choice changed
 * @returns Each chosen package's slot from 0, or null past {@link SLOT_COUNT}
 *
 * @example
 * ```typescript
 * assignSlots(['a', 'c'], new Map([['a', 0], ['b', 1], ['c', 2]])) // Map { 'a' => 0, 'c' => 2 }
 * ```
 */
export function assignSlots(chosen: readonly string[], held: ReadonlyMap<string, number | null>): Map<string, number | null> {
  const next = createMap<string, number | null>()
  const taken = createSet<number>()
  for (const name of chosen) {
    const slot = held.get(name)
    if (slot !== undefined && slot !== null && !taken.has(slot)) {
      next.set(name, slot)
      taken.add(slot)
    }
  }
  for (const name of chosen) {
    if (next.has(name)) continue
    let free: number | null = null
    for (let slot = 0; slot < SLOT_COUNT && free === null; slot += 1) if (!taken.has(slot)) free = slot
    next.set(name, free)
    if (free !== null) taken.add(free)
  }
  return next
}
