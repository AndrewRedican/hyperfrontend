/* lint-disable workspace/lib-require-jsdoc-example */
import type { Admit } from '@hyperfrontend/server/identity'
import type { AuditLog } from '@hyperfrontend/server/store'
import type { ResolvedLimits, ForgeProvider, ForgeSettings } from '../settings'
import type { Access, ProfileRecord, RegistryCollections, RepositoryRecord } from './documents'
import { createHash } from 'node:crypto'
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
 * profile past the limit is refused, owners excepted; the sign-in is audited.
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
    const existing = await collections.profiles.get(tenant, id)
    if (existing !== null) {
      await collections.profiles.put(tenant, id, { ...existing.value, name, email, lastSignInAt: at }, existing.version)
    } else {
      const owner = settings.owners.some((entry) => entry.issuer === provider.issuer && entry.subject === subject)
      if (!(await bumpCounter(collections.counters, tenant, 'profiles', 1, owner ? null : limits.profiles))) return null
      const profile: ProfileRecord = { schema: 1, issuer: provider.issuer, subject, name, email, firstSignInAt: at, lastSignInAt: at }
      await collections.profiles.put(tenant, id, profile, null)
    }
    await deps.audit.append(tenant, AUDIT.signIn(provider.issuer, subject, tenant, provider.name, id, existing === null))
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
