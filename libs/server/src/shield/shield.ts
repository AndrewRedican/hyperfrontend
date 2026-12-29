import type { Exclusion, ExclusionCause } from './exclusions'
import type { ReasonCatalog } from './reasons'
import { dateNow } from '@hyperfrontend/immutable-api-utils/built-in-copy/date'
import { createMap } from '@hyperfrontend/immutable-api-utils/built-in-copy/map'
import { min } from '@hyperfrontend/immutable-api-utils/built-in-copy/math'
import { freeze } from '@hyperfrontend/immutable-api-utils/built-in-copy/object'
import { promiseResolve } from '@hyperfrontend/immutable-api-utils/built-in-copy/promise'
import { isPublicAddress, subjectRange } from './address'
import { keepableText } from './exclusions'
import { exclusionUntil } from './reasons'

/** What a step saw of an offence, which the shield records against the client. */
export interface OffenceReport {
  /** The client's address as the listener read it. */
  readonly address: string
  /** The reason code. */
  readonly code: string
  /** The request method. */
  readonly method: string
  /** The canonical path. */
  readonly path: string
}

/** What a service's steps ask of the exclusions, wherever they are kept. */
export interface Shield {
  /** The name the service reports offences under. */
  readonly service: string
  /** The reasons the shield knows. */
  readonly catalog: ReasonCatalog
  /**
   * Finds the exclusion in force that holds an address.
   *
   * @param address - The client's address.
   * @returns The exclusion, or `null`.
   */
  find(address: string): Exclusion | null
  /**
   * Records an offence. It never throws and never waits: an offence whose code is no exclusion's, or whose address is not public, is ignored.
   *
   * @param offence - What was seen.
   */
  report(offence: OffenceReport): void
  /**
   * Stops whatever the shield runs and sends what it holds unsent.
   *
   * @returns A promise that settles once it has stopped; it never rejects.
   */
  close(): Promise<void>
}

/** The exclusions a process decides itself, from the offences its own steps see. */
export interface LocalExclusions {
  /**
   * Finds the exclusion in force that holds an address.
   *
   * @param address - The client's address.
   * @returns The exclusion, or `null`.
   */
  find(address: string): Exclusion | null
  /**
   * Excludes the client of an offence by the policy, held for at most the hold. A reason that takes repeated offences is recorded but excludes nothing here.
   *
   * @param offence - What was seen.
   * @returns The cause to send on, or `null` when the offence is no exclusion's or its address is not public.
   */
  add(offence: OffenceReport): ExclusionCause | null
  /**
   * Lets go of the process's own exclusion of an address, once the central shield has decided on it.
   *
   * @param address - The client's address.
   */
  release(address: string): void
}

/** What local exclusions are built from. */
export interface LocalExclusionOptions {
  /** The name of the service, written into the evidence. */
  readonly service: string
  /** The reasons, for each code's certainty and window. */
  readonly catalog: ReasonCatalog
  /** The clock, in milliseconds since the epoch. */
  readonly now: () => number
  /** The longest an exclusion is held here, in milliseconds, or `null` for as long as the policy says. */
  readonly holdMs: number | null
  /** Tells whether an address may be the operator's own: a range the operator runs, or one its own traffic may come from, holds it. */
  readonly kin: (address: string) => boolean
}

// note: The most exclusions one process holds itself; past it an offence is still reported but no longer held here.
const MOST_HELD = 10000

/**
 * Builds the exclusions a process decides itself.
 *
 * @param options - The service, the reasons, the clock, the hold and the kin test.
 * @returns The process's own exclusions, empty at first.
 *
 * @example Holding a scanner's exclusion for ten minutes
 * ```typescript
 * const local = createLocalExclusions({ service: 'hello', catalog: defineReasons(), now: Date.now, holdMs: 600000, kin: () => false })
 * local.add({ address: '203.0.113.7', code: 'scan.php', method: 'GET', path: '/index.php' })
 * local.find('203.0.113.7')?.until // => ten minutes from now
 * ```
 */
export function createLocalExclusions(options: LocalExclusionOptions): LocalExclusions {
  const held = createMap<string, Exclusion>()
  const inForce = (exclusion: Exclusion | undefined, at: number): Exclusion | null =>
    exclusion !== undefined && (exclusion.until === null || exclusion.until > at) ? exclusion : null
  const purge = (at: number): void => {
    for (const [range, exclusion] of held) {
      if (inForce(exclusion, at) === null) {
        held.delete(range)
      }
    }
  }
  return freeze({
    find: (address: string): Exclusion | null => {
      const subject = subjectRange(address)
      return subject === null ? null : inForce(held.get(subject.text), options.now())
    },
    release: (address: string): void => {
      const subject = subjectRange(address)
      if (subject !== null) {
        held.delete(subject.text)
      }
    },
    add: (offence: OffenceReport): ExclusionCause | null => {
      const reason = options.catalog.find(offence.code)
      const subject = subjectRange(offence.address)
      if (reason?.kind !== 'exclude' || subject === null || !isPublicAddress(offence.address)) {
        return null
      }
      const at = options.now()
      const cause: ExclusionCause = freeze({
        code: reason.code,
        at,
        evidence: freeze({ method: keepableText(offence.method, 16), path: keepableText(offence.path, 200), service: options.service }),
        note: null,
      })
      // why: a reason that takes repeated offences is counted by the central shield, which sees every service's; one process decides only on the first
      if (reason.after !== null) {
        return cause
      }
      const standing = inForce(held.get(subject.text), at)
      if (standing === null && held.size >= MOST_HELD) {
        purge(at)
      }
      if (standing === null && held.size >= MOST_HELD) {
        return cause
      }
      const decided = exclusionUntil(reason, options.kin(offence.address), standing, at)
      const until = options.holdMs === null ? decided : min(decided ?? at + options.holdMs, at + options.holdMs)
      held.set(
        subject.text,
        freeze({
          range: subject.text,
          reasons: freeze([...(standing?.reasons ?? []).filter((kept) => kept.code !== cause.code), cause]),
          since: standing?.since ?? at,
          until,
        })
      )
      return cause
    },
  })
}

/** What a shield with no central is built from. */
export interface LocalShieldOptions {
  /** The name of the service, written into the evidence. */
  readonly service: string
  /** The reasons, the built-in ones and the service's own. */
  readonly catalog: ReasonCatalog
  /** Tells whether an address may be the operator's own, held by a range the operator runs; none is when omitted. */
  readonly kin?: (address: string) => boolean
}

/** Injectable boundaries of a local shield. */
export interface LocalShieldDeps {
  /** The clock, in milliseconds since the epoch; `Date.now` when omitted. */
  readonly now?: () => number
}

/**
 * A shield with no central: the process excludes, by the policy, the clients its own steps catch, for as long as it runs. For local
 * development, for specs, and for a service deployed without a shield to connect to.
 *
 * @param options - The service's name, the reasons and, optionally, the kin test.
 * @param deps - The clock.
 * @returns A shield that keeps its exclusions in the process.
 *
 * @example A service on its own
 * ```typescript
 * const shield = localShield({ service: 'hello', catalog: defineReasons() })
 * shield.report({ address: '203.0.113.7', code: 'scan.wordpress', method: 'GET', path: '/wp-login.php' })
 * shield.find('203.0.113.7')?.until // => null: excluded until the process ends
 * ```
 */
export function localShield(options: LocalShieldOptions, deps?: LocalShieldDeps): Shield {
  const local = createLocalExclusions({
    service: options.service,
    catalog: options.catalog,
    now: deps?.now ?? dateNow,
    holdMs: null,
    kin: options.kin ?? (() => false),
  })
  return freeze({
    service: options.service,
    catalog: options.catalog,
    find: local.find,
    report: (offence: OffenceReport): void => {
      local.add(offence)
    },
    close: () => promiseResolve(),
  })
}
