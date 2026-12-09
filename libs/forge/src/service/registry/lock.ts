/* lint-disable workspace/lib-require-jsdoc-example */
import type { ServiceClock } from '@hyperfrontend/server'
import type { Release } from '../git/slots'
import { createMap } from '@hyperfrontend/immutable-api-utils/built-in-copy/map'
import { freeze } from '@hyperfrontend/immutable-api-utils/built-in-copy/object'
import { createPromise } from '@hyperfrontend/immutable-api-utils/built-in-copy/promise'

/** One write lock per repository id, in the process: a push, a mirror pull, maintenance's locked step and a deletion each hold it. */
export interface WriteLocks {
  /** Waits for a repository's lock up to `waitMs`, or until the signal aborts, and answers its release, or `null` when it did not come. */
  acquire(id: string, waitMs: number, signal: AbortSignal): Promise<Release | null>
  /** Takes a repository's lock when it is free, without waiting, or answers `null`. */
  tryAcquire(id: string): Release | null
}

/** The transfers in flight per repository, from the lookup to the close of the response, which a deletion reads. */
export interface TransferCounts {
  /** Counts a transfer of a repository until the release is called. */
  begin(id: string): Release
  /** The transfers of a repository in flight. */
  count(id: string): number
}

/**
 * Builds the write locks of an instance.
 *
 * @param clock - The timers of the waits.
 * @returns The locks, all free.
 */
export function createWriteLocks(clock: ServiceClock): WriteLocks {
  const held = createMap<string, (() => void)[]>()
  const releaser = (id: string): Release => {
    let released = false
    return () => {
      if (released) return
      released = true
      const waiters = held.get(id) as (() => void)[]
      const next = waiters.shift()
      if (next === undefined) held.delete(id)
      else next()
    }
  }
  return freeze({
    tryAcquire: (id: string) => {
      if (held.has(id)) return null
      held.set(id, [])
      return releaser(id)
    },
    acquire: (id: string, waitMs: number, signal: AbortSignal) => {
      const waiters = held.get(id)
      if (waiters === undefined) {
        held.set(id, [])
        return createPromise<Release | null>((resolve) => resolve(releaser(id)))
      }
      return createPromise<Release | null>((resolve) => {
        const stop = (): void => {
          clock.clearTimeout(timer)
          signal.removeEventListener('abort', stop)
          waiters.splice(waiters.indexOf(grant), 1)
          resolve(null)
        }
        const grant = (): void => {
          clock.clearTimeout(timer)
          signal.removeEventListener('abort', stop)
          resolve(releaser(id))
        }
        const timer = clock.setTimeout(stop, waitMs)
        waiters.push(grant)
        signal.addEventListener('abort', stop)
        if (signal.aborted) stop()
      })
    },
  })
}

/**
 * Builds the count of transfers in flight per repository.
 *
 * @returns The count, empty.
 */
export function createTransferCounts(): TransferCounts {
  const counts = createMap<string, number>()
  return freeze({
    begin: (id: string) => {
      counts.set(id, (counts.get(id) ?? 0) + 1)
      let released = false
      return () => {
        if (released) return
        released = true
        const left = (counts.get(id) as number) - 1
        if (left === 0) counts.delete(id)
        else counts.set(id, left)
      }
    },
    count: (id: string) => counts.get(id) ?? 0,
  })
}
