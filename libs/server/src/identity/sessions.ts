import type { ServiceRequest } from '../service/contract'
import type { Sealer } from './sealed'
import type { SessionsOptions } from './session-options'
import type {
  IdentityContext,
  IdentityDeps,
  IssuedSession,
  Session,
  SessionById,
  Sessions,
  SessionsOfCaller,
  SessionSubject,
} from './types'
import { createTypeError } from '@hyperfrontend/immutable-api-utils/built-in-copy/error'
import { floor, min } from '@hyperfrontend/immutable-api-utils/built-in-copy/math'
import { freeze } from '@hyperfrontend/immutable-api-utils/built-in-copy/object'
import { systemClock } from '../service/clock'
import { httpError } from '../service/http-error'
import { clearCookie, fitsCookie, writeCookie } from './cookies'
import { randomBytes, randomId } from './crypto'
import { checkSessionSubject } from './principal'
import { sealSession } from './sealed'
import { resolveSessionsOptions } from './session-options'
import { readSession } from './session-read'
import { createRevocation } from './session-revocation'

/**
 * Checks who a session is made for, and reports a subject that fails its check before refusing it.
 *
 * @param who - The value offered as the subject, which no compiler need have seen.
 * @param context - The context the fault is reported through.
 * @returns A new frozen subject.
 * @throws {HttpError} 500 `principal-invalid` for a subject with a member missing, of another type or outside its rule.
 */
function soundSubject(who: unknown, context: IdentityContext): SessionSubject {
  const subject = checkSessionSubject(who)
  if (subject === null) {
    context.report('principal-invalid', createTypeError('identity: the subject of a session failed its check'))
    throw httpError(500, 'principal-invalid')
  }
  return subject
}

/**
 * Builds sealed cookie sessions: a session lives in its cookie, encrypted or signed under a key ring, and nothing is kept on the server unless a store is given.
 * A session has an id that stays the same across rotation, an idle lifetime that every rotation renews and an absolute lifetime counted from sign-in, both on the server's own clock.
 * The cookie is `__Host-session` by default, with `Path=/`, `HttpOnly`, `Secure`, `SameSite=Lax` or `Strict` and a `Max-Age` that ends when the server would refuse it; it never has `Domain` or `Expires`.
 * A line longer than 4096 bytes is refused where it is made, with 500 `session-too-large`, since a browser would drop it without a word: a role list is bounded by the cookie.
 * `rotate` re-seals under the ring's first key; it does not retire the cookie it replaces, which stays good until its own idle expiry.
 * With a store, sessions are revocable one by one and caller by caller; a store that cannot be reached is a 503 and never a session accepted unasked.
 * A revocation is kept thirty days and one minute, counted on the store's clock: the longest absolute lifetime a session may have and a margin of one minute.
 * Replicas whose clocks disagree by more than that minute can let a session of the full thirty days outlive its revocation by the difference.
 * The ring belongs to one service: two services on one ring accept each other's sessions.
 *
 * @param options - The key ring, and the cookie's name, protection, `SameSite`, lifetimes, the development switch, the store and its key prefix.
 * @param deps - The clock and the source of random bytes; the system clock and the platform's generator when omitted.
 * @returns The frozen sessions.
 * @throws {TypeError} `Invalid createSessions options:` and one line per problem, a clock that does not give Unix time in milliseconds among them.
 *
 * @example Signing a caller in and reading the session back
 * ```typescript
 * import { defineEnvironment, required } from '@hyperfrontend/server/environment'
 * import { asKeyRing, createSessions } from '@hyperfrontend/server/identity'
 *
 * const environment = defineEnvironment({ auth: { SESSION_KEYS: required(asKeyRing()) } })
 * const sessions = createSessions({ keys: environment.load(process.env).auth.SESSION_KEYS })
 * const { cookies } = await sessions.issue({ issuer: 'https://issuer.example', subject: 'u-1', tenant: 'acme', roles: ['reader'] }, context)
 * // cookies: ['__Host-session=<sealed>; Path=/; Max-Age=3600; HttpOnly; Secure; SameSite=Lax']
 * const reading = await sessions.read(request, context)
 * // { state: 'valid', session, due: false } for a request that carries the cookie back within the hour
 * ```
 *
 * @example Revoking every session of a caller from a job outside a request
 * ```typescript
 * import { createSessions } from '@hyperfrontend/server/identity'
 *
 * const sessions = createSessions({ keys, store })
 * await sessions.revoke({ issuer: 'https://issuer.example', subject: 'u-1' }, { signal, annotate: () => undefined, report })
 * // every session of that caller issued before this line now reads as { state: 'revoked', cookies: [the clearing line] }
 * ```
 */
export function createSessions(options: SessionsOptions, deps?: IdentityDeps): Sessions {
  const clock = deps?.clock ?? systemClock
  const draw = deps?.randomBytes ?? randomBytes
  const settings = resolveSessionsOptions(options, clock)
  const { shape, idleMs, absoluteMs } = settings
  const sealer: Sealer = freeze({ keys: settings.keys, cookieName: shape.name, randomBytes: draw })
  const revocation = createRevocation(settings.store, settings.storePrefix, draw)
  const reader = freeze({ sealer, settings, clock, revocation })
  const cleared: readonly string[] = freeze([clearCookie(shape)])
  /**
   * Seals a session that was just made or renewed and writes the line that carries it.
   *
   * @param made - The session, without its expiry.
   * @param now - The instant it was made or renewed at.
   * @returns The session and its line.
   */
  const sealed = async (made: Omit<Session, 'expiresAt'>, now: number): Promise<IssuedSession> => {
    // note: the earlier of the idle expiry and the absolute one, which no rotation moves
    const session: Session = freeze({ ...made, expiresAt: min(now + idleMs, made.createdAt + absoluteMs) })
    const line = writeCookie(shape, await sealSession(sealer, settings.protection, session), session.expiresAt - now)
    if (!fitsCookie(line)) {
      throw httpError(500, 'session-too-large')
    }
    return freeze({ session, cookies: freeze([line]) })
  }
  return freeze({
    cookieName: shape.name,
    sameSite: shape.sameSite,
    revocable: revocation.revocable,
    read: (request: ServiceRequest, context: IdentityContext) => readSession(reader, request, context),
    issue: async (who: SessionSubject, context: IdentityContext): Promise<IssuedSession> => {
      const subject = soundSubject(who, context)
      const epoch = await revocation.epoch(subject, context)
      // why: a whole number of milliseconds, since a sealed time is an integer, whatever the clock's resolution
      const now = floor(clock.now())
      return sealed({ id: randomId(draw), ...subject, createdAt: now, rotatedAt: now, epoch }, now)
    },
    rotate: async (session: Session, roles: readonly string[], context: IdentityContext): Promise<IssuedSession> => {
      const { id, issuer, subject, tenant, createdAt, epoch } = session
      const now = floor(clock.now())
      if (now >= createdAt + absoluteMs) {
        throw httpError(401, 'session-expired')
      }
      return sealed({ id, ...soundSubject({ issuer, subject, tenant, roles }, context), createdAt, rotatedAt: now, epoch }, now)
    },
    clear: () => cleared,
    revoke: (target: SessionById | SessionsOfCaller, context: IdentityContext) => revocation.revoke(target, context),
  })
}
