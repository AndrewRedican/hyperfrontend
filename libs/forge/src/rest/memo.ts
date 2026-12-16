/* lint-disable workspace/lib-require-jsdoc-example */

/**
 * Asks for something once and keeps the answer. A failure is not kept, so whoever asks next asks again.
 *
 * @param load - Asks for it.
 * @returns A function that answers what was kept, or asks.
 */
export function keptOnceKnown<T>(load: () => Promise<T>): () => Promise<T> {
  let held: Promise<T> | null = null
  return () => {
    if (held === null) {
      held = load()
      held.catch(() => {
        held = null
      })
    }
    return held
  }
}
