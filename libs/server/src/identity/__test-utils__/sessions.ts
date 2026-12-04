import type { HandClock } from '../../service/__test-utils__/hand-clock'
import type { ServiceRequest } from '../../service/contract'
import type { SessionsOptions } from '../session-options'
import type { IssuedSession, Sessions, SessionSubject } from '../types'
import type { MemoryStore } from './memory-store'
import { freeze } from '@hyperfrontend/immutable-api-utils/built-in-copy/object'
import { handClock } from '../../service/__test-utils__/hand-clock'
import { createSessions } from '../sessions'
import { memoryStore } from './memory-store'
import { recordingContext, requestFor } from './requests'
import { ringOf } from './rings'

/** Options of a bench: those of sessions, each optional, with a switch in place of the store. */
export interface SessionBenchOptions extends Partial<Omit<SessionsOptions, 'store'>> {
  /** `true` hands the bench's memory store to the sessions, which makes them revocable. */
  readonly store?: boolean
}

/** Sessions on a hand clock, with the store they may have been given. */
export interface SessionBench {
  /** The clock the sessions and the store read. */
  readonly clock: HandClock
  /** The store, handed to the sessions only when the bench was built with `store: true`. */
  readonly store: MemoryStore
  /** The sessions under test. */
  readonly sessions: Sessions
  /** Issues a session and gives back the `cookie` header a browser would send it back in. */
  signIn(who?: SessionSubject): Promise<SignedIn>
}

/** A session that was issued, and the header that carries it back. */
export interface SignedIn extends IssuedSession {
  /** The `cookie` header of a request that carries the session: the name and the value of its line. */
  readonly cookie: string
}

/** The caller every session of a spec is made for unless the spec says otherwise. */
export const WHO: SessionSubject = freeze({
  issuer: 'https://issuer.example',
  subject: 'u-1',
  tenant: 'acme',
  roles: freeze(['reader']),
})

/**
 * Reads the pair a browser sends back for a `Set-Cookie` line: its name and its value, without the attributes.
 *
 * @param line - A complete `Set-Cookie` line.
 * @returns The text of a `cookie` header that carries the cookie.
 *
 * @example Sending an issued session back
 * ```typescript
 * requestFor('GET', '/', { cookie: cookiePair(issued.cookies[0]) })
 * ```
 */
export function cookiePair(line: string | undefined): string {
  return (line ?? '').split(';', 1)[0] as string
}

/**
 * Builds a request that carries a cookie header.
 *
 * @param cookie - The text of the `cookie` header; no header at all when omitted.
 * @param method - The request method; `GET` when omitted.
 * @returns The request, for the path `/reports`.
 *
 * @example Reading a session back
 * ```typescript
 * await sessions.read(carrying(signedIn.cookie), recordingContext())
 * ```
 */
export function carrying(cookie?: string, method = 'GET'): ServiceRequest {
  return requestFor(method, '/reports', cookie === undefined ? {} : { cookie })
}

/**
 * Builds sessions on a hand clock: the ring `k1` unless a ring is given, every other option as given.
 *
 * @param options - Options that replace the defaults. `store: true` hands the bench's memory store over.
 * @param clock - The clock to run on; a fresh hand clock when omitted, and a shared one for two instances behind one address.
 * @param store - The store to hold; a fresh memory store on the clock when omitted, and a shared one for two instances that revoke together.
 * @returns The sessions, their clock and their store.
 *
 * @example Two replicas that share a store
 * ```typescript
 * const first = sessionBench({ store: true })
 * const second = sessionBench({ store: true }, first.clock, first.store)
 * ```
 */
export function sessionBench(
  options: SessionBenchOptions = {},
  clock: HandClock = handClock(),
  store: MemoryStore = memoryStore(clock)
): SessionBench {
  const { store: withStore, ...rest } = options
  const sessions = createSessions({ keys: ringOf('k1'), ...rest, ...(withStore === true ? { store } : {}) }, { clock })
  return {
    clock,
    store,
    sessions,
    signIn: async (who: SessionSubject = WHO) => {
      const issued = await sessions.issue(who, recordingContext())
      return { ...issued, cookie: cookiePair(issued.cookies[0]) }
    },
  }
}
