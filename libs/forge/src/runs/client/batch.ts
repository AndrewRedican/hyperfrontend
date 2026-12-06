/* lint-disable workspace/lib-require-jsdoc-example */
import type { AttemptRef } from '../model'
import type { RunStateWrite } from './types'
import { createTextEncoder } from '@hyperfrontend/immutable-api-utils/built-in-copy/encoding'
import { stringify } from '@hyperfrontend/immutable-api-utils/built-in-copy/json'
import { RUN_BOUNDS } from '../bounds'

/** One thing given to the writer, waiting in its lane until a request carries it. */
export interface Item {
  /** Which write it belongs to. */
  readonly write: RunStateWrite
  /** The attempt it is for. */
  readonly ref: AttemptRef
  /** The leg or the phase it is of, or null. */
  readonly name: string | null
  /** The document it carries: for task reports, one report. */
  readonly document: unknown
  /** Whether it carries an end. */
  readonly ends: boolean
  /** What must be answered before it is sent. */
  readonly after: readonly Promise<void>[]
  /** Settles once it was delivered or given up. */
  readonly done: Promise<void>
  /** Settles `done`. */
  readonly finish: () => void
}

// note: The bytes of `{"schema":1,"tasks":[]}`, the envelope every write of task reports carries.
const ENVELOPE_BYTES = 23

/**
 * Takes the items the next request of a lane carries off its front: the first alone, or, where it is a task report, it and the task
 * reports behind it, up to as many and as heavy as one write of them may be. One report heavier than a write is taken alone.
 *
 * @param items - The lane's items, in the order given; at least one. The items taken are removed.
 * @returns The items taken.
 */
export function takeBatch(items: Item[]): Item[] {
  const [first] = items as [Item, ...Item[]]
  if (first.write !== 'tasks') {
    return items.splice(0, 1)
  }
  const encoder = createTextEncoder()
  let count = 1
  let bytes = ENVELOPE_BYTES + encoder.encode(stringify(first.document)).length
  for (; count < items.length && count < RUN_BOUNDS.taskReports; count++) {
    const next = items[count] as Item
    // why: one byte more for the comma that parts the report from the one before it
    const size = encoder.encode(stringify(next.document)).length + 1
    if (next.write !== 'tasks' || bytes + size > RUN_BOUNDS.taskReportsBytes) {
      break
    }
    bytes += size
  }
  return items.splice(0, count)
}
