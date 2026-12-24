import type { ServiceClock } from './clock'
import type { Lease } from './schedule-contract'
import type { CallBounds } from './schedule-wait'
import { floor } from '@hyperfrontend/immutable-api-utils/built-in-copy/math'
import { freeze } from '@hyperfrontend/immutable-api-utils/built-in-copy/object'
import { createPromise, promiseResolve } from '@hyperfrontend/immutable-api-utils/built-in-copy/promise'
import { duration } from './events'

/** What a lease holder is built with. */
export interface LeaseSetup {
  /** The lease the schedule was given. */
  readonly lease: Lease
  /** The schedule's name, which is the lease's. */
  readonly name: string
  /** How long the lease is taken for at each acquire and renew, in milliseconds. */
  readonly ttlMs: number
  /** The clock the renewals and the loss are timed on. */
  readonly clock: ServiceClock
  /** The bounds every call to the lease is made under. */
  readonly calls: CallBounds
  /**
   * Reports a call to the lease that rejected or ran out of time.
   *
   * @param code - `schedule-lease-acquire`, `schedule-lease-renew` or `schedule-lease-release`.
   * @param error - What the call failed with.
   */
  fail(code: string, error: unknown): void
  /** Called at the moment the lease is lost: a renewal answered `false`, or none succeeded before the lease ran out. */
  lost(): void
}

/** One schedule's hold on its lease: asking for it, renewing it, knowing when it is lost, giving it up. */
export interface LeaseHolder {
  /**
   * Asks for the lease. An answer of `true` starts the renewals and the timer at which the lease runs out, counted from the moment the call was sent.
   * A call that rejects or runs out of time is reported and counts as `false`.
   *
   * @returns A promise for whether this process holds the lease. It never rejects.
   */
  acquire(): Promise<boolean>
  /**
   * Tells whether this process holds the lease, as far as it knows.
   *
   * @returns `true` from an acquire that answered `true` until the lease is lost, released or forgotten.
   */
  held(): boolean
  /** Stops renewing and keeps the lease: what a turn's deadline does. The lease then runs out by itself unless it is acquired again or released. */
  rest(): void
  /** Tells the holder the schedule has ended: renewals stop, a loss is no longer noticed, and an acquire in flight that answers `true` later is answered with one release nobody waits for. */
  end(): void
  /** Lets go of the lease without telling it, for a turn that may still be running: the lease runs out by itself. */
  forget(): void
  /**
   * Gives the lease up when this process holds it, and does nothing when it does not. A call that rejects or runs out of time is reported and changes nothing.
   *
   * @returns A promise that resolves when the release has settled or run out of time. It never rejects.
   */
  release(): Promise<void>
}

/**
 * Stands in for a timer, a call or a wait that does not exist, so that cancelling one never needs a test.
 *
 * @returns No value: there is nothing to cancel.
 *
 * @example Holding a cancel function before any timer was set
 * ```typescript
 * let cancelRenewal: () => void = nothing
 * cancelRenewal() // does nothing
 * ```
 */
export const nothing = (): undefined => undefined

/**
 * Receives what an abandoned call rejected with and drops it.
 *
 * @returns Nothing; the handler exists only so that the rejection has one.
 */
const ignoreRejection = (): undefined => undefined

/** The holder of a schedule without a lease: it always holds, and asks nothing of anyone. Frozen. */
export const unleased: LeaseHolder = /*#__PURE__*/ freeze({
  acquire: () => promiseResolve(true),
  held: () => true,
  rest: nothing,
  end: nothing,
  forget: nothing,
  release: () => promiseResolve(),
})

/**
 * Builds the hold of one schedule on its lease. While the lease is held it is renewed every third of its time, each renewal counted from the answer
 * of the one before, so two are never in flight. The lease is good for its time from the moment the last successful acquire or renewal was sent:
 * a timer holds that moment, and when it fires the lease is lost. A renewal that answers `false` loses it at once; one that rejects is reported
 * and tried again at the cadence, since an outage is not a loss. After a loss nothing further is sent to the lease, a release included.
 *
 * @param setup - The lease, its name and time, the clock, the call bounds, and what is told of a failure and of a loss.
 * @returns The holder, frozen.
 *
 * @example Running work under a lease of thirty seconds
 * ```typescript
 * const holder = holdLease({ lease, name: 'backup', ttlMs: 30000, clock, calls, fail: reportFailure, lost: () => controller.abort() })
 * if (await holder.acquire()) {
 *   await backup(controller.signal) // renewed every ten seconds meanwhile
 *   await holder.release() // does nothing when the lease was lost on the way
 * }
 * ```
 */
export function holdLease(setup: LeaseSetup): LeaseHolder {
  const { lease, name, ttlMs, clock, calls, fail, lost } = setup
  const cadence = floor(ttlMs / 3)
  let isHeld = false
  let asked: Promise<boolean> | null = null
  let cancelRenewal: () => void = nothing
  let cancelExpiry: () => void = nothing
  let dropRenewal: () => void = nothing
  let dropAcquire: () => void = nothing

  // how: a timer is kept as the function that cancels it, so that nothing is ever cancelled by a handle the clock did not return
  const timer = (callback: () => void, ms: number): (() => void) => {
    const handle = clock.setTimeout(callback, ms)
    return () => clock.clearTimeout(handle)
  }

  const rest = (): void => {
    cancelRenewal()
    dropRenewal()
  }

  const quiet = (): void => {
    rest()
    cancelExpiry()
  }

  const lose = (): void => {
    quiet()
    isHeld = false
    lost()
  }

  const renew = (): void => {
    const sent = clock.now()
    dropRenewal = calls.call(
      () => lease.renew(name, ttlMs),
      (answer) => {
        if (answer.ok === false) {
          // why: a store that cannot answer is an outage and not a loss, so the turn goes on until the lease would have run out
          cancelRenewal = timer(renew, cadence)
          // how: the timer is set before the sink is told, so a sink that ends the schedule there finds it and cancels it
          fail('schedule-lease-renew', answer.error)
        } else if (answer.value === true) {
          keep(sent)
        } else {
          lose()
        }
      }
    )
  }

  const keep = (sent: number): void => {
    quiet()
    isHeld = true
    // how: the lease is good from the moment the call was sent, so what the answer took is taken off the time left
    cancelExpiry = timer(lose, ttlMs - duration(sent, clock.now()))
    cancelRenewal = timer(renew, cadence)
  }

  return freeze({
    acquire: (): Promise<boolean> =>
      createPromise<boolean>((resolve) => {
        const sent = clock.now()
        const answer = createPromise<boolean>((send) => send(lease.acquire(name, ttlMs)))
        asked = answer
        dropAcquire = calls.call(
          () => answer,
          (settled) => {
            asked = null
            if (settled.ok === true && settled.value === true) {
              keep(sent)
              resolve(true)
              return
            }
            if (settled.ok === false) {
              fail('schedule-lease-acquire', settled.error)
            }
            // why: a holder that asked again and was refused holds nothing, and what it held is another's now
            quiet()
            isHeld = false
            resolve(false)
          }
        )
      }),
    held: (): boolean => isHeld,
    rest,
    end: (): void => {
      quiet()
      dropAcquire()
      // why: a lease this process took after it stopped asking would keep every replica out until it ran out, and its late rejection must have a handler
      asked?.then((answer) => (answer === true ? lease.release(name) : undefined)).then(undefined, ignoreRejection)
    },
    forget: (): void => {
      isHeld = false
    },
    release: (): Promise<void> => {
      if (!isHeld) {
        return promiseResolve()
      }
      quiet()
      isHeld = false
      return createPromise<void>(
        (resolve) =>
          void calls.call(
            () => lease.release(name),
            (answer) => {
              if (answer.ok === false) {
                fail('schedule-lease-release', answer.error)
              }
              resolve()
            }
          )
      )
    },
  })
}
