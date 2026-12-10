/**
 * The jobs a GitHub Actions job needs, as the workflow hands them over: the `needs` context as
 * JSON, each job's result read as the contract's outcome.
 *
 * @module host/github/needs
 */

import type { HostJob } from '@hyperfrontend/forge'
import { parse } from '@hyperfrontend/immutable-api-utils/built-in-copy/json'
import { entries } from '@hyperfrontend/immutable-api-utils/built-in-copy/object'

/** One needed job of the context, as far as it is read. */
interface NeededJob {
  /** `success`, `failure`, `cancelled` or `skipped`. */
  readonly result?: unknown
}

/**
 * The needed jobs, from the context's JSON.
 *
 * @param text - The `needs` context as JSON, or undefined where the workflow handed none
 * @returns The jobs, each ended with its result as an outcome; null where the text is absent or is no such context
 */
export function neededJobs(text: string | undefined): readonly HostJob[] | null {
  if (text === undefined) return null
  let context: unknown
  try {
    context = parse(text)
  } catch {
    return null
  }
  if (typeof context !== 'object' || context === null) return null
  return entries(context as Readonly<Record<string, NeededJob>>).map(([name, job]) => {
    const result = job?.result
    const outcome = result === 'success' || result === 'cancelled' || result === 'skipped' ? result : 'failure'
    return { name, leg: null, state: 'ended', outcome }
  })
}
