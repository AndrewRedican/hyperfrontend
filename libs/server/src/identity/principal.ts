import type { Actor, Credential, Principal, SessionSubject } from './types'
import { isArray } from '@hyperfrontend/immutable-api-utils/built-in-copy/array'
import { freeze } from '@hyperfrontend/immutable-api-utils/built-in-copy/object'

// note: The one character class of every string of a principal: visible ASCII, so no space, no control character and nothing outside ASCII.
const TOKEN = /^[!-~]+$/

// note: A credential kind: the tier's four words, or a custom authenticator's own.
const KIND = /^[a-z][a-z0-9-]{0,31}$/

// note: The id of a ring key, which is what a forwarded credential names under `via`.
const KEY_ID = /^[a-z0-9][a-z0-9-]{0,15}$/

// note: The most entries a list of roles or of scopes may have.
const MOST_ENTRIES = 64

/**
 * Runs a reading that may meet a getter or a proxy trap that throws, and counts the throw as a failure of the check.
 *
 * @param read - Reads a value that no check has seen yet.
 * @returns What the reading gave, or `undefined` when it threw.
 */
function guarded<Value>(read: () => Value | undefined): Value | undefined {
  try {
    return read()
  } catch {
    // why: a member that throws while it is read is a value that failed the check, and its error could quote what it holds
    return undefined
  }
}

/**
 * Reports whether a value is a `TOKEN`: one or more characters from `!` to `~`, up to a length.
 * It is the one class every string of a principal belongs to, so a space can separate two of them without escaping.
 *
 * @param value - The value offered as a string of a principal.
 * @param longest - The most characters the string may have.
 * @returns `true` for a string of 1 to `longest` visible ASCII characters.
 *
 * @example Telling a subject from a display name
 * ```typescript
 * isToken('u-1', 255) // true
 * isToken('Domain Users', 64) // false
 * ```
 */
export function isToken(value: unknown, longest: number): value is string {
  return typeof value === 'string' && value.length <= longest && TOKEN.test(value)
}

/**
 * Copies a list of tokens, reading every entry once.
 *
 * @param value - The value offered as the list.
 * @param longest - The most characters an entry may have.
 * @returns A frozen copy, or `undefined` for a value that is no array, has more than 64 entries, a hole, or an entry that is no token.
 */
function readList(value: unknown, longest: number): readonly string[] | undefined {
  return guarded(() => {
    if (!isArray(value) || value.length > MOST_ENTRIES) {
      return undefined
    }
    // how: spreading reads each index once and turns a hole into `undefined`, which is no token
    const copy: readonly unknown[] = [...value]
    return copy.every((entry) => isToken(entry, longest)) ? freeze(copy as string[]) : undefined
  })
}

/**
 * Reads a list of roles: 0 to 64 entries, each a `TOKEN` of 1 to 64 characters. Repeats are allowed.
 * The list is read once and copied, so what comes back cannot change under the caller.
 *
 * @param value - The value offered as roles, which no compiler need have seen.
 * @returns A frozen copy, or `undefined` for anything else.
 *
 * @example Checking what a role lookup returned
 * ```typescript
 * readRoles(['reader', 'admin']) // ['reader', 'admin'], frozen
 * readRoles(['Domain Users']) // undefined
 * ```
 */
export function readRoles(value: unknown): readonly string[] | undefined {
  return readList(value, 64)
}

/**
 * Reads the scopes of a credential: `null`, which narrows nothing, or 0 to 64 entries, each a `TOKEN` of 1 to 128 characters.
 *
 * @param value - The value offered as scopes, which no compiler need have seen.
 * @returns `null`, a frozen copy of the list, or `undefined` for anything else, a value that was left out included.
 *
 * @example Keeping apart "no narrowing" and "not written out"
 * ```typescript
 * readScopes(null) // null
 * readScopes(['reports:read']) // ['reports:read'], frozen
 * readScopes(undefined) // undefined
 * ```
 */
export function readScopes(value: unknown): readonly string[] | null | undefined {
  return value === null ? null : readList(value, 128)
}

/**
 * Builds a session subject from four members that were each read once.
 *
 * @param issuer - The value read as the issuer.
 * @param subject - The value read as the subject.
 * @param tenant - The value read as the tenant.
 * @param roles - The value read as the roles.
 * @returns A frozen subject, or `undefined` when a member is outside its rule.
 */
function subjectFrom(issuer: unknown, subject: unknown, tenant: unknown, roles: unknown): SessionSubject | undefined {
  const names = readRoles(roles)
  return isToken(issuer, 255) && isToken(subject, 255) && isToken(tenant, 128) && names !== undefined
    ? freeze({ issuer, subject, tenant, roles: names })
    : undefined
}

/**
 * Checks who a session is made for: an issuer and a subject of 1 to 255 characters, a tenant of 1 to 128, and roles.
 * Each member is read once and a new frozen object is built from what was read; members it does not know are dropped.
 *
 * @param value - The value offered as a session's subject, which no compiler need have seen.
 * @returns A new frozen subject, or `null` when a member is missing, of another type or outside its rule, or throws while it is read.
 *
 * @example Checking the caller a sign-in admitted
 * ```typescript
 * checkSessionSubject({ issuer: 'https://issuer.example', subject: 'u-1', tenant: 'acme', roles: ['reader'] })
 * // => { issuer: 'https://issuer.example', subject: 'u-1', tenant: 'acme', roles: ['reader'] }, frozen
 * checkSessionSubject({ issuer: 'https://issuer.example', subject: 'u 1', tenant: 'acme', roles: [] }) // null
 * ```
 */
export function checkSessionSubject(value: unknown): SessionSubject | null {
  return (
    guarded(() => {
      const { issuer, subject, tenant, roles } = value as Record<string, unknown>
      return subjectFrom(issuer, subject, tenant, roles)
    }) ?? null
  )
}

/**
 * Copies a credential, reading every member once.
 *
 * @param value - The value offered as the credential.
 * @returns A frozen credential, or `undefined` when a member is outside its rule.
 */
function readCredential(value: unknown): Credential | undefined {
  const { kind, id, scopes, via } = value as Record<string, unknown>
  const narrowed = readScopes(scopes)
  const sound =
    typeof kind === 'string' &&
    KIND.test(kind) &&
    isToken(id, 128) &&
    narrowed !== undefined &&
    (via === null || (typeof via === 'string' && KEY_ID.test(via)))
  return sound ? freeze({ kind, id, scopes: narrowed, via: via as string | null }) : undefined
}

/**
 * Checks a principal against the alphabets and bounds of its members and returns a deeply frozen copy.
 * Each member is read once. The object handed in is neither frozen nor kept, and members the check does not know are dropped.
 *
 * @param value - The value offered as a principal, which no compiler need have seen.
 * @returns A new frozen principal, or `null` when a member is missing, of another type or outside its rule, or throws while it is read.
 *
 * @example Checking what a custom authenticator built
 * ```typescript
 * const credential = { kind: 'key', id: 'ci', scopes: null, via: null }
 * checkPrincipal({ issuer: 'urn:service-keys:reports', subject: 'ci', tenant: 'acme', roles: ['deployer'], credential })
 * // => the same members in a new object, frozen with its roles and its credential
 * checkPrincipal({ issuer: 'urn:service-keys:reports', subject: 'ci', tenant: 'acme', roles: ['deployer'] }) // null
 * ```
 */
export function checkPrincipal(value: unknown): Principal | null {
  return (
    guarded(() => {
      const { issuer, subject, tenant, roles, credential } = value as Record<string, unknown>
      const who = subjectFrom(issuer, subject, tenant, roles)
      const proof = readCredential(credential)
      return who === undefined || proof === undefined ? undefined : freeze({ ...who, credential: proof })
    }) ?? null
  )
}

/**
 * Names who a caller is as one string: the issuer and the subject, joined by a space.
 * Neither part can hold a space, so the string reads one way only. It takes a checked principal and does not check again.
 *
 * @param principal - The caller, as an identity step handed it over.
 * @returns `<issuer> <subject>`.
 *
 * @example Keying a collaborator list by caller
 * ```typescript
 * import { identityKey } from '@hyperfrontend/server/identity'
 *
 * const collaborators = new Set(['https://issuer.example u-1'])
 * collaborators.has(identityKey(context.principal)) // true for subject u-1 of that issuer, in whichever tenant
 * ```
 */
export function identityKey(principal: Principal): string {
  return `${principal.issuer} ${principal.subject}`
}

/**
 * Names the credential a caller presented as one string: its kind, the issuer and its id, joined by spaces.
 * The forwarding key is not part of it, so a credential is the same credential on both sides of a gateway.
 * It takes a checked principal and does not check again.
 *
 * @param principal - The caller, as an identity step handed it over.
 * @returns `<kind> <issuer> <id>`.
 *
 * @example Limiting requests per credential
 * ```typescript
 * import { credentialKey } from '@hyperfrontend/server/identity'
 *
 * const bucket = credentialKey(context.principal)
 * // 'bearer https://issuer.example s256.Qm9...' for a token without a usable jti: every request made with that token shares one bucket
 * ```
 */
export function credentialKey(principal: Principal): string {
  return `${principal.credential.kind} ${principal.issuer} ${principal.credential.id}`
}

/**
 * Takes the roles off a principal: what an audit record is given, since a record says who acted and not what they could have done.
 *
 * @param principal - The caller, as an identity step handed it over.
 * @returns A new frozen object with the issuer, the subject, the tenant and the principal's own frozen credential.
 *
 * @example Recording who published a release
 * ```typescript
 * import { actor } from '@hyperfrontend/server/identity'
 *
 * await audit.append({ action: 'release.publish', actor: actor(context.principal) })
 * // the actor is { issuer, subject, tenant, credential }: no roles
 * ```
 */
export function actor(principal: Principal): Actor {
  return freeze({ issuer: principal.issuer, subject: principal.subject, tenant: principal.tenant, credential: principal.credential })
}
