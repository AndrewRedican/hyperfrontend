/* lint-disable workspace/lib-require-jsdoc-example */
import type { JsonValue } from '@hyperfrontend/server'
import type { Collection, MetadataStore } from '@hyperfrontend/server/store'
import type { Counters } from '../instance'
import { isArray } from '@hyperfrontend/immutable-api-utils/built-in-copy/array'
import { isSafeInteger } from '@hyperfrontend/immutable-api-utils/built-in-copy/number'
import { freeze, hasOwn, keys, values } from '@hyperfrontend/immutable-api-utils/built-in-copy/object'
import { httpError } from '@hyperfrontend/server'
import { typedCollection } from '@hyperfrontend/server/store'
import { countersCollection } from '../instance'

/** Who may read a repository without a collaborator entry. */
export type Visibility = 'public' | 'private'

/** What a collaborator may do. */
export type Access = 'read' | 'write'

/** A repository's mirror, as its record holds it. */
export type MirrorSetting = {
  /** `pull`: the remote is the truth; `push`: Forge is. */
  readonly direction: 'pull' | 'push'
  /** The remote's URL. */
  readonly url: string
  /** The name of the credential it is reached with, or `null`. */
  readonly credential: string | null
}

/** A repository's record, by its path. */
export type RepositoryRecord = {
  /** Always 1. */
  readonly schema: 1
  /** Its immutable id. */
  readonly id: string
  /** Its namespace. */
  readonly namespace: string
  /** Its name. */
  readonly name: string
  /** Who may read it without a collaborator entry. */
  readonly visibility: Visibility
  /** The branch `HEAD` names. */
  readonly defaultBranch: string
  /** A line about it, or `null`. */
  readonly description: string | null
  /** The largest push body it takes. */
  readonly pushLimitBytes: number
  /** Whether a push may rewrite a branch. */
  readonly allowForcePush: boolean
  /** Its mirror, or `null`. */
  readonly mirror: MirrorSetting | null
  /** When it was created. */
  readonly createdAt: number
  /** The profile id of the owner who created it, or `command`. */
  readonly createdBy: string
  /** Its size on disk at the last measure, or `null`. */
  readonly sizeBytes: number | null
  /** When it was last measured, or `null`. */
  readonly sizeMeasuredAt: number | null
}

/** The refs Forge last recorded for a repository. */
export type RefsDocument = {
  /** Always 1. */
  readonly schema: 1
  /** Ref name to object id, or `null` past the bound. */
  readonly refs: Readonly<Record<string, string>> | null
  /** Whether the refs passed the bound. */
  readonly overflow: boolean
  /** The refs read when past the bound, or `null`. */
  readonly count: number | null
  /** When they were recorded. */
  readonly recordedAt: number
}

/** A collaborator of a repository, by `<repository id>/<profile id>`. */
export type CollaboratorEntry = {
  /** Always 1. */
  readonly schema: 1
  /** What the collaborator may do. */
  readonly access: Access
  /** When they were added. */
  readonly addedAt: number
}

/** The reverse of a collaborator entry, by `<profile id>/<repository id>`. */
export type ProfileAccessEntry = {
  /** Always 1. */
  readonly schema: 1
  /** What the collaborator may do. */
  readonly access: Access
  /** The repository's path, so the entry names a repository a reader can find. */
  readonly path: string
}

/** A person who signed in, by profile id. */
export type ProfileRecord = {
  /** Always 1. */
  readonly schema: 1
  /** The provider's issuer. */
  readonly issuer: string
  /** The subject at it. */
  readonly subject: string
  /** The display name, or `null`. */
  readonly name: string | null
  /** The email, or `null`; never shown. */
  readonly email: string | null
  /** The first sign-in. */
  readonly firstSignInAt: number
  /** The last sign-in. */
  readonly lastSignInAt: number
}

/** Who asked for a profile's deletion: the six values the audit keeps of an actor. */
export type DeletionActor = {
  /** Who vouched for the subject. */
  readonly issuer: string
  /** The identity as its issuer names it. */
  readonly subject: string
  /** The tenant the actor acted in. */
  readonly tenant: string
  /** The kind of credential the actor presented. */
  readonly kind: string
  /** The credential's id, which is no secret. */
  readonly id: string
  /** The gateway key that forwarded the credential, or `null`. */
  readonly via: string | null
}

/**
 * A profile's deletion under way, by profile id: written just before the profile goes and removed once what follows is done, so that a
 * deletion cut after the profile went is finished by a repeat or by maintenance.
 */
export type ProfileDeletionMarker = {
  /** Always 1. */
  readonly schema: 1
  /** The person's provider's issuer. */
  readonly issuer: string
  /** The person's subject at it. */
  readonly subject: string
  /** The first sign-in of the profile being deleted, which tells it from a profile a later sign-in makes under the same id. */
  readonly firstSignInAt: number
  /** Who asked for the deletion. */
  readonly actor: DeletionActor
  /** How it was asked for. */
  readonly via: 'api' | 'form'
  /** Whether the profile was counted out. */
  readonly counted: boolean
  /** When the deletion wrote the marker. */
  readonly startedAt: number
}

/** A token's record, by the SHA-256 of the token. */
export type TokenRecord = {
  /** Always 1. */
  readonly schema: 1
  /** The token's id. */
  readonly id: string
  /** The profile id of its maker. */
  readonly profile: string
  /** The maker's issuer. */
  readonly issuer: string
  /** The maker's subject. */
  readonly subject: string
  /** Its name. */
  readonly name: string
  /** What it may do. */
  readonly scopes: readonly string[]
  /** When it was made. */
  readonly createdAt: number
  /** When it stops working. */
  readonly expiresAt: number
}

/** The index of a person's tokens, by `<profile id>/<token id>`. */
export type TokenOwnerEntry = {
  /** Always 1. */
  readonly schema: 1
  /** The token's digest, the id of its record. */
  readonly digest: string
}

/** A webhook, by `<repository id>/<hook id>`. */
export type HookRecord = {
  /** Always 1. */
  readonly schema: 1
  /** Where deliveries go. */
  readonly url: string
  /** `push`, `tag` or both. */
  readonly events: readonly string[]
  /** The name of its secret. */
  readonly secret: string
  /** When it was made. */
  readonly createdAt: number
}

/** The member every mirror state carries. */
export interface MirrorStateSchema {
  /** Always 1. */
  readonly schema: 1
}

/** A mirror's state, by repository id: what the mirror workers record of each run. */
export type MirrorState = MirrorStateSchema & Readonly<Record<string, JsonValue>>

/** Every collection of the registry. */
export interface RegistryCollections {
  /** Repository records, by path. */
  readonly repositories: Collection<RepositoryRecord>
  /** Recorded refs, by repository id. */
  readonly refs: Collection<RefsDocument>
  /** Collaborators, by `<repository id>/<profile id>`. */
  readonly collaborators: Collection<CollaboratorEntry>
  /** What each profile collaborates on, by `<profile id>/<repository id>`. */
  readonly profileAccess: Collection<ProfileAccessEntry>
  /** Profiles, by id. */
  readonly profiles: Collection<ProfileRecord>
  /** Tokens, by digest. */
  readonly tokens: Collection<TokenRecord>
  /** A person's tokens, by `<profile id>/<token id>`. */
  readonly tokenOwners: Collection<TokenOwnerEntry>
  /** Profiles' deletions under way, by profile id. */
  readonly profileDeletions: Collection<ProfileDeletionMarker>
  /** Webhooks, by `<repository id>/<hook id>`. */
  readonly hooks: Collection<HookRecord>
  /** Mirror states, by repository id. */
  readonly mirrorState: Collection<MirrorState>
  /** The instance's counters. */
  readonly counters: Collection<Counters>
}

/** A check of one member's value. */
type MemberCheck = (value: JsonValue | undefined) => boolean

const HEX32 = /^[0-9a-f]{32}$/
const isText: MemberCheck = (value) => typeof value === 'string'
const isTextOrNull: MemberCheck = (value) => value === null || typeof value === 'string'
const isCount: MemberCheck = (value) => isSafeInteger(value) && (value as number) >= 0
const isCountOrNull: MemberCheck = (value) => value === null || isCount(value)
const isFlag: MemberCheck = (value) => typeof value === 'boolean'
const isId: MemberCheck = (value) => typeof value === 'string' && HEX32.test(value)
const isAccess: MemberCheck = (value) => value === 'read' || value === 'write'
const isTextList: MemberCheck = (value) => isArray(value) && value.every((entry) => typeof entry === 'string')
const isMirror: MemberCheck = (value) =>
  value === null ||
  exactly(value, { direction: (direction) => direction === 'pull' || direction === 'push', url: isText, credential: isTextOrNull })
const isRefs: MemberCheck = (value) =>
  value === null ||
  (typeof value === 'object' &&
    !isArray(value) &&
    values(value as Readonly<Record<string, JsonValue>>).every((id) => typeof id === 'string'))

/**
 * Tells whether a stored value is an object of exactly the members given, each passing its check.
 *
 * @param value - A stored value.
 * @param members - The checks by member.
 * @returns `true` for such an object.
 */
function exactly(value: JsonValue | undefined, members: Readonly<Record<string, MemberCheck>>): boolean {
  if (typeof value !== 'object' || value === null || isArray(value)) return false
  const record = value as Readonly<Record<string, JsonValue>>
  const names = keys(members)
  return keys(record).length === names.length && names.every((name) => hasOwn(record, name) && (members[name] as MemberCheck)(record[name]))
}

/**
 * Builds the guard of a document of schema 1.
 *
 * @param members - The checks of every member but `schema`.
 * @returns A guard that accepts exactly those members and `schema` 1.
 */
function guardOf<Value extends JsonValue>(members: Readonly<Record<string, MemberCheck>>): (value: JsonValue) => value is Value {
  return (value): value is Value => exactly(value, { schema: (schema) => schema === 1, ...members })
}

/**
 * Opens every collection of the registry over the metadata store.
 *
 * @param metadata - The metadata store.
 * @returns Every collection, each with its guard.
 */
export function registryCollections(metadata: MetadataStore): RegistryCollections {
  return freeze({
    repositories: typedCollection(
      metadata,
      'repositories',
      guardOf<RepositoryRecord>({
        id: isId,
        namespace: isText,
        name: isText,
        visibility: (value) => value === 'public' || value === 'private',
        defaultBranch: isText,
        description: isTextOrNull,
        pushLimitBytes: isCount,
        allowForcePush: isFlag,
        mirror: isMirror,
        createdAt: isCount,
        createdBy: isText,
        sizeBytes: isCountOrNull,
        sizeMeasuredAt: isCountOrNull,
      })
    ),
    refs: typedCollection(
      metadata,
      'refs',
      guardOf<RefsDocument>({ refs: isRefs, overflow: isFlag, count: isCountOrNull, recordedAt: isCount })
    ),
    collaborators: typedCollection(metadata, 'collaborators', guardOf<CollaboratorEntry>({ access: isAccess, addedAt: isCount })),
    profileAccess: typedCollection(metadata, 'profile-access', guardOf<ProfileAccessEntry>({ access: isAccess, path: isText })),
    profiles: typedCollection(
      metadata,
      'profiles',
      guardOf<ProfileRecord>({
        issuer: isText,
        subject: isText,
        name: isTextOrNull,
        email: isTextOrNull,
        firstSignInAt: isCount,
        lastSignInAt: isCount,
      })
    ),
    tokens: typedCollection(
      metadata,
      'tokens',
      guardOf<TokenRecord>({
        id: isId,
        profile: isId,
        issuer: isText,
        subject: isText,
        name: isText,
        scopes: isTextList,
        createdAt: isCount,
        expiresAt: isCount,
      })
    ),
    tokenOwners: typedCollection(metadata, 'token-owners', guardOf<TokenOwnerEntry>({ digest: isText })),
    profileDeletions: typedCollection(
      metadata,
      'profile-deletions',
      guardOf<ProfileDeletionMarker>({
        issuer: isText,
        subject: isText,
        firstSignInAt: isCount,
        actor: (value) => exactly(value, { issuer: isText, subject: isText, tenant: isText, kind: isText, id: isText, via: isTextOrNull }),
        via: (value) => value === 'api' || value === 'form',
        counted: isFlag,
        startedAt: isCount,
      })
    ),
    hooks: typedCollection(metadata, 'hooks', guardOf<HookRecord>({ url: isText, events: isTextList, secret: isText, createdAt: isCount })),
    mirrorState: typedCollection(
      metadata,
      'mirror-state',
      (value: JsonValue): value is MirrorState =>
        typeof value === 'object' && value !== null && !isArray(value) && (value as Readonly<Record<string, JsonValue>>)['schema'] === 1
    ),
    counters: countersCollection(metadata),
  })
}

/**
 * Changes one of the instance's counters by a step, written against the version read: a lost compare, a creation or a first sign-in beside
 * another, reads again and tries again, at most 8 times, then answers 503 `busy`. A limit refuses a rise that would pass it.
 *
 * @param counters - The counters collection.
 * @param tenant - The instance's tenant.
 * @param name - `repositories` or `profiles`.
 * @param step - How much it changes by.
 * @param limit - The most it may reach, or `null` for none; a rise past it answers `false`.
 * @returns `true` once written, `false` for a rise past the limit.
 */
export async function bumpCounter(
  counters: Collection<Counters>,
  tenant: string,
  name: 'repositories' | 'profiles',
  step: number,
  limit: number | null
): Promise<boolean> {
  for (let attempt = 0; attempt < 8; attempt++) {
    const document = await counters.get(tenant, 'instance')
    if (document === null) throw httpError(503, 'busy', { 'Retry-After': '10' })
    const next = document.value[name] + step
    if (limit !== null && step > 0 && next > limit) return false
    if ((await counters.put(tenant, 'instance', { ...document.value, [name]: next < 0 ? 0 : next }, document.version)) !== null) return true
  }
  throw httpError(503, 'busy', { 'Retry-After': '10' })
}
