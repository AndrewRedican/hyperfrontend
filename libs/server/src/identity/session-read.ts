import type { ServiceClock } from '../service/clock'
import type { ServiceRequest } from '../service/contract'
import type { Sealer } from './sealed'
import type { SessionSettings } from './session-options'
import type { SessionRevocation } from './session-revocation'
import type { IdentityContext, InvalidSession, SessionReading } from './types'
import { freeze } from '@hyperfrontend/immutable-api-utils/built-in-copy/object'
import { clearCookie, readCookie } from './cookies'
import { openSession } from './sealed'

/** What reading a session needs of the instance it belongs to. */
export interface SessionReader {
  /** The ring and the cookie's full name. */
  readonly sealer: Sealer
  /** The options the instance runs with now. */
  readonly settings: SessionSettings
  /** The clock a session's times are compared with. */
  readonly clock: ServiceClock
  /** What tells whether a session was revoked. */
  readonly revocation: SessionRevocation
}

// note: The reading of a request without the cookie, and the cookies of a reading that clears nothing.
const NONE: SessionReading = /*#__PURE__*/ freeze({ state: 'none' })
const NO_COOKIES: readonly string[] = /*#__PURE__*/ freeze([])

/**
 * Builds the reading of a cookie that is not accepted.
 *
 * @param reason - Why the cookie is not accepted.
 * @param cookies - The line that clears the cookie, or none.
 * @returns The frozen reading.
 */
function invalid(reason: InvalidSession['reason'], cookies: readonly string[]): SessionReading {
  return freeze({ state: 'invalid', reason, cookies })
}

/**
 * Reads the session off a request, in this order. No pair of the cookie's name is `none`; two or more are `invalid` as `duplicate`.
 * A value that is no sealed value of this instance's kind is `malformed`, one under a key the ring lacks `unknown-key`, one whose tag or MAC fails `unopenable`.
 * Then time, on the server's own clock and under the options it runs with now, so a lowered lifetime takes effect on cookies already out:
 * a session is accepted while the clock is below its own expiry, below its sign-in plus the absolute lifetime and below its last rotation plus the idle lifetime, else it is `expired`.
 * Then, with a store, revocation. What is left is `valid`, and due for rotation when the cookie is as old as the rotation age or was sealed under a key that is no longer the ring's first.
 * Every reading that is not accepted carries the line that clears the cookie, except `unknown-key`, which carries none:
 * another replica may hold the key, and a deploy with a mistyped ring must not clear every session it sees.
 *
 * @param reader - The instance's ring, settings, clock and revocation.
 * @param request - The request whose `cookie` header is read.
 * @param context - The context a store failure is reported through.
 * @returns The frozen reading. It rejects with 503 `identity-unavailable` when the store cannot be reached.
 *
 * @example Telling a stale cookie from a key another replica holds
 * ```typescript
 * await readSession(reader, requestWithExpiredCookie, context)
 * // => { state: 'invalid', reason: 'expired', cookies: ['__Host-session=; Path=/; Max-Age=0; HttpOnly; Secure; SameSite=Lax'] }
 * await readSession(reader, requestWithCookieOfANewerRing, context)
 * // => { state: 'invalid', reason: 'unknown-key', cookies: [] }
 * ```
 */
export async function readSession(reader: SessionReader, request: ServiceRequest, context: IdentityContext): Promise<SessionReading> {
  const { sealer, settings, clock, revocation } = reader
  const cookie = readCookie(request.headers.cookie, settings.shape.name)
  if (cookie.state === 'none') {
    return NONE
  }
  const cleared = freeze([clearCookie(settings.shape)])
  if (cookie.state !== 'found') {
    return invalid(cookie.state, cleared)
  }
  const opened = await openSession(sealer, settings.protection, cookie.value)
  if (opened.ok === false) {
    return invalid(opened.reason, opened.reason === 'unknown-key' ? NO_COOKIES : cleared)
  }
  const session = opened.payload
  const now = clock.now()
  if (now >= session.expiresAt || now >= session.createdAt + settings.absoluteMs || now >= session.rotatedAt + settings.idleMs) {
    return invalid('expired', cleared)
  }
  if (await revocation.isRevoked(session, context)) {
    return freeze({ state: 'revoked', cookies: cleared })
  }
  return freeze({ state: 'valid', session, due: now - session.rotatedAt >= settings.rotateAfterMs || opened.keyId !== sealer.keys.ids[0] })
}
