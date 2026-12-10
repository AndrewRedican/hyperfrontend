/* lint-disable workspace/lib-require-jsdoc-example */
import type { ServiceClock } from '@hyperfrontend/server'
import { createMap } from '@hyperfrontend/immutable-api-utils/built-in-copy/map'
import { freeze } from '@hyperfrontend/immutable-api-utils/built-in-copy/object'
import { createPromise } from '@hyperfrontend/immutable-api-utils/built-in-copy/promise'

/** Gives a slot back; a second call does nothing. */
export type Release = () => void

/** A pool of Git children: a counting semaphore in the process, one slot of which an anonymous caller never takes. */
export interface Pool {
  /** Waits for a slot up to `waitMs`, or until the signal aborts, and answers its release, or `null` when none came. */
  acquire(anonymous: boolean, waitMs: number, signal: AbortSignal): Promise<Release | null>
  /** The slots taken now. */
  inUse(): number
}

/** One transfer in flight per anonymous address is counted, at most two at once. */
export interface AddressTransfers {
  /** Counts a transfer of an address, or answers `null` when it already has two in flight. */
  take(address: string): Release | null
}

/** A caller waiting for a slot. */
interface Waiter {
  /** Whether the caller presented no credential. */
  readonly anonymous: boolean
  /** Hands the waiter its slot. */
  readonly grant: () => void
}

// note: The transfers one anonymous address may have in flight at once.
const TRANSFERS_PER_ADDRESS = 2

/**
 * Builds a pool of slots. An anonymous caller may take at most all but one, so one is always free to a credential; waiters are served in
 * the order they came, each when it may take a slot.
 *
 * @param size - The slots, at least 2.
 * @param clock - The timers of the waits.
 * @returns The pool, empty.
 */
export function createPool(size: number, clock: ServiceClock): Pool {
  let taken = 0
  const waiters: Waiter[] = []
  const fits = (anonymous: boolean): boolean => taken < (anonymous ? size - 1 : size)
  const releaser = (): Release => {
    let released = false
    return () => {
      if (released) return
      released = true
      taken -= 1
      const next = waiters.findIndex((waiter) => fits(waiter.anonymous))
      if (next !== -1) (waiters.splice(next, 1)[0] as Waiter).grant()
    }
  }
  return freeze({
    inUse: () => taken,
    acquire: (anonymous: boolean, waitMs: number, signal: AbortSignal) => {
      if (fits(anonymous)) {
        taken += 1
        return createPromise<Release | null>((resolve) => resolve(releaser()))
      }
      return createPromise<Release | null>((resolve) => {
        const stop = (): void => {
          clock.clearTimeout(timer)
          signal.removeEventListener('abort', stop)
          waiters.splice(waiters.indexOf(waiter), 1)
          resolve(null)
        }
        const waiter: Waiter = {
          anonymous,
          grant: () => {
            clock.clearTimeout(timer)
            signal.removeEventListener('abort', stop)
            taken += 1
            resolve(releaser())
          },
        }
        const timer = clock.setTimeout(stop, waitMs)
        waiters.push(waiter)
        signal.addEventListener('abort', stop)
        if (signal.aborted) stop()
      })
    },
  })
}

/**
 * Builds the count of anonymous transfers per address.
 *
 * @returns The count.
 */
export function createAddressTransfers(): AddressTransfers {
  const counts = createMap<string, number>()
  return freeze({
    take: (address: string) => {
      const count = counts.get(address) ?? 0
      if (count >= TRANSFERS_PER_ADDRESS) return null
      counts.set(address, count + 1)
      let released = false
      return () => {
        if (released) return
        released = true
        const left = (counts.get(address) as number) - 1
        if (left === 0) counts.delete(address)
        else counts.set(address, left)
      }
    },
  })
}
