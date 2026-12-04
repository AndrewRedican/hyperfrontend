import type { BaseContext, ServiceRequest } from '../../service/contract'
import type { Authenticator, Principal, Reading } from '../types'

/** What a scripted authenticator does, each member with a default that makes it an explicit one which claims every request. */
export interface AuthenticatorScript {
  /** Whether it is ambient; `false` when omitted. */
  readonly ambient?: boolean
  /** Whether it reads the `Authorization` header; `false` when omitted. */
  readonly authorization?: boolean
  /** What `claims` returns, or a function of the request that returns it or throws; `true` when omitted. */
  readonly claims?: unknown
  /** What `read` resolves with, or a function of the request and the context that returns it or throws; a reading that identifies `callerOf()` when omitted. */
  readonly reading?: unknown
}

/** How often each function of a scripted authenticator ran. */
export interface AuthenticatorCalls {
  /** The calls of `claims`. */
  claims: number
  /** The calls of `read`. */
  read: number
}

/** An authenticator a spec scripts, which counts its calls. */
export interface ScriptedAuthenticator extends Authenticator {
  /** How often each function ran. */
  readonly calls: AuthenticatorCalls
}

/**
 * Builds a caller as an authenticator would: a plain object, not frozen, so a spec can tell whether a step froze a copy.
 *
 * @param kind - The kind of its credential; `key` when omitted.
 * @param overrides - Members that replace the sound ones.
 * @returns The principal.
 *
 * @example Building the caller a session stands for
 * ```typescript
 * callerOf('session') // { issuer: 'https://issuer.example', subject: 'u-1', tenant: 'acme', roles: ['reader'], credential: { kind: 'session', ... } }
 * ```
 */
export function callerOf(kind = 'key', overrides: Readonly<Record<string, unknown>> = {}): Principal {
  return {
    issuer: 'https://issuer.example',
    subject: 'u-1',
    tenant: 'acme',
    roles: ['reader'],
    credential: { kind, id: 'cred-1', scopes: null, via: null },
    ...overrides,
  } as Principal
}

/**
 * Builds an authenticator that does what a spec says and counts how often it was asked: the stand-in for the rules of a step that are about any authenticator,
 * where the real ones serve the rules about how two of them meet.
 *
 * @param name - The name the authenticator declares.
 * @param script - What it declares and returns.
 * @returns The authenticator, with its call counts.
 *
 * @example Scripting a cookie that reads as absent and asks to be cleared
 * ```typescript
 * const stale = scripted('stale', { ambient: true, reading: { outcome: 'absent', cookies: ['old=; Max-Age=0'] } })
 * ```
 */
export function scripted(name: string, script: AuthenticatorScript = {}): ScriptedAuthenticator {
  const calls: AuthenticatorCalls = { claims: 0, read: 0 }
  const reading =
    'reading' in script ? script.reading : { outcome: 'identified', principal: callerOf(script.ambient === true ? 'session' : 'key') }
  return {
    name,
    ambient: script.ambient ?? false,
    authorization: script.authorization ?? false,
    claims: (request: ServiceRequest) => {
      calls.claims += 1
      const { claims = true } = script
      return (typeof claims === 'function' ? claims(request) : claims) as boolean
    },
    read: (request: ServiceRequest, context: BaseContext) => {
      calls.read += 1
      return (typeof reading === 'function' ? reading(request, context) : reading) as Reading
    },
    calls,
  }
}
