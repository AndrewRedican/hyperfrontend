/* lint-disable workspace/lib-require-jsdoc-example */
import type { Step } from '@hyperfrontend/server'
import type { Identified, Principal } from '@hyperfrontend/server/identity'
import type { ForgeSettings } from '../settings'
import type { RegistryCollections, RepositoryRecord } from './documents'
import { freeze } from '@hyperfrontend/immutable-api-utils/built-in-copy/object'
import { httpError } from '@hyperfrontend/server'
import { profileIdOf } from './profiles'

/** What a caller may do with a repository, least first. */
export type AccessLevel = 'none' | 'read' | 'write' | 'owner'

/** What a route needs of its caller. */
export type Need = 'read' | 'write' | 'owner' | 'session'

// note: The levels in order, so two can be compared by place.
const ORDER: readonly AccessLevel[] = /*#__PURE__*/ freeze(['none', 'read', 'write', 'owner'])

/** The need of every route, fixed; the transport's `info/refs` is keyed by the service it asks for, and its row is the one the handler spawns from. */
export const NEEDS: Readonly<Record<string, Need>> = /*#__PURE__*/ freeze({
  'git.info-refs:git-upload-pack': 'read',
  'git.info-refs:git-receive-pack': 'write',
  'git.upload-pack': 'read',
  'git.receive-pack': 'write',
  page: 'read',
  api: 'owner',
  'token-form': 'session',
})

/**
 * Tells whether an issuer is one of the settings' providers'.
 *
 * @param settings - The instance's settings.
 * @param issuer - The issuer a principal or a record names.
 * @returns `true` while a provider of `signIn` has that issuer.
 */
export function isListedIssuer(settings: ForgeSettings, issuer: string): boolean {
  return settings.signIn.some((provider) => provider.issuer === issuer)
}

/**
 * Reads a caller as the settings see them now: a principal of an issuer no provider has any longer is nobody.
 *
 * @param settings - The instance's settings.
 * @param principal - The caller the identity step found, or `null`.
 * @returns The principal, or `null` for nobody.
 */
export function listedCaller(settings: ForgeSettings, principal: Principal | null): Principal | null {
  return principal !== null && isListedIssuer(settings, principal.issuer) ? principal : null
}

/**
 * Tells whether a caller is one of the settings' owners, recognised per request.
 *
 * @param settings - The instance's settings.
 * @param principal - The caller, or `null`.
 * @returns `true` for an owner of a listed issuer.
 */
export function isOwner(settings: ForgeSettings, principal: Principal | null): boolean {
  const caller = listedCaller(settings, principal)
  return caller !== null && settings.owners.some((owner) => owner.issuer === caller.issuer && owner.subject === caller.subject)
}

/**
 * Answers what a caller may do with a repository: an owner everything, a collaborator what the forward entry says, anyone else read on a
 * public repository and nothing on a private one.
 *
 * @param settings - The instance's settings.
 * @param collections - The registry's collections.
 * @param tenant - The instance's tenant.
 * @param principal - The caller, or `null` for nobody.
 * @param record - The repository's record.
 * @returns The caller's level, before a token narrows it.
 */
export async function accessOf(
  settings: ForgeSettings,
  collections: Pick<RegistryCollections, 'collaborators'>,
  tenant: string,
  principal: Principal | null,
  record: RepositoryRecord
): Promise<AccessLevel> {
  const caller = listedCaller(settings, principal)
  if (isOwner(settings, caller)) return 'owner'
  const entry =
    caller === null ? null : await collections.collaborators.get(tenant, `${record.id}/${profileIdOf(caller.issuer, caller.subject)}`)
  if (entry !== null) return entry.value.access
  return record.visibility === 'public' ? 'read' : 'none'
}

/**
 * Narrows a level by a token's scopes: with `git:write` it is at most `write`, which takes in `read` whether or not the token has `git:read`
 * too; with only `git:read` at most `read`; with neither `none`. A session, whose scopes are `null`, narrows nothing.
 *
 * @param level - The caller's level.
 * @param scopes - The credential's scopes, or `null`.
 * @returns The level the credential allows on the transport.
 */
export function narrowedBy(level: AccessLevel, scopes: readonly string[] | null): AccessLevel {
  if (scopes === null) return level
  const cap: AccessLevel = scopes.includes('git:write') ? 'write' : scopes.includes('git:read') ? 'read' : 'none'
  return ORDER.indexOf(level) < ORDER.indexOf(cap) ? level : cap
}

/**
 * Tells whether a level meets a need.
 *
 * @param level - The caller's level.
 * @param need - `read` or `write`.
 * @returns `true` when the level is at least the need.
 */
export function meets(level: AccessLevel, need: 'read' | 'write'): boolean {
  return ORDER.indexOf(level) >= ORDER.indexOf(need)
}

/**
 * Refuses anyone but an owner, recognised per request from the settings, so a change of owners takes effect at the next request.
 *
 * @param settings - The instance's settings.
 * @returns A step that answers 403 `not-owner` to anyone else.
 */
export function requireOwner(settings: ForgeSettings): Step<Identified> {
  return (_request, context, next) => {
    if (!isOwner(settings, context.principal)) throw httpError(403, 'not-owner')
    return next()
  }
}
