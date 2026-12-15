import type { LineQuery, LineSource, LineStore, LineToStore, LineTrim, StoredLine } from './line-store'
import { createMap } from '@hyperfrontend/immutable-api-utils/built-in-copy/map'
import { freeze } from '@hyperfrontend/immutable-api-utils/built-in-copy/object'
import { refuse } from './built-in-support'
import { LATEST_MS, lineAppendProblem, lineQueryProblem, lineTrimProblem } from './line-store'

/**
 * Writes text as UTF-8 would give it back, which is what a file keeps: each half of a character that stands alone is a replacement character.
 *
 * @param text - The text as it was given.
 * @returns The same text when every character of it is whole.
 */
function wellFormed(text: string): string {
  return text.replace(/\p{Surrogate}/gu, '\ufffd')
}

/**
 * Builds a store of lines in the memory of this process: for specs, and for a service that accepts losing them at a restart.
 * Nothing bounds it but `trim`. It holds no timer and nothing to close.
 *
 * @returns The store, frozen.
 *
 * @example Keeping lines of two writers and asking for what failed
 * ```typescript
 * import { memoryLineStore } from '@hyperfrontend/server/store'
 *
 * const lines = memoryLineStore()
 * await lines.append('gateway', [{ at: 1765762800000, line: 'request method=GET route=runs status=502 outcome=sent ms=31' }])
 * await lines.append('statistics', [{ at: 1765762800004, line: 'started port=8080' }])
 * await lines.query({ contains: 'status=5', limit: 200 }) // the gateway's line
 * ```
 */
export function memoryLineStore(): LineStore {
  // how: kept in the order of their times, a line of one time behind those that arrived before it
  let held: readonly StoredLine[] = []
  const sources = (): readonly LineSource[] => {
    const counted = createMap<string, LineSource>()
    for (const { at, source } of held) {
      const { lines, oldest } = counted.get(source) ?? { lines: 0, oldest: at }
      counted.set(source, { source, lines: lines + 1, oldest, newest: at })
    }
    return [...counted.values()].sort((left, right) => (left.source < right.source ? -1 : 1))
  }
  return freeze({
    append: async (source: string, lines: readonly LineToStore[]) => {
      refuse(lineAppendProblem(source, lines))
      held = [...held, ...lines.map(({ at, line }) => freeze({ at, source, line: wellFormed(line) }))].sort(
        (left, right) => left.at - right.at
      )
    },
    query: async (query: LineQuery) => {
      refuse(lineQueryProblem(query))
      const { since = 0, until = LATEST_MS + 1, source, contains = '', limit } = query
      const sought = wellFormed(contains)
      return held
        .filter(
          (entry) =>
            entry.at >= since && entry.at < until && (source === undefined || entry.source === source) && entry.line.includes(sought)
        )
        .slice(-limit)
    },
    sources: async () => sources(),
    trim: async (trim: LineTrim) => {
      refuse(lineTrimProblem(trim))
      const before = held.length
      held = held.filter((entry) => entry.at >= trim.olderThan)
      if (held.length > trim.most) {
        const excess = createMap(sources().map(({ source, lines }) => [source, lines - trim.share] as const))
        held = held.filter(({ source }) => {
          const left = excess.get(source) as number
          excess.set(source, left - 1)
          return left <= 0
        })
      }
      return before - held.length
    },
  })
}
