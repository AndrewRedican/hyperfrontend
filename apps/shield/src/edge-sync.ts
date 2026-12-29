import type { Exclusion } from '@hyperfrontend/server/shield'
import type { EdgeFetch, EdgeOptions, EdgeOutcome } from './edge'
import { createError } from '@hyperfrontend/immutable-api-utils/built-in-copy/error'
import { createMap } from '@hyperfrontend/immutable-api-utils/built-in-copy/map'
import { floor } from '@hyperfrontend/immutable-api-utils/built-in-copy/math'
import { promiseAll } from '@hyperfrontend/immutable-api-utils/built-in-copy/promise'
import { parseRange } from '@hyperfrontend/server/shield'
import { pushEdge } from './edge'

/** What a sync of the edge is built from: what a push is, and the clock. */
export interface EdgeSyncOptions extends EdgeOptions {
  /** The clock, in milliseconds since the epoch. */
  readonly now: () => number
}

/**
 * Brings the edge up to date with the exclusions in force, once per turn.
 *
 * @param exclusions - The exclusions in force, newest first.
 * @param signal - Aborts the turn's calls.
 * @param annotate - Writes a name and a value on the line of the turn; nothing is written when left out.
 * @returns What it did for each service it asked about.
 * @throws {Error} After every service was tried, when one failed or was left for a later turn.
 */
export type EdgeSync = (
  exclusions: readonly Exclusion[],
  signal: AbortSignal,
  annotate?: (name: string, value: string) => void
) => Promise<EdgeOutcome[]>

// note: How long a service whose list has not changed goes unread: the longest a rule written or removed by hand stands unseen.
const RECONCILE_MS = 900000

// note: The window the platform counts a token's calls over.
const HOUR_MS = 3600000

// note: The most one service costs a turn: the read of its rules and the write that replaces them.
const CALLS_PER_SERVICE = 2

// note: How many services are asked about at once, so that a slow platform does not carry every target past the turn's deadline.
const AT_ONCE = 4

/**
 * Paces the pushes of the edge under the platform's hourly allowance of calls. A service is asked about only when the IPv4 exclusions
 * have changed since its rules were last brought to them, or when its rules were last read a quarter of an hour ago, so a turn in which
 * nothing changed calls nothing. Services are asked about four at a time. Each is counted as two calls against `callsPerHour`: the ones
 * the hour no longer covers are left for a later turn, and the ones that waited longest go first in the next, so none is starved. A
 * service that failed is tried again on the next turn. The line of a turn that left a service behind says which and why, as
 * `failed=` with what each push said and `deferred=` with the names the allowance did not cover.
 *
 * @param options - The settings, the token, the transport and the clock.
 * @returns The sync, which remembers what each service's rules say for as long as the process lives.
 *
 * @example Pushing on every turn of a schedule
 * ```typescript
 * const sync = createEdgeSync({ settings, token, fetch, now: Date.now })
 * await sync(exclusions, signal) // reads and writes every service
 * await sync(exclusions, signal) // => [], nothing changed
 * ```
 */
export function createEdgeSync(options: EdgeSyncOptions): EdgeSync {
  const { settings, now } = options
  const services = settings.targets.map((target) => ({ target, said: null as string | null, readAt: 0, triedAt: 0 }))
  let calls: number[] = []
  const fetch: EdgeFetch = (url, call) => {
    calls.push(now())
    return options.fetch(url, call)
  }
  return async (exclusions, signal, annotate = () => undefined) => {
    const at = now()
    const list = exclusions
      .map((exclusion) => parseRange(exclusion.range))
      .filter((range) => range?.family === 4)
      .map((range) => range?.text)
      .join(',')
    calls = calls.filter((time) => time > at - HOUR_MS)
    const due = services
      .filter((service) => service.said !== list || at - service.readAt >= RECONCILE_MS)
      // how: the service tried longest ago goes first, so the ones an hour's calls did not cover are not always the same
      .sort((one, other) => one.triedAt - other.triedAt)
    const covered = floor((settings.callsPerHour - calls.length) / CALLS_PER_SERVICE)
    const taken = due.slice(0, covered)
    const outcomes: EdgeOutcome[] = []
    const behind: string[] = []
    const line = createMap<string, string>()
    for (let start = 0; start < taken.length; start += AT_ONCE) {
      const pushed = await promiseAll(
        taken.slice(start, start + AT_ONCE).map(async (service) => {
          const notes: [name: string, value: string][] = []
          service.triedAt = at
          const push = { settings: { ...settings, targets: [service.target] }, token: options.token, fetch }
          const written = await pushEdge(push, exclusions, signal, (name, value) => void notes.push([name, value])).catch(() => null)
          return { service, written, notes }
        })
      )
      for (const { service, written, notes } of pushed) {
        if (written === null) {
          behind.push(service.target.name)
        } else {
          service.said = list
          service.readAt = at
          outcomes.push(...written)
        }
        // why: each push names its one service under `failed`, so those are joined; of any other name the last push's value stands
        for (const [name, value] of notes) {
          line.set(name, name === 'failed' && line.has(name) ? `${line.get(name)},${value}` : value)
        }
      }
    }
    const deferred = due.slice(covered).map((service) => service.target.name)
    if (deferred.length > 0) {
      line.set('deferred', deferred.join(','))
    }
    line.forEach((value, name) => annotate(name, value))
    if (behind.length + deferred.length > 0) {
      throw createError(`the edge rules of ${[...behind, ...deferred].join(', ')} are not up to date`)
    }
    return outcomes
  }
}
