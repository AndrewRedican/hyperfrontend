/* lint-disable workspace/lib-require-jsdoc-example */
import type { JsonValue } from '@hyperfrontend/server'
import type { Admit, IdentityContext, Sessions } from '@hyperfrontend/server/identity'
import type { AuditActor, AuditLog, Collection, MetadataDocument } from '@hyperfrontend/server/store'
import type { ResolvedLimits, ForgeProvider, ForgeSettings } from '../settings'
import type { Access, DeletionActor, ProfileDeletionMarker, ProfileRecord, RegistryCollections, RepositoryRecord } from './documents'
import { createHash } from 'node:crypto'
import { httpError } from '@hyperfrontend/server'
import { AUDIT } from '../audit'
import { bumpCounter } from './documents'

/** What the admit function of one provider works with. */
export interface AdmitDeps {
  /** The registry's collections. */
  readonly collections: RegistryCollections
  /** The instance's tenant. */
  readonly tenant: string
  /** The instance's settings. */
  readonly settings: ForgeSettings
  /** The instance's limits. */
  readonly limits: ResolvedLimits
  /** The audit log. */
  readonly audit: AuditLog
  /** Wall time in milliseconds. */
  readonly now: () => number
  /** The provider people sign in at through this function. */
  readonly provider: ForgeProvider
}

/** A repository a person collaborates on, as the reverse index finds it and the forward entry confirms it. */
export interface Collaboration {
  /** The repository's record. */
  readonly record: RepositoryRecord
  /** What the person may do with it. */
  readonly access: Access
}

/** What a profile's deletion works with. */
export interface ProfileDeletionDeps {
  /** The registry's collections. */
  readonly collections: RegistryCollections
  /** The instance's tenant. */
  readonly tenant: string
  /** The instance's settings, whose owners are refused. */
  readonly settings: ForgeSettings
  /** The audit log. */
  readonly audit: AuditLog
  /** The sessions, whose revocation ends every session of the person. */
  readonly sessions: Pick<Sessions, 'revoke'>
  /** The instance's clock, in milliseconds since the epoch. */
  readonly now: () => number
}

/** What finishing a deletion needs: the collections, the tenant and the audit. */
export type DeletionStores = Pick<ProfileDeletionDeps, 'collections' | 'tenant' | 'audit'>

/** How a profile's deletion ended: deleted, no such profile, an owner the settings list, or written beside the deletion. */
export type ProfileDeletion = 'deleted' | 'not-found' | 'owner' | 'changed'

/** How a profile's deletion was asked for: by an owner through the API, or by its person through the form. */
export type ProfileDeletionVia = 'api' | 'form'

/** How one try of a sign-in's write of its profile ended. */
type Admission = 'created' | 'updated' | 'lost' | 'refused'

const VISIBLE = /^[!-~]{1,255}$/

/**
 * Answers a person's profile id: the first 32 hexadecimal characters of SHA-256 of the issuer and the subject, so a sign-in finds its
 * profile without an index and two providers' subjects never meet.
 *
 * @param issuer - The provider's issuer.
 * @param subject - The person's subject at it.
 * @returns 32 lower-case hexadecimal characters.
 */
export function profileIdOf(issuer: string, subject: string): string {
  return createHash('sha256').update(`${issuer}\n${subject}`).digest('hex').slice(0, 32)
}

/**
 * Reads a display name from a claim: its control characters removed, cut to 100 characters, `null` when nothing is left.
 *
 * @param claim - The claim's value, of any type.
 * @returns The name, or `null`.
 */
function nameOf(claim: unknown): string | null {
  if (typeof claim !== 'string') return null
  let plain = ''
  for (const character of claim) {
    const code = character.codePointAt(0) as number
    if (code >= 0x20 && (code < 0x7f || code > 0x9f)) plain = `${plain}${character}`
  }
  const name = plain.trim().slice(0, 100)
  return name === '' ? null : name
}

/**
 * Builds the admit function of one provider: a `sub` of 1 to 255 visible characters is required; the profile is created or updated; a new
 * profile past the limit is refused, owners excepted; the sign-in is audited. A write that loses its compare to another beside it reads the
 * profile again and writes once more, creating and counting it when it is now absent; a second loss refuses the sign-in.
 *
 * @param deps - The collections, the settings, the limits, the audit, the clock and the provider.
 * @returns The admit function its session routes are given.
 */
export function admitFor(deps: AdmitDeps): Admit {
  const { collections, tenant, settings, limits, provider } = deps
  return async (claims) => {
    const subject = claims['sub']
    if (typeof subject !== 'string' || !VISIBLE.test(subject)) return null
    const id = profileIdOf(provider.issuer, subject)
    const at = deps.now()
    const email = typeof claims['email'] === 'string' && claims['email'].length <= 254 ? claims['email'] : null
    const name = nameOf(claims['name']) ?? nameOf(claims['preferred_username'])
    const owner = settings.owners.some((entry) => entry.issuer === provider.issuer && entry.subject === subject)
    const admitOnce = async (): Promise<Admission> => {
      const existing = await collections.profiles.get(tenant, id)
      if (existing !== null) {
        const written = await collections.profiles.put(tenant, id, { ...existing.value, name, email, lastSignInAt: at }, existing.version)
        return written === null ? 'lost' : 'updated'
      }
      if (!(await bumpCounter(collections.counters, tenant, 'profiles', 1, owner ? null : limits.profiles))) return 'refused'
      const profile: ProfileRecord = { schema: 1, issuer: provider.issuer, subject, name, email, firstSignInAt: at, lastSignInAt: at }
      if ((await collections.profiles.put(tenant, id, profile, null)) !== null) return 'created'
      // why: another wrote the profile first, so this one's count is given back
      await bumpCounter(collections.counters, tenant, 'profiles', -1, null)
      return 'lost'
    }
    // why: a deletion or another sign-in wrote beside this one; reading again makes a profile that is now absent rather than a session with none
    const first = await admitOnce()
    const outcome = first === 'lost' ? await admitOnce() : first
    if (outcome === 'lost' || outcome === 'refused') return null
    await deps.audit.append(tenant, AUDIT.signIn(provider.issuer, subject, tenant, provider.name, id, outcome === 'created'))
    return { subject, tenant, roles: [] }
  }
}

/**
 * Lists what a person collaborates on from the reverse index, one store page of at most 200, each entry used only when the record at its
 * path still has its repository id and the forward entry exists; any other entry is a stray, deleted as it is met.
 *
 * @param collections - The registry's collections.
 * @param tenant - The instance's tenant.
 * @param profileId - The person's profile id.
 * @returns The repositories, in id order of the index.
 */
export async function collaborationsOf(
  collections: RegistryCollections,
  tenant: string,
  profileId: string
): Promise<readonly Collaboration[]> {
  const page = await collections.profileAccess.list(tenant, { prefix: `${profileId}/`, limit: 200 })
  const found: Collaboration[] = []
  for (const entry of page.data) {
    const repositoryId = entry.id.slice(profileId.length + 1)
    const record = await collections.repositories.get(tenant, entry.value.path)
    const forward =
      record !== null && record.value.id === repositoryId
        ? await collections.collaborators.get(tenant, `${repositoryId}/${profileId}`)
        : null
    if (record !== null && forward !== null) found.push({ record: record.value, access: forward.value.access })
    else await collections.profileAccess.delete(tenant, entry.id, entry.version)
  }
  return found
}

/**
 * Walks a collection's entries under a profile's prefix, 200 a page, every page.
 *
 * @param collection - The tokens' index or the reverse index of collaborations.
 * @param tenant - The instance's tenant.
 * @param profileId - The profile id that prefixes every entry.
 * @param each - What is done with each entry.
 */
async function everyEntryOf<Value extends JsonValue>(
  collection: Collection<Value>,
  tenant: string,
  profileId: string,
  each: (entry: MetadataDocument<Value>) => Promise<void>
): Promise<void> {
  let after: string | undefined
  do {
    const page = await collection.list(tenant, { prefix: `${profileId}/`, limit: 200, ...(after === undefined ? {} : { after }) })
    for (const entry of page.data) await each(entry)
    after = page.after
  } while (after !== undefined)
}

/**
 * Deletes a person's tokens and collaborations: each token's record, then its index entry, as a revocation does, since the record is the
 * grant; an entry whose record is gone is deleted too. Then each collaboration, its forward entry and then the reverse. A token or a
 * collaboration is audited only when its deletion won its compare. Before the profile goes, a reverse entry is kept unless its forward
 * entry was deleted here: a grant writes the reverse entry first, so one without its forward entry may be a grant still being written,
 * which the walk after the profile then finds whole.
 *
 * @param deps - The collections, the tenant and the audit.
 * @param profileId - The person's profile id.
 * @param who - Who deleted the profile.
 * @param via - How it was asked for.
 * @param last - Whether the profile is gone, so that every reverse entry left is deleted.
 */
async function dropAttachments(
  deps: DeletionStores,
  profileId: string,
  who: AuditActor,
  via: ProfileDeletionVia,
  last: boolean
): Promise<void> {
  const { collections, tenant } = deps
  await everyEntryOf(collections.tokenOwners, tenant, profileId, async (entry) => {
    const token = await collections.tokens.get(tenant, entry.value.digest)
    const won = token !== null && (await collections.tokens.delete(tenant, entry.value.digest, token.version))
    await collections.tokenOwners.delete(tenant, entry.id, entry.version)
    if (won) {
      const { id, scopes, expiresAt } = token.value
      await deps.audit.append(tenant, AUDIT.token('token.revoke', who, id, profileId, scopes, expiresAt, via))
    }
  })
  await everyEntryOf(collections.profileAccess, tenant, profileId, async (entry) => {
    const repositoryId = entry.id.slice(profileId.length + 1)
    const forward = await collections.collaborators.get(tenant, `${repositoryId}/${profileId}`)
    const won = forward !== null && (await collections.collaborators.delete(tenant, forward.id, forward.version))
    if (!won && !last) return
    await collections.profileAccess.delete(tenant, entry.id, entry.version)
    if (won) await deps.audit.append(tenant, AUDIT.collaborator('collaborator.delete', who, repositoryId, profileId, null))
  })
}

// note: How long a marker whose profile is still there is kept: the deletion that wrote it failed before the profile went, and no request lasts this long.
const STALE_MARKER_MS = 86_400_000

/**
 * Keeps the six values of an actor that its audit record holds.
 *
 * @param who - Who asked for the deletion.
 * @returns What the marker keeps of it.
 */
function markedActor(who: AuditActor): DeletionActor {
  const { issuer, subject, tenant, credential } = who
  return { issuer, subject, tenant, kind: credential.kind, id: credential.id, via: credential.via ?? null }
}

/**
 * Writes a deletion's marker over any left by an earlier try, reading again when another writes beside it.
 *
 * @param deps - The collections and the tenant.
 * @param id - The profile id.
 * @param marker - What the deletion will finish, and who asked for it.
 * @returns The marker as stored.
 */
async function markDeletion(
  deps: DeletionStores,
  id: string,
  marker: ProfileDeletionMarker
): Promise<MetadataDocument<ProfileDeletionMarker>> {
  for (let attempt = 0; attempt < 8; attempt++) {
    const earlier = await deps.collections.profileDeletions.get(deps.tenant, id)
    const written = await deps.collections.profileDeletions.put(deps.tenant, id, marker, earlier?.version ?? null)
    if (written !== null) return written
  }
  throw httpError(503, 'busy', { 'Retry-After': '10' })
}

/**
 * Finishes a deletion whose profile went: counts it out once, audits it `profile.delete`, walks the tokens and the collaborations once
 * more while no profile holds the id, and removes the marker. The count is claimed on the marker before it is made, so a cut between the
 * two leaves the counter high and never low, and two that finish one deletion count it once. The record is written at least once: a
 * repeat after a cut writes it again, and deleting a profile twice when a restore is put right does no harm, where a missing record would
 * let a restore bring the profile back unseen.
 *
 * @param deps - The collections, the tenant and the audit.
 * @param marker - The deletion's marker as read.
 * @param count - Whether this deletion took the profile, and so counts it out; `false` when another removed it beside this one.
 */
async function finishDeletion(deps: DeletionStores, marker: MetadataDocument<ProfileDeletionMarker>, count: boolean): Promise<void> {
  const { collections, tenant } = deps
  const id = marker.id
  let current: MetadataDocument<ProfileDeletionMarker> | null = marker
  for (let attempt = 0; count && current !== null && !current.value.counted; attempt++) {
    if (attempt === 8) throw httpError(503, 'busy', { 'Retry-After': '10' })
    const claimed: MetadataDocument<ProfileDeletionMarker> | null = await collections.profileDeletions.put(
      tenant,
      id,
      { ...current.value, counted: true },
      current.version
    )
    if (claimed === null) current = await collections.profileDeletions.get(tenant, id)
    else {
      await bumpCounter(collections.counters, tenant, 'profiles', -1, null)
      current = claimed
    }
  }
  // why: another finished it while this one read again
  if (current === null) return
  const { issuer, subject, actor, via } = current.value
  const who: AuditActor = {
    issuer: actor.issuer,
    subject: actor.subject,
    tenant: actor.tenant,
    credential: { kind: actor.kind, id: actor.id, via: actor.via },
  }
  await deps.audit.append(tenant, AUDIT.profile('profile.delete', who, id, issuer, subject, via))
  // why: a sign-in after the deletion made a new profile under the id, and what it holds is its own
  if ((await collections.profiles.get(tenant, id)) === null) await dropAttachments(deps, id, who, via, true)
  await collections.profileDeletions.delete(tenant, id, current.version)
}

/**
 * Finishes every deletion a cut left part way, as maintenance does each turn: a marker whose profile is gone, or holds a profile a later
 * sign-in made, is finished; one whose profile is still the one it named and that is older than a day is removed, since that deletion
 * failed before the profile went and its caller was told so.
 *
 * @param deps - The collections, the tenant and the audit.
 * @param now - The time the walk started.
 * @param signal - Stops the walk before the next marker.
 */
export async function finishDeletions(deps: DeletionStores, now: number, signal: AbortSignal): Promise<void> {
  const { collections, tenant } = deps
  let after: string | undefined
  do {
    const page = await collections.profileDeletions.list(tenant, { limit: 200, ...(after === undefined ? {} : { after }) })
    for (const marker of page.data) {
      if (signal.aborted) return
      const profile = await collections.profiles.get(tenant, marker.id)
      if (profile === null || profile.value.firstSignInAt !== marker.value.firstSignInAt) await finishDeletion(deps, marker, true)
      else if (marker.value.startedAt < now - STALE_MARKER_MS) await collections.profileDeletions.delete(tenant, marker.id, marker.version)
    }
    after = page.after
  } while (after !== undefined)
}

/**
 * Deletes a profile and what is attached to it, the profile last: every session of the person, revoked; their tokens, live and expired;
 * their collaborations; then a marker of the deletion, and the profile, compared on the version read at the start. What follows the
 * profile is finished from the marker: the count, the `profile.delete` record with the issuer and the subject (never the name or the
 * email), and a second walk of the tokens and the collaborations, so one written by a request that passed its checks before the sessions
 * ended is gone too. A deletion cut before the profile went is done again by repeating it; one cut after is finished by repeating it or by
 * the next maintenance turn. An owner the settings list is refused. A profile written beside the deletion, as by a sign-in, is kept; one
 * already gone at its turn counts as deleted.
 *
 * @param deps - The collections, the tenant, the settings, the audit, the sessions and the clock.
 * @param id - The 32 hexadecimal characters of the profile to delete.
 * @param who - Who deletes it: an owner, or the person.
 * @param via - `api` or `form`.
 * @param context - The request's context, which the revocation of the sessions is made under.
 * @returns `deleted`, `not-found`, `owner` or `changed`.
 */
export async function deleteProfile(
  deps: ProfileDeletionDeps,
  id: string,
  who: AuditActor,
  via: ProfileDeletionVia,
  context: IdentityContext
): Promise<ProfileDeletion> {
  const { collections, tenant } = deps
  const found = await collections.profiles.get(tenant, id)
  if (found === null) {
    const left = await collections.profileDeletions.get(tenant, id)
    if (left === null) return 'not-found'
    await finishDeletion(deps, left, true)
    return 'deleted'
  }
  const { issuer, subject, firstSignInAt } = found.value
  if (deps.settings.owners.some((owner) => owner.issuer === issuer && owner.subject === subject)) return 'owner'
  await deps.sessions.revoke({ issuer, subject }, context)
  await dropAttachments(deps, id, who, via, false)
  const marker: ProfileDeletionMarker = {
    schema: 1,
    issuer,
    subject,
    firstSignInAt,
    actor: markedActor(who),
    via,
    counted: false,
    startedAt: deps.now(),
  }
  const marked = await markDeletion(deps, id, marker)
  if (await collections.profiles.delete(tenant, id, found.version)) {
    await finishDeletion(deps, marked, true)
    return 'deleted'
  }
  if ((await collections.profiles.get(tenant, id)) !== null) {
    await collections.profileDeletions.delete(tenant, id, marked.version)
    return 'changed'
  }
  // why: another removed the profile beside this deletion and counted it out
  await finishDeletion(deps, marked, false)
  return 'deleted'
}
