import type { Exclusion, OffenceReport, Shield, ShieldAnswer, ShieldCall } from '@hyperfrontend/server/shield'
import { freeze } from '@hyperfrontend/immutable-api-utils/built-in-copy/object'
import { promiseResolve } from '@hyperfrontend/immutable-api-utils/built-in-copy/promise'
import { defineReasons } from '@hyperfrontend/server/shield'

/** How many times a shield was closed. */
export interface CloseCount {
  /** The count. */
  count: number
}

/** A call a central shield received. */
export interface CentralCall {
  /** Where it was sent. */
  readonly url: string
  /** What was sent. */
  readonly call: ShieldCall
}

/** A shield that excludes the addresses a spec names and records every offence and every close. */
export interface RecordingShield extends Shield {
  /** Every offence reported, in order. */
  readonly offences: OffenceReport[]
  /** How many times it was closed. */
  readonly closed: CloseCount
}

/**
 * Builds a shield that records what it is told.
 *
 * @param excluded - The addresses it answers an exclusion for.
 * @returns The shield, which keeps what it is told.
 *
 * @example A shield that excludes one address
 * ```typescript
 * const shield = recordingShield(['203.0.113.9'])
 * ```
 */
export function recordingShield(excluded: readonly string[] = []): RecordingShield {
  const offences: OffenceReport[] = []
  const closed = { count: 0 }
  return {
    service: 'spec',
    catalog: defineReasons(),
    offences,
    closed,
    find: (address) =>
      excluded.includes(address)
        ? (freeze({ range: `${address}/32`, reasons: [{ code: 'scan.wordpress' }], since: 0, until: null }) as unknown as Exclusion)
        : null,
    report: (offence) => {
      offences.push(offence)
    },
    close: () => {
      closed.count += 1
      return promiseResolve()
    },
  }
}

/** A central shield in the process, as its connection reaches it: every call it was sent. */
export interface CentralShield {
  /** Every call, with its URL. */
  readonly calls: CentralCall[]
  /** The transport a connection is given. */
  fetch(url: string, call: ShieldCall): Promise<ShieldAnswer>
}

/**
 * Builds a central shield that keeps every call and answers a list with "nothing changed" and every offence with "accepted".
 *
 * @returns The stand-in.
 *
 * @example A connection to it
 * ```typescript
 * const central = centralShield()
 * const options = { shieldConnection: { fetch: central.fetch } }
 * ```
 */
export function centralShield(): CentralShield {
  const calls: CentralCall[] = []
  return {
    calls,
    fetch: (url, call) => {
      calls.push({ url, call })
      return promiseResolve({ status: call.method === 'GET' ? 304 : 202, headers: { get: () => null }, text: () => promiseResolve('') })
    },
  }
}
