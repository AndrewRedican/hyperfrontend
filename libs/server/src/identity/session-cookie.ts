import type { BaseContext, ServiceRequest } from '../service/contract'
import type { Authenticator, Principal, Reading, Session, Sessions } from './types'
import { freeze } from '@hyperfrontend/immutable-api-utils/built-in-copy/object'
import { isHttpError } from '../service/http-error'
import { refuseOptions, unknownOptionProblems } from '../service/option-checks'
import { readCookie } from './cookies'
import { lookup } from './lookups'
import { readRoles } from './principal'

/** Looks up a caller's roles as they are now, or answers `null` to end the session. */
export type RolesRefresh = (session: Session, context: BaseContext) => readonly string[] | null | Promise<readonly string[] | null>

/** What the session authenticator is told. */
export interface SessionCookieOptions {
  /** What a due rotation does: `'keep'` renews with the roles the session holds; a function looks them up. Always written out. */
  readonly refresh: 'keep' | RolesRefresh
}

// note: The name of the one option, which is all an options object may hold.
const OPTIONS: readonly string[] = /*#__PURE__*/ freeze(['refresh'])

// note: The five methods of sessions, in the order their problems are listed.
const SESSIONS_METHODS: readonly string[] = /*#__PURE__*/ freeze(['read', 'issue', 'rotate', 'clear', 'revoke'])

/**
 * Lists what is wrong with the two arguments of the authenticator.
 *
 * @param sessions - What was handed in as the sessions.
 * @param options - What was handed in as the options.
 * @returns One line for a cookie name that is no text, one per method the sessions lack, one for options that are no object or a `refresh` that is neither `'keep'` nor a function, and one per member that is no option.
 */
function cookieProblems(sessions: unknown, options: unknown): string[] {
  const given = (typeof sessions === 'object' && sessions !== null ? sessions : {}) as Record<string, unknown>
  const told = typeof options === 'object' && options !== null ? (options as Record<string, unknown>) : null
  return [
    ...(typeof given['cookieName'] === 'string' && given['cookieName'] !== '' ? [] : ['"sessions.cookieName" must be a cookie name.']),
    ...SESSIONS_METHODS.filter((name) => typeof given[name] !== 'function').map((name) => `"sessions.${name}" must be a function.`),
    ...(told === null ? ['"options" must be an object.'] : []),
    ...(told === null || told['refresh'] === 'keep' || typeof told['refresh'] === 'function'
      ? []
      : ['"refresh" must be "keep" or a function.']),
    ...(told === null ? [] : unknownOptionProblems(told, OPTIONS)),
  ]
}

/**
 * Builds the caller a session stands for: the session's issuer, subject and tenant, the roles given, and a credential of kind `session` named by the session's id.
 *
 * @param session - The session a request carried.
 * @param roles - The roles the caller has now.
 * @returns The frozen principal.
 */
function callerOf(session: Session, roles: readonly string[]): Principal {
  const { id, issuer, subject, tenant } = session
  return freeze({ issuer, subject, tenant, roles, credential: freeze({ kind: 'session', id, scopes: null, via: null }) })
}

/**
 * Builds the authenticator for a session cookie. It is ambient, its name is `session`, and its credential is of kind `session`, which is what `ambientOrigin` holds to listed origins.
 * It claims a request whose `cookie` header has a pair of the sessions' cookie name. A cookie that is stale or cannot be opened is no credential at all:
 * the request goes on as if it had none, and the response clears the cookie, except one sealed under a key the ring lacks, which is left in the browser because another replica may hold the key.
 * A revoked session is refused 401 `session-revoked` and cleared. A session whose cookie is due is rotated on the way: `refresh` decides the roles the new cookie holds,
 * and how long a removed role survives is therefore written at the call: the rotation age when `refresh` looks roles up, the absolute lifetime when it is `'keep'`.
 * A `refresh` that answers `null` ends the session, and so does a rotation whose cookie would not fit: answering with the old roles would keep alive what `refresh` has just taken away.
 * A store or a lookup that cannot be reached is a 503 that leaves the cookie alone. Each outcome but a plain valid session is annotated under `session`.
 *
 * @param sessions - The sessions whose cookie is read: from `createSessions`, or any object of that shape.
 * @param options - What a due rotation does with the roles. Always written out.
 * @returns The frozen authenticator.
 * @throws {TypeError} `Invalid sessionCookie options:` and one line per problem, a member that is no option among them.
 *
 * @example Renewing a session with the roles the directory holds now
 * ```typescript
 * import { requireIdentity, sessionCookie } from '@hyperfrontend/server/identity'
 *
 * const signedIn = sessionCookie(sessions, {
 *   refresh: async (session) => (await directory.find(session.subject))?.roles ?? null,
 * })
 * const callers = requireIdentity([signedIn], { challenge: null })
 * // every five minutes of use the cookie is re-sealed with the roles of that moment; a caller the directory no longer knows is signed out
 * ```
 */
export function sessionCookie(sessions: Sessions, options: SessionCookieOptions): Authenticator {
  refuseOptions('sessionCookie', cookieProblems(sessions, options))
  const { cookieName } = sessions
  const { refresh } = options
  /**
   * Annotates why a session ends here and builds the reading that clears its cookie.
   *
   * @param context - The request's context.
   * @param note - What the request's event shows under `session`.
   * @param code - The failure code of a refusal, or `null` when the request goes on as if it carried no credential.
   * @returns The frozen reading.
   */
  const ended = (context: BaseContext, note: string, code: string | null): Reading => {
    context.annotate('session', note)
    const cookies = sessions.clear()
    return code === null ? freeze({ outcome: 'absent', cookies }) : freeze({ outcome: 'refused', status: 401, code, cookies })
  }
  /**
   * Rotates a session that is due.
   *
   * @param session - The session a request carried.
   * @param context - The request's context.
   * @returns The caller with the roles of now and the new cookie, or the reading that ends the session.
   */
  const rotated = async (session: Session, context: BaseContext): Promise<Reading> => {
    const roles =
      refresh === 'keep'
        ? session.roles
        : await lookup(
            'session-refresh-failed',
            context,
            () => refresh(session, context),
            (value) => (value === null ? null : readRoles(value))
          )
    if (roles === null) {
      return ended(context, 'ended', 'session-ended')
    }
    try {
      const { cookies } = await sessions.rotate(session, roles, context)
      context.annotate('session', 'rotated')
      return freeze({ outcome: 'identified', principal: callerOf(session, roles), cookies })
    } catch (error) {
      if (isHttpError(error) && error.code === 'session-expired') {
        // why: the absolute lifetime passed while the roles were looked up, so the cookie is as stale as one that arrived a moment later
        return ended(context, 'expired', null)
      }
      if (isHttpError(error) && error.code === 'session-too-large') {
        context.report('session-too-large', error)
        return ended(context, 'ended', 'session-ended')
      }
      throw error
    }
  }
  return freeze({
    name: 'session',
    ambient: true,
    authorization: false,
    claims: (request: ServiceRequest) => readCookie(request.headers.cookie, cookieName).state !== 'none',
    read: async (request: ServiceRequest, context: BaseContext): Promise<Reading> => {
      const reading = await sessions.read(request, context)
      if (reading.state === 'valid') {
        return reading.due
          ? rotated(reading.session, context)
          : freeze({ outcome: 'identified', principal: callerOf(reading.session, reading.session.roles) })
      }
      if (reading.state === 'revoked') {
        context.annotate('session', 'revoked')
        return freeze({ outcome: 'refused', status: 401, code: 'session-revoked', cookies: reading.cookies })
      }
      if (reading.state !== 'invalid') {
        return freeze({ outcome: 'absent' })
      }
      if (reading.reason === 'unknown-key') {
        context.annotate('session', 'unknown-key')
        // why: no clearing line, whatever the reading carries: another replica may hold the key
        return freeze({ outcome: 'absent' })
      }
      context.annotate('session', reading.reason === 'expired' ? 'expired' : 'invalid')
      return freeze({ outcome: 'absent', cookies: reading.cookies })
    },
  })
}
