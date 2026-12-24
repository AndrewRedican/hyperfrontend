import type { ClockDeps, ServiceClock } from '../service/clock'
import type { BaseContext, ServiceRequest } from '../service/contract'
import type { Authenticator, Reading } from './types'
import { isFinite } from '@hyperfrontend/immutable-api-utils/built-in-copy/number'
import { freeze } from '@hyperfrontend/immutable-api-utils/built-in-copy/object'
import { systemClock } from '../service/clock'
import { checkOptions } from '../service/option-checks'
import { readAuthorization } from './authorization-header'
import { sha256 } from './crypto'
import { decodeUtf8, fromBase64 } from './encoding'
import { lookup } from './lookups'
import { clockProblems } from './options'
import { isToken, readRoles, readScopes } from './principal'

/** What a registry keeps about one token. It never keeps the token: a record is found by the token's digest. */
export interface RegistryRecord {
  /** The record's id: the credential's id. 1 to 128 visible ASCII characters. */
  readonly id: string
  /** The issuer of the person who made the token. */
  readonly issuer: string
  /** That person's subject. */
  readonly subject: string
  /** What the token is narrowed to; `null` narrows nothing and is written out. */
  readonly scopes: readonly string[] | null
  /** Unix milliseconds after which the token is refused, or `null` for none. Written out. */
  readonly expiresAt: number | null
}

/** Who the maker of a token is to the service now. */
export interface RegistryOwner {
  /** The tenant that person acts in. */
  readonly tenant: string
  /** That person's roles, as they are now. */
  readonly roles: readonly string[]
}

/** The two lookups a registry owns. The tier keeps no token. */
export interface TokenRegistry {
  /** The record stored under the lower-case hexadecimal SHA-256 of a token's text, or `null`. */
  find(digest: string, context: BaseContext): RegistryRecord | null | Promise<RegistryRecord | null>
  /** The tenant and roles, as they are now, of the person who made the token, or `null` when that person is gone. It is handed the record as the tier read it: a frozen copy of the five members. */
  resolve(record: RegistryRecord, context: BaseContext): RegistryOwner | null | Promise<RegistryOwner | null>
}

/** What the registry-token authenticator is told. */
export interface RegistryTokenOptions {
  /** How the token arrives: as the password of `Authorization: Basic`, or as `Authorization: Bearer`. */
  readonly scheme: 'Basic' | 'Bearer'
  /** What every token of this registry starts with: `[a-z][a-z0-9]{1,14}_`. */
  readonly prefix: string
}

// note: The names of the options, which are all an options object may hold.
const OPTIONS: readonly string[] = /*#__PURE__*/ freeze(['scheme', 'prefix'])

// note: What a registry's tokens start with, and what follows it: 20 to 200 characters of the base64url alphabet, never a dot, so a token is never taken for a signed one.
const PREFIX = /^[a-z][a-z0-9]{1,14}_$/
const TOKEN_REST = /^[A-Za-z0-9_-]{20,200}$/

// note: The bounds of a record's and an owner's strings, which are the bounds of the principal they become.
const LONGEST_ID = 128
const LONGEST_NAME = 255
const LONGEST_TENANT = 128

// note: The code a throw of either lookup is reported under.
const LOOKUP_FAILED = 'registry-lookup-failed'

/**
 * Builds a refusal.
 *
 * @param status - 401 for a token that is wrong, 403 for one that must not be used this way.
 * @param code - The failure code.
 * @returns The frozen reading.
 */
function refused(status: 401 | 403, code: string): Reading {
  return freeze({ outcome: 'refused', status, code })
}

/**
 * Runs a reading of a value the service's own code returned, which may meet a member that throws, and counts the throw as a value of the wrong shape.
 *
 * @param read - Reads the value.
 * @returns What the reading gave, or `undefined` when it threw.
 */
function guarded<Value>(read: () => Value | undefined): Value | undefined {
  try {
    return read()
  } catch {
    // why: a value that cannot be read has no shape, and its error could quote what it holds
    return undefined
  }
}

/**
 * Checks what `find` returned.
 *
 * @param value - What the registry gave.
 * @returns `null`, a frozen copy of the record's five members, or `undefined` for another shape.
 */
function readRecord(value: unknown): RegistryRecord | null | undefined {
  return value === null
    ? null
    : guarded(() => {
        const { id, issuer, subject, scopes, expiresAt } = value as Record<string, unknown>
        const narrowed = readScopes(scopes)
        return isToken(id, LONGEST_ID) &&
          isToken(issuer, LONGEST_NAME) &&
          isToken(subject, LONGEST_NAME) &&
          narrowed !== undefined &&
          (expiresAt === null || isFinite(expiresAt))
          ? freeze({ id, issuer, subject, scopes: narrowed, expiresAt: expiresAt as number | null })
          : undefined
      })
}

/**
 * Checks what `resolve` returned.
 *
 * @param value - What the registry gave.
 * @returns `null`, a frozen copy of the tenant and the roles, or `undefined` for another shape.
 */
function readOwner(value: unknown): RegistryOwner | null | undefined {
  return value === null
    ? null
    : guarded(() => {
        const { tenant, roles } = value as Record<string, unknown>
        const names = readRoles(roles)
        return isToken(tenant, LONGEST_TENANT) && names !== undefined ? freeze({ tenant, roles: names }) : undefined
      })
}

/**
 * Takes what may be a token out of the credentials of `Authorization: Basic`, where git sends it in place of a password: strict standard base64 of strict UTF-8, split at its first colon.
 * The user name is ignored.
 *
 * @param credentials - The header's credentials.
 * @returns The text after the first colon, or `null` for credentials that are not canonical base64, not UTF-8, or hold no colon.
 */
function basicToken(credentials: string): string | null {
  const bytes = fromBase64(credentials)
  const text = bytes === null ? null : decodeUtf8(bytes)
  const colon = text === null ? -1 : text.indexOf(':')
  return text === null || colon === -1 ? null : text.slice(colon + 1)
}

/**
 * Lists what is wrong with the arguments of the authenticator.
 *
 * @param registry - The registry as given.
 * @param given - The options as given, already known to be an object.
 * @param clock - The clock expiry is read on.
 * @returns One line per problem: the two lookups, the scheme, the prefix, the clock.
 */
function registryProblems(registry: unknown, given: Readonly<Record<string, unknown>>, clock: ServiceClock): string[] {
  const { find, resolve } = (typeof registry === 'object' && registry !== null ? registry : {}) as Record<string, unknown>
  const { scheme, prefix } = given
  return [
    ...(typeof find === 'function' ? [] : ['"registry.find" must be a function.']),
    ...(typeof resolve === 'function' ? [] : ['"registry.resolve" must be a function.']),
    ...(scheme === 'Basic' || scheme === 'Bearer' ? [] : ['"scheme" must be "Basic" or "Bearer".']),
    ...(typeof prefix === 'string' && PREFIX.test(prefix)
      ? []
      : ['"prefix" must be a lower-case letter, 1 to 14 lower-case letters or digits, and "_".']),
    ...clockProblems(clock),
  ]
}

/**
 * Builds the authenticator for a token a service's own registry holds by digest, such as a personal access token. It is explicit, its name is `token`, and it reads `Authorization`.
 * A token is the registry's prefix followed by 20 to 200 characters of `[A-Za-z0-9_-]`; it holds no dot, so it is never taken for a signed token.
 * With the scheme `Bearer` it claims a header whose credentials start with the prefix. With `Basic` it claims every `Basic` header and reads the token from the password, as git sends it;
 * a request that also carries `Origin` is then refused 403 `browser-credential`, because a browser caches a Basic credential and attaches it by itself.
 * The registry is asked for the record under the token's SHA-256, then for the tenant and roles of the person who made it, as they are now.
 * A lookup that throws is a 503 and never a refusal, and neither the token nor its digest is annotated or reported.
 *
 * @param registry - The two lookups: a record by digest, and its owner.
 * @param options - How the token arrives, and what every token starts with.
 * @param deps - The clock expiry is read on; the system clock when omitted.
 * @returns The frozen authenticator.
 * @throws {TypeError} `Invalid registryToken options:` and one line per problem, a member that is no option among them.
 *
 * @example Accepting personal access tokens from git
 * ```typescript
 * import { registryToken } from '@hyperfrontend/server/identity'
 *
 * const tokens = registryToken(
 *   {
 *     find: (digest) => database.tokenByDigest(digest),
 *     resolve: (record) => database.memberOf(record.issuer, record.subject),
 *   },
 *   { scheme: 'Basic', prefix: 'hfp_' }
 * )
 * // git sends Authorization: Basic base64('x:hfp_<token>'); the caller is the person who made the token, with a credential of kind 'token'
 * ```
 */
export function registryToken(registry: TokenRegistry, options: RegistryTokenOptions, deps?: ClockDeps): Authenticator {
  const clock = deps?.clock ?? systemClock
  checkOptions('registryToken', options, OPTIONS, (given) => registryProblems(registry, given, clock))
  const { scheme, prefix } = options
  const wanted = scheme.toLowerCase()
  const credentialsOf = (request: ServiceRequest): string | null => {
    const reading = readAuthorization(request.headers.authorization)
    return reading !== null && reading.scheme === wanted ? reading.credentials : null
  }
  const tokenOf = (request: ServiceRequest): string | null => {
    const credentials = credentialsOf(request)
    const token = credentials === null || scheme === 'Bearer' ? credentials : basicToken(credentials)
    return token !== null && token.startsWith(prefix) && TOKEN_REST.test(token.slice(prefix.length)) ? token : null
  }
  return freeze({
    name: 'token',
    ambient: false,
    authorization: true,
    claims: (request: ServiceRequest) =>
      scheme === 'Basic'
        ? readAuthorization(request.headers.authorization)?.scheme === wanted
        : credentialsOf(request)?.startsWith(prefix) === true,
    read: async (request: ServiceRequest, context: BaseContext): Promise<Reading> => {
      if (scheme === 'Basic' && request.headers.origin !== undefined) {
        return refused(403, 'browser-credential')
      }
      const token = tokenOf(request)
      if (token === null) {
        return refused(401, 'registry-token-unknown')
      }
      const record = await lookup(LOOKUP_FAILED, context, () => registry.find(sha256(token).toString('hex'), context), readRecord)
      if (record === null) {
        return refused(401, 'registry-token-unknown')
      }
      if (record.expiresAt !== null && clock.now() >= record.expiresAt) {
        return refused(401, 'registry-token-expired')
      }
      const owner = await lookup(LOOKUP_FAILED, context, () => registry.resolve(record, context), readOwner)
      if (owner === null) {
        return refused(401, 'registry-token-owner-gone')
      }
      return freeze({
        outcome: 'identified',
        principal: freeze({
          issuer: record.issuer,
          subject: record.subject,
          tenant: owner.tenant,
          roles: owner.roles,
          credential: freeze({ kind: 'token', id: record.id, scopes: record.scopes, via: null }),
        }),
      })
    },
  })
}
