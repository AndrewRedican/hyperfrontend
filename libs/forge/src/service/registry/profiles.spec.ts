import type { BaseContext } from '@hyperfrontend/server'
import type { IdentityContext, SessionsOfCaller } from '@hyperfrontend/server/identity'
import type { AuditActor, AuditLog } from '@hyperfrontend/server/store'
import type { ForgeSettings } from '../settings'
import type { ProfileRecord, RegistryCollections } from './documents'
import type { ProfileDeletion, ProfileDeletionDeps } from './profiles'
import { createError } from '@hyperfrontend/immutable-api-utils/built-in-copy/error'
import { httpError } from '@hyperfrontend/server'
import { memoryAuditLog, memoryMetadataStore } from '@hyperfrontend/server/store'
import { describe, expect, it } from '@hyperfrontend/testing'
import { SETTINGS } from '../__test-utils__/service'
import { limitsOf } from '../settings'
import { bumpCounter, registryCollections } from './documents'
import { admitFor, collaborationsOf, deleteProfile, profileIdOf } from './profiles'

const PROFILE = profileIdOf('https://one.test', 'alice')
const RECORD = {
  schema: 1,
  id: 'a'.repeat(32),
  namespace: 'acme',
  name: 'widgets',
  visibility: 'private',
  defaultBranch: 'main',
  description: null,
  pushLimitBytes: 1073741824,
  allowForcePush: false,
  mirror: null,
  createdAt: 0,
  createdBy: 'command',
  sizeBytes: null,
  sizeMeasuredAt: null,
} as const

describe('profileIdOf', () => {
  it('is 32 hexadecimal characters of the pair, and differs between issuers', () => {
    expect([/^[0-9a-f]{32}$/.test(PROFILE), PROFILE === profileIdOf('https://two.test', 'alice')]).toEqual([true, false])
  })
})

describe('collaborationsOf', () => {
  it('reads a confirmed entry and deletes every stray', async () => {
    const collections = registryCollections(memoryMetadataStore())
    await collections.repositories.put('forge', 'acme/widgets', RECORD, null)
    await collections.repositories.put('forge', 'acme/reused', { ...RECORD, id: 'c'.repeat(32), name: 'reused' }, null)
    await collections.collaborators.put('forge', `${'a'.repeat(32)}/${PROFILE}`, { schema: 1, access: 'write', addedAt: 0 }, null)
    await collections.profileAccess.put('forge', `${PROFILE}/${'a'.repeat(32)}`, { schema: 1, access: 'write', path: 'acme/widgets' }, null)
    await collections.profileAccess.put('forge', `${PROFILE}/${'b'.repeat(32)}`, { schema: 1, access: 'read', path: 'acme/reused' }, null)
    await collections.profileAccess.put('forge', `${PROFILE}/${'d'.repeat(32)}`, { schema: 1, access: 'read', path: 'acme/gone' }, null)
    await collections.profileAccess.put('forge', `${PROFILE}/${'c'.repeat(32)}`, { schema: 1, access: 'read', path: 'acme/reused' }, null)
    const found = await collaborationsOf(collections, 'forge', PROFILE)
    const left = (await collections.profileAccess.list('forge')).data.map((entry) => entry.id)
    expect({ found: found.map((entry) => [entry.record.name, entry.access]), left }).toEqual({
      found: [['widgets', 'write']],
      left: [`${PROFILE}/${'a'.repeat(32)}`],
    })
  })
})

const REPOSITORY = 'a'.repeat(32)
const LIVE = '1'.repeat(32)
const EXPIRED = '2'.repeat(32)
const NOW = 1765238400000
const WHO: AuditActor = {
  issuer: 'https://one.test',
  subject: 'owner-1',
  tenant: 'forge',
  credential: { kind: 'session', id: 's1', via: null },
}
const CONTEXT: IdentityContext = { signal: new AbortController().signal, annotate: () => undefined, report: () => undefined }
const ALICE: ProfileRecord = {
  schema: 1,
  issuer: 'https://one.test',
  subject: 'alice',
  name: 'Alice',
  email: 'alice@example.com',
  firstSignInAt: 0,
  lastSignInAt: 0,
}

/** A person's profile with a live and an expired token and one collaboration, and what its deletion is made with. */
interface DeletionBench {
  /** The collections the deletion is handed, which a spec may stand in for. */
  collections: RegistryCollections
  /** The store's own collections. */
  readonly stored: RegistryCollections
  /** The audit log. */
  readonly audit: AuditLog
  /** Every revocation of sessions asked for, with the tokens the store held then. */
  readonly revoked: { caller: SessionsOfCaller; tokens: number }[]
  /** Stands in for the revocation; the bench's own record of it when omitted. */
  revoke?: () => Promise<void>
  /** The instance's settings. */
  settings: ForgeSettings
  /** Deletes the profile through the API. */
  remove(id?: string): Promise<ProfileDeletion>
  /** What is left of the person in the store. */
  left(): Promise<Readonly<Record<string, unknown>>>
  /** The audit's records of an action, by target and detail. */
  audited(action: string): Promise<readonly unknown[]>
}

/**
 * Writes a token's record and its index entry for Alice.
 *
 * @param collections - The store's collections.
 * @param id - The token's id; its digest is the id twice.
 * @param expiresAt - When it stops working.
 */
async function writeToken(collections: RegistryCollections, id: string, expiresAt: number): Promise<void> {
  await collections.tokens.put(
    'forge',
    `${id}${id}`,
    {
      schema: 1,
      id,
      profile: PROFILE,
      issuer: ALICE.issuer,
      subject: 'alice',
      name: 'laptop',
      scopes: ['git:read'],
      createdAt: 0,
      expiresAt,
    },
    null
  )
  await collections.tokenOwners.put('forge', `${PROFILE}/${id}`, { schema: 1, digest: `${id}${id}` }, null)
}

/**
 * Builds a deletion bench: Alice's profile, counted, a live token, an expired one, and a collaboration on one repository.
 *
 * @returns Alice's records, the deletion over them, and what reads them back.
 */
async function deletionBench(): Promise<DeletionBench> {
  const stored = registryCollections(memoryMetadataStore())
  const audit = memoryAuditLog()
  await stored.counters.put('forge', 'instance', { schema: 1, repositories: 1, profiles: 1, instance: 'f'.repeat(32) }, null)
  await stored.profiles.put('forge', PROFILE, ALICE, null)
  await writeToken(stored, LIVE, NOW + 86400000)
  await writeToken(stored, EXPIRED, NOW - 86400000)
  await stored.repositories.put('forge', 'acme/widgets', RECORD, null)
  await stored.collaborators.put('forge', `${REPOSITORY}/${PROFILE}`, { schema: 1, access: 'write', addedAt: 0 }, null)
  await stored.profileAccess.put('forge', `${PROFILE}/${REPOSITORY}`, { schema: 1, access: 'write', path: 'acme/widgets' }, null)
  const bench: DeletionBench = {
    collections: stored,
    stored,
    audit,
    revoked: [],
    settings: SETTINGS,
    remove: (id = PROFILE) => {
      const deps: ProfileDeletionDeps = {
        collections: bench.collections,
        tenant: 'forge',
        settings: bench.settings,
        audit,
        now: () => NOW,
        sessions: {
          revoke: async (caller) => {
            if (bench.revoke !== undefined) return bench.revoke()
            bench.revoked.push({ caller: caller as SessionsOfCaller, tokens: (await stored.tokens.list('forge')).data.length })
          },
        },
      }
      return deleteProfile(deps, id, WHO, 'api', CONTEXT)
    },
    left: async () => ({
      profile: (await stored.profiles.get('forge', PROFILE))?.value.subject ?? null,
      profiles: (await stored.counters.get('forge', 'instance'))?.value.profiles,
      tokens: (await stored.tokens.list('forge')).data.map((document) => document.value.id),
      entries: (await stored.tokenOwners.list('forge')).data.map((document) => document.id),
      collaborators: (await stored.collaborators.list('forge')).data.map((document) => document.id),
      access: (await stored.profileAccess.list('forge')).data.map((document) => document.id),
    }),
    audited: async (action) =>
      (await audit.read('forge', { limit: 200 })).data
        .filter((record) => record.action === action)
        .map((record) => ({ target: record.target, detail: record.detail })),
  }
  return bench
}

const GONE = { profile: null, profiles: 0, tokens: [], entries: [], collaborators: [], access: [] }

describe('deleteProfile', () => {
  it('revokes every session of the person before anything else', async () => {
    const bench = await deletionBench()
    await bench.remove()
    expect(bench.revoked).toEqual([{ caller: { issuer: 'https://one.test', subject: 'alice' }, tokens: 2 }])
  })

  it("deletes the person's live tokens and their index entries", async () => {
    const bench = await deletionBench()
    await bench.remove()
    const { tokens, entries } = await bench.left()
    expect([tokens, entries].flat()).not.toContainEqual(expect.stringContaining(LIVE))
  })

  it("deletes the person's expired tokens too", async () => {
    const bench = await deletionBench()
    await bench.remove()
    const { tokens, entries } = await bench.left()
    expect([tokens, entries].flat()).not.toContainEqual(expect.stringContaining(EXPIRED))
  })

  it('deletes an index entry whose token is already gone', async () => {
    const bench = await deletionBench()
    await bench.stored.tokenOwners.put('forge', `${PROFILE}/${'3'.repeat(32)}`, { schema: 1, digest: 'f'.repeat(64) }, null)
    await bench.remove()
    expect((await bench.left())['entries']).toEqual([])
  })

  it('deletes every token of the person, past a page of the index', async () => {
    const bench = await deletionBench()
    for (let index = 0; index < 201; index++) await writeToken(bench.stored, `${index}`.padStart(32, '0'), NOW)
    await bench.remove()
    expect((await bench.left())['tokens']).toEqual([])
  })

  it('audits each token it deletes as token.revoke', async () => {
    const bench = await deletionBench()
    await bench.remove()
    expect(await bench.audited('token.revoke')).toEqual([
      { target: EXPIRED, detail: { profile: PROFILE, scopes: 'git:read', 'expires-at': NOW - 86400000, via: 'api' } },
      { target: LIVE, detail: { profile: PROFILE, scopes: 'git:read', 'expires-at': NOW + 86400000, via: 'api' } },
    ])
  })

  it('removes each collaboration, forward and reverse', async () => {
    const bench = await deletionBench()
    await bench.remove()
    const { collaborators, access } = await bench.left()
    expect({ collaborators, access }).toEqual({ collaborators: [], access: [] })
  })

  it('removes a reverse entry whose forward one is gone', async () => {
    const bench = await deletionBench()
    await bench.stored.profileAccess.put('forge', `${PROFILE}/${'b'.repeat(32)}`, { schema: 1, access: 'read', path: 'acme/gone' }, null)
    await bench.remove()
    expect((await bench.left())['access']).toEqual([])
  })

  it('audits each collaboration it removes as collaborator.delete', async () => {
    const bench = await deletionBench()
    await bench.remove()
    expect(await bench.audited('collaborator.delete')).toEqual([{ target: REPOSITORY, detail: { profile: PROFILE } }])
  })

  it('deletes the profile and counts it out', async () => {
    const bench = await deletionBench()
    await bench.remove()
    expect(await bench.left()).toEqual(GONE)
  })

  it('audits the deletion as profile.delete with the issuer and the subject, and neither the name nor the email', async () => {
    const bench = await deletionBench()
    await bench.remove()
    expect(await bench.audited('profile.delete')).toEqual([
      { target: PROFILE, detail: { issuer: 'https://one.test', subject: 'alice', via: 'api' } },
    ])
  })

  it('answers not-found for an id with no profile, and does nothing', async () => {
    const bench = await deletionBench()
    expect({ answer: await bench.remove('c'.repeat(32)), revoked: bench.revoked }).toEqual({ answer: 'not-found', revoked: [] })
  })

  it('answers owner for an owner the settings list, and does nothing', async () => {
    const bench = await deletionBench()
    bench.settings = { ...SETTINGS, owners: [{ issuer: 'https://one.test', subject: 'alice' }] }
    expect({ answer: await bench.remove(), revoked: bench.revoked }).toEqual({ answer: 'owner', revoked: [] })
  })

  it('deletes a profile that shares only its subject with an owner', async () => {
    const bench = await deletionBench()
    bench.settings = { ...SETTINGS, owners: [{ issuer: 'https://two.test', subject: 'alice' }] }
    expect(await bench.remove()).toBe('deleted')
  })

  it('answers changed when the profile was written beside it, and keeps it', async () => {
    const bench = await deletionBench()
    bench.collections = {
      ...bench.stored,
      profiles: {
        ...bench.stored.profiles,
        delete: async (tenant, id, version) => {
          await bench.stored.profiles.put(tenant, id, { ...ALICE, lastSignInAt: NOW }, version)
          return bench.stored.profiles.delete(tenant, id, version)
        },
      },
    }
    const answer = await bench.remove()
    expect({ answer, profile: (await bench.left())['profile'] }).toEqual({ answer: 'changed', profile: 'alice' })
  })

  it('finishes a deletion that a failure cut, when it is repeated', async () => {
    const bench = await deletionBench()
    bench.collections = {
      ...bench.stored,
      collaborators: {
        ...bench.stored.collaborators,
        delete: () => Promise.reject(createError('cut')),
      },
    }
    await bench.remove().catch(() => undefined)
    bench.collections = bench.stored
    const answer = await bench.remove()
    expect({ answer, left: await bench.left() }).toEqual({ answer: 'deleted', left: GONE })
  })

  it('does nothing more when the store refuses the revocation', async () => {
    const bench = await deletionBench()
    bench.revoke = () => Promise.reject(httpError(503, 'identity-unavailable'))
    await bench.remove().catch(() => undefined)
    const { profile, tokens, access } = await bench.left()
    expect({ profile, tokens, access }).toEqual({ profile: 'alice', tokens: [LIVE, EXPIRED], access: [`${PROFILE}/${REPOSITORY}`] })
  })

  it('removes a token written after its walk, before the profile went', async () => {
    const bench = await deletionBench()
    bench.collections = {
      ...bench.stored,
      profiles: {
        ...bench.stored.profiles,
        delete: async (tenant, id, version) => {
          await writeToken(bench.stored, '4'.repeat(32), NOW + 86400000)
          return bench.stored.profiles.delete(tenant, id, version)
        },
      },
    }
    await bench.remove()
    expect((await bench.left())['tokens']).toEqual([])
  })

  it('removes a collaboration whose grant was still being written during its first walk', async () => {
    const bench = await deletionBench()
    const grant = await bench.stored.collaborators.get('forge', `${REPOSITORY}/${PROFILE}`)
    await bench.stored.collaborators.delete('forge', `${REPOSITORY}/${PROFILE}`, grant?.version ?? 0)
    bench.collections = {
      ...bench.stored,
      profiles: {
        ...bench.stored.profiles,
        delete: async (tenant, id, version) => {
          // how: the grant wrote its reverse entry before the first walk and writes its forward entry only now
          await bench.stored.collaborators.put(tenant, `${REPOSITORY}/${PROFILE}`, { schema: 1, access: 'write', addedAt: 0 }, null)
          return bench.stored.profiles.delete(tenant, id, version)
        },
      },
    }
    await bench.remove()
    expect((await bench.left())['collaborators']).toEqual([])
  })

  it('answers deleted for a profile gone by step 4, recorded and not counted again', async () => {
    const bench = await deletionBench()
    bench.collections = {
      ...bench.stored,
      profiles: {
        ...bench.stored.profiles,
        delete: async (tenant, id, version) => {
          await bench.stored.profiles.delete(tenant, id, version)
          return false
        },
      },
    }
    const answer = await bench.remove()
    expect({ answer, profiles: (await bench.left())['profiles'], audited: await bench.audited('profile.delete') }).toEqual({
      answer: 'deleted',
      profiles: 1,
      audited: [{ target: PROFILE, detail: { issuer: 'https://one.test', subject: 'alice', via: 'api' } }],
    })
  })

  it('audits only the deletions it won', async () => {
    const bench = await deletionBench()
    const lost = async (real: () => Promise<boolean>): Promise<boolean> => {
      await real()
      return false
    }
    bench.collections = {
      ...bench.stored,
      tokens: {
        ...bench.stored.tokens,
        delete: (tenant, id, version) =>
          id === `${LIVE}${LIVE}`
            ? lost(() => bench.stored.tokens.delete(tenant, id, version))
            : bench.stored.tokens.delete(tenant, id, version),
      },
      collaborators: {
        ...bench.stored.collaborators,
        delete: (tenant, id, version) => lost(() => bench.stored.collaborators.delete(tenant, id, version)),
      },
    }
    await bench.remove()
    expect({
      tokens: (await bench.audited('token.revoke')).map((record) => (record as { target: string }).target),
      collaborators: await bench.audited('collaborator.delete'),
    }).toEqual({ tokens: [EXPIRED], collaborators: [] })
  })
})

describe('admitFor', () => {
  /**
   * Builds the admit function of the specs' provider over collections a spec may stand in for.
   *
   * @param collections - The collections it writes.
   * @returns The admit function, called with Alice's claims.
   */
  const admitAlice = (collections: RegistryCollections) => () =>
    admitFor({
      collections,
      tenant: 'forge',
      settings: SETTINGS,
      limits: limitsOf(SETTINGS),
      audit: memoryAuditLog(),
      now: () => NOW,
      provider: SETTINGS.signIn[0] as ForgeSettings['signIn'][number],
    })({ sub: 'alice' }, {} as BaseContext)

  /**
   * Builds the store's collections with Alice counted, and her profile when asked.
   *
   * @param profile - Whether her profile is written.
   * @returns The collections.
   */
  const seeded = async (profile: boolean): Promise<RegistryCollections> => {
    const stored = registryCollections(memoryMetadataStore())
    await stored.counters.put(
      'forge',
      'instance',
      { schema: 1, repositories: 0, profiles: profile ? 1 : 0, instance: 'f'.repeat(32) },
      null
    )
    if (profile) await stored.profiles.put('forge', PROFILE, ALICE, null)
    return stored
  }

  it('creates a new profile, counted, when a deletion beside the sign-in removed the one it read', async () => {
    const stored = await seeded(true)
    let deleted = false
    const admit = admitAlice({
      ...stored,
      profiles: {
        ...stored.profiles,
        put: async (tenant, id, value, version) => {
          if (!deleted && version !== null) {
            deleted = true
            await stored.profiles.delete(tenant, id, version)
            await bumpCounter(stored.counters, tenant, 'profiles', -1, null)
          }
          return stored.profiles.put(tenant, id, value, version)
        },
      },
    })
    await admit()
    expect({
      firstSignInAt: (await stored.profiles.get('forge', PROFILE))?.value.firstSignInAt,
      profiles: (await stored.counters.get('forge', 'instance'))?.value.profiles,
    }).toEqual({ firstSignInAt: NOW, profiles: 1 })
  })

  it('refuses the sign-in after a second lost race', async () => {
    const stored = await seeded(true)
    const admit = admitAlice({ ...stored, profiles: { ...stored.profiles, put: async () => null } })
    expect(await admit()).toBeNull()
  })

  it('gives the count back when its create loses', async () => {
    const stored = await seeded(false)
    const admit = admitAlice({
      ...stored,
      profiles: {
        ...stored.profiles,
        put: async (tenant, id, value, version) => {
          if (version === null) await stored.profiles.put(tenant, id, ALICE, null)
          return stored.profiles.put(tenant, id, value, version)
        },
      },
    })
    await admit()
    expect((await stored.counters.get('forge', 'instance'))?.value.profiles).toBe(0)
  })
})
