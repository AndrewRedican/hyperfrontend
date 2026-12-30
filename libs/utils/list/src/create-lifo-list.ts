import { from } from '@hyperfrontend/immutable-api-utils/built-in-copy/array'
import { createError } from '@hyperfrontend/immutable-api-utils/built-in-copy/error'
import { freeze } from '@hyperfrontend/immutable-api-utils/built-in-copy/object'
import { createSet } from '@hyperfrontend/immutable-api-utils/built-in-copy/set'

/**
 * Reports whether a value is a non-primitive, the only kind of value these lists accept.
 *
 * @param value - The value a caller tried to push.
 * @returns True when the value is a non-null object or a function.
 */
const isNonPrimitive = (value: unknown): boolean => (typeof value === 'object' && value !== null) || typeof value === 'function'

/**
 * A LIFO (Last-In-First-Out) list interface.
 */
export interface LifoList<T extends object> {
  /** Adds an item to the top of the list. An item the list already holds is ignored and keeps its place. */
  push(item: T): void
  /** Removes and returns the last item in the list, or undefined when the list is empty */
  pull(): T | undefined
  /** Maps each item using the provided callback */
  map<U>(callback: (item: T) => U): U[]
  /** Iterates over each item in the list */
  forEach(callback: (item: T) => void): void
  /** Removes a specific item from the list */
  remove(item: T): boolean
  /** Checks if an item exists in the list */
  has(item: T): boolean
  /** Returns the number of items in the list */
  size(): number
  /** Removes all items from the list */
  clear(): void
}

/**
 * Creates a LIFO (Last-In-First-Out) list.
 *
 * @template T The type of elements in the list, must be an object.
 * @returns {LifoList<T>} A LIFO list with methods to manipulate and query the list.
 * @example Creating and using LIFO stack
 * ```typescript
 * interface HistoryEntry { url: string; timestamp: number }
 * const history = createLifoList<HistoryEntry>()
 *
 * history.push({ url: '/home', timestamp: 1 })
 * history.push({ url: '/about', timestamp: 2 })
 *
 * history.pull() // => { url: '/about', timestamp: 2 }
 * history.pull() // => { url: '/home', timestamp: 1 }
 * ```
 * @throws {Error} When the pushed item is a primitive rather than an object.
 */
export function createLifoList<T extends object>(): LifoList<T> {
  const list: Set<T> = createSet()
  // why: pull() pops this push order instead of copying the set; remove() leaves stale entries that pull() skips
  let order: T[] = []

  const push = (item: T): void => {
    if (!isNonPrimitive(item)) {
      throw createError('A lifo list only supports non-primitive values')
    }
    if (list.has(item)) {
      return
    }
    list.add(item)
    order.push(item)
  }

  const pull = (): T | undefined => {
    while (order.length > 0) {
      const item = order.pop() as T
      if (list.delete(item)) {
        return item
      }
    }
    return undefined
  }

  const map = <U>(callback: (item: T) => U): U[] => {
    return from(list).map(callback)
  }

  const forEach = (callback: (item: T) => void): void => {
    list.forEach(callback)
  }

  const remove = (item: T): boolean => {
    const removed = list.delete(item)
    if (removed && order.length > list.size * 2) {
      order = from(list)
    }
    return removed
  }

  const has = (item: T): boolean => list.has(item)

  const size = (): number => list.size

  const clear = (): void => {
    list.clear()
    order = []
  }

  const result: LifoList<T> = {
    push,
    pull,
    map,
    forEach,
    remove,
    has,
    size,
    clear,
  }

  return freeze(result)
}
