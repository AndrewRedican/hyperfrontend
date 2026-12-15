import { stringify } from '@hyperfrontend/immutable-api-utils/built-in-copy/json'
import { freeze } from '@hyperfrontend/immutable-api-utils/built-in-copy/object'

/** One line as it waits to be sent. */
export interface QueuedLine {
  /** The entry of the call's body: the JSON text of the line and its time. */
  readonly json: string
  /** How many bytes of a body the entry takes. */
  readonly bytes: number
}

/** The lines that wait to be sent, oldest first, within a bound of lines and one of bytes. */
export interface LineQueue {
  /**
   * Queues one line. Past a bound the oldest lines leave.
   *
   * @param at - When the line was written, in milliseconds since the epoch.
   * @param line - The text, no longer than `LONGEST_LINE`.
   * @returns `true` when a line had to leave.
   */
  add(at: number, line: string): boolean
  /**
   * Takes the oldest lines that fit one call.
   *
   * @returns The batch, which holds a line whenever the queue did.
   */
  take(): readonly QueuedLine[]
  /**
   * Puts a batch that was not delivered back ahead of everything queued since. Past a bound the oldest lines leave.
   *
   * @param batch - What `take` answered.
   * @returns `true` when a line had to leave.
   */
  giveBack(batch: readonly QueuedLine[]): boolean
  /**
   * Counts what waits.
   *
   * @returns The number of lines in the queue.
   */
  size(): number
}

/** The most lines one call carries. */
export const MOST_LINES = 500

/** The most bytes the body of one call takes. */
export const MOST_BYTES = 262144

/** The longest line that is sent, in UTF-16 units. A unit takes at most six bytes of JSON text, so a line this long always fits a call. */
export const LONGEST_LINE = 8192

// note: The most bytes of waiting lines, whatever their number: a store that is away costs a process this much memory and no more.
const MOST_PENDING_BYTES = 4194304

const HEAD = '{"schema":1,"lines":['
const TAIL = ']}'

/**
 * Writes the body of a call.
 *
 * @param batch - The lines of the call.
 * @returns The JSON text, at most `MOST_BYTES` long for a batch `take` answered.
 *
 * @example The body of two lines
 * ```typescript
 * queue.add(1765762800000, 'started port=8080')
 * batchBody(queue.take()) // '{"schema":1,"lines":[{"at":1765762800000,"line":"started port=8080"}]}'
 * ```
 */
export function batchBody(batch: readonly QueuedLine[]): string {
  return `${HEAD}${batch.map(({ json }) => json).join(',')}${TAIL}`
}

/**
 * Builds the queue of a shipper. When it is full the oldest lines leave, not the newest, so what a process wrote last, which is what
 * explains its end, is what it still holds when the store comes back.
 *
 * @param mostPending - The most lines that wait.
 * @returns An empty queue.
 *
 * @example A queue of two lines that is given a third
 * ```typescript
 * const queue = lineQueue(2)
 * queue.add(1, 'a') // false
 * queue.add(2, 'b') // false
 * queue.add(3, 'c') // true: 'a' left
 * ```
 */
export function lineQueue(mostPending: number): LineQueue {
  let waiting: QueuedLine[] = []
  let bytes = 0
  const shed = (): boolean => {
    let shedding = 0
    while (waiting.length - shedding > mostPending || bytes > MOST_PENDING_BYTES) {
      bytes -= waiting[shedding].bytes
      shedding += 1
    }
    waiting.splice(0, shedding)
    return shedding > 0
  }
  return freeze({
    add: (at: number, line: string) => {
      const json = stringify({ at, line })
      const entry = { json, bytes: Buffer.byteLength(json) }
      waiting.push(entry)
      bytes += entry.bytes
      return shed()
    },
    take: () => {
      // how: an entry is charged the comma that follows it, so the sum is never below what the body takes
      let room = MOST_BYTES - HEAD.length - TAIL.length
      let count = 0
      while (count < waiting.length && count < MOST_LINES && waiting[count].bytes + 1 <= room) {
        room -= waiting[count].bytes + 1
        bytes -= waiting[count].bytes
        count += 1
      }
      return waiting.splice(0, count)
    },
    giveBack: (batch: readonly QueuedLine[]) => {
      waiting = [...batch, ...waiting]
      bytes += batch.reduce((sum, entry) => sum + entry.bytes, 0)
      return shed()
    },
    size: () => waiting.length,
  })
}
