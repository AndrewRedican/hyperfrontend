import type { ShieldAnswer, ShieldCall } from '../connect'
import { stringify } from '@hyperfrontend/immutable-api-utils/built-in-copy/json'
import { promiseResolve } from '@hyperfrontend/immutable-api-utils/built-in-copy/promise'

/** One call the stand-in received. */
export interface ReceivedCall {
  /** The URL called. */
  readonly url: string
  /** What was sent with it. */
  readonly call: ShieldCall
}

/** What the stand-in answers one call with. */
export type Answering = (received: ReceivedCall) => Promise<ShieldAnswer>

/** A central shield a spec scripts: the transport a connection is given, and what it received. */
export interface CentralStandIn {
  /** Every call received, in order. */
  readonly calls: ReceivedCall[]
  /** The transport to hand a connection. */
  fetch(url: string, call: ShieldCall): Promise<ShieldAnswer>
  /**
   * Scripts the answer of the next call that has none scripted; unscripted calls get a 304 to a `GET` and a 202 to a `POST`.
   *
   * @param answering - What answers it.
   */
  next(answering: Answering): void
}

/**
 * Builds an answer.
 *
 * @param status - The status code.
 * @param body - The body as text.
 * @param headers - The headers, by lowercase name.
 * @returns An answer whose headers are read in any case.
 *
 * @example A refusal
 * ```typescript
 * central.next(async () => answer(503))
 * ```
 */
export function answer(status: number, body = '', headers: Readonly<Record<string, string>> = {}): ShieldAnswer {
  return { status, headers: { get: (name) => headers[name.toLowerCase()] ?? null }, text: async () => body }
}

/**
 * Builds a 200 answer that holds a list of exclusions.
 *
 * @param exclusions - The exclusions, as the shield serves them.
 * @param etag - The ETag, or none.
 * @returns A 200 answer whose body is a snapshot.
 *
 * @example A list with its ETag
 * ```typescript
 * central.next(async () => listAnswer([{ range: '198.51.100.1/32', since: 0, until: null, reasons: [] }], '"v7"'))
 * ```
 */
export function listAnswer(exclusions: readonly unknown[], etag?: string): ShieldAnswer {
  return answer(200, stringify({ schema: 1, exclusions }), etag === undefined ? {} : { etag })
}

/**
 * Builds a central shield a spec scripts.
 *
 * @returns A stand-in with no call received and nothing scripted.
 *
 * @example Connecting a shield to the stand-in
 * ```typescript
 * const central = centralStandIn()
 * const shield = connectShield({ origin, key, service: 'statistics' }, { fetch: central.fetch, clock: handClock() })
 * ```
 */
export function centralStandIn(): CentralStandIn {
  const calls: ReceivedCall[] = []
  const scripted: Answering[] = []
  return {
    calls,
    fetch: (url, call) => {
      const received = { url, call }
      calls.push(received)
      const answering = scripted.shift()
      if (answering !== undefined) {
        return answering(received)
      }
      return promiseResolve(call.method === 'GET' ? answer(304) : answer(202))
    },
    next: (answering) => {
      scripted.push(answering)
    },
  }
}
