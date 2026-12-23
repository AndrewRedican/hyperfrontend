import type { IdentityContext } from '@hyperfrontend/server/identity'
import type { AuditActor, AuditLog, MetadataDocument } from '@hyperfrontend/server/store'
import type { ProfileDeletionMarker, ProfileRecord, RegistryCollections } from './documents'
import type { ProfileDeletion } from './profiles'
import { createError } from '@hyperfrontend/immutable-api-utils/built-in-copy/error'
import { memoryAuditLog, memoryMetadataStore } from '@hyperfrontend/server/store'
import { describe, expect, it } from '@hyperfrontend/testing'
import { SETTINGS } from '../__test-utils__/service'
import { registryCollections } from './documents'
import { deleteProfile, finishDeletions, profileIdOf } from './profiles'

const PROFILE = profileIdOf('https://one.test', 'alice')
const NOW = 1765238400000
const DAY_MS = 86400000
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
  email: null,
  firstSignInAt: 0,
  lastSignInAt: 0,
}
const MARKER: ProfileDeletionMarker = {
  schema: 1,
  issuer: 'https://one.test',
  subject: 'alice',
  firstSignInAt: 0,
  actor: { issuer: 'https://one.test', subject: 'owner-1', tenant: 'forge', kind: 'session', id: 's1', via: null },
  via: 'api',
  counted: false,
  startedAt: NOW,
}

/** Alice's profile among three counted, and what deletes it and reads the store back. */
interface MarkerBench {
  /** The collections the deletion is handed, which a spec may stand in for. */
  collections: RegistryCollections
  /** The store's own collections. */
  readonly stored: RegistryCollections
  /** The audit log the deletion is handed, which a spec may stand in for. */
  audit: AuditLog
  /** Deletes Alice's profile through the API, asked for by an owner or by whom a spec names. */
  remove(who?: AuditActor): Promise<ProfileDeletion>
  /** Runs maintenance's walk of the markers. */
  finish(now?: number, signal?: AbortSignal): Promise<void>
  /** The profiles counted, the markers left, the `profile.delete` records and the tokens' index entries. */
  left(): Promise<Readonly<Record<string, unknown>>>
}

/**
 * Builds a marker bench: Alice's profile, the counter at 3, and one index entry of a token of hers.
 *
 * @param profile - Whether Alice's profile is written.
 * @returns Alice's records, the deletion and the walk over them, and what reads them back.
 */
async function markerBench(profile = true): Promise<MarkerBench> {
  const stored = registryCollections(memoryMetadataStore())
  const own = memoryAuditLog()
  await stored.counters.put('forge', 'instance', { schema: 1, repositories: 0, profiles: 3, instance: 'f'.repeat(32) }, null)
  if (profile) await stored.profiles.put('forge', PROFILE, ALICE, null)
  await stored.tokenOwners.put('forge', `${PROFILE}/${'1'.repeat(32)}`, { schema: 1, digest: 'gone' }, null)
  const bench: MarkerBench = {
    collections: stored,
    stored,
    audit: own,
    remove: (who = WHO) =>
      deleteProfile(
        {
          collections: bench.collections,
          tenant: 'forge',
          settings: SETTINGS,
          audit: bench.audit,
          now: () => NOW,
          sessions: { revoke: async () => undefined },
        },
        PROFILE,
        who,
        'api',
        CONTEXT
      ),
    finish: (now = NOW, signal = new AbortController().signal) =>
      finishDeletions({ collections: bench.collections, tenant: 'forge', audit: bench.audit }, now, signal),
    left: async () => ({
      profiles: (await stored.counters.get('forge', 'instance'))?.value.profiles,
      markers: (await stored.profileDeletions.list('forge')).data.length,
      records: (await own.read('forge', { action: 'profile.delete' })).data.length,
      entries: (await stored.tokenOwners.list('forge')).data.length,
    }),
  }
  return bench
}

/**
 * Stands in for the markers' writes, with the store's own at hand.
 *
 * @param bench - The bench whose collections are replaced.
 * @param put - The stand-in.
 */
function onMarkerPut(
  bench: MarkerBench,
  put: (value: ProfileDeletionMarker, real: () => Promise<MetadataDocument<ProfileDeletionMarker> | null>) => Promise<unknown>
): void {
  const markers = bench.stored.profileDeletions
  bench.collections = {
    ...bench.stored,
    profileDeletions: {
      ...markers,
      put: (tenant, id, value, version) =>
        put(value, () => markers.put(tenant, id, value, version)) as Promise<MetadataDocument<ProfileDeletionMarker> | null>,
    },
  }
}

describe('deleteProfile and its marker', () => {
  it('leaves no marker after a deletion it finished', async () => {
    const bench = await markerBench()
    await bench.remove()
    expect((await bench.left())['markers']).toBe(0)
  })

  it('finishes a deletion cut after its profile went when it is repeated, counted once and recorded', async () => {
    const bench = await markerBench()
    const own = bench.audit
    bench.audit = { ...own, append: () => Promise.reject(createError('cut')) }
    await bench.remove().catch(() => undefined)
    bench.audit = own
    const answer = await bench.remove()
    expect({ answer, left: await bench.left() }).toEqual({ answer: 'deleted', left: { profiles: 2, markers: 0, records: 1, entries: 0 } })
  })

  it('keeps an actor whose credential names no gateway key as one with none', async () => {
    const bench = await markerBench()
    bench.audit = { ...bench.audit, append: () => Promise.reject(createError('cut')) }
    await bench.remove({ ...WHO, credential: { kind: 'session', id: 's1' } }).catch(() => undefined)
    const marker = await bench.stored.profileDeletions.get('forge', PROFILE)
    expect(marker?.value.actor.via).toBeNull()
  })

  it('answers not-found for a repeat once the deletion is finished', async () => {
    const bench = await markerBench()
    await bench.remove()
    expect(await bench.remove()).toBe('not-found')
  })

  it('records a deletion whose profile another removed beside it, and counts it not', async () => {
    const bench = await markerBench()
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
    await bench.remove()
    expect(await bench.left()).toEqual({ profiles: 3, markers: 0, records: 1, entries: 0 })
  })

  it('removes its marker when the profile was written beside it', async () => {
    const bench = await markerBench()
    bench.collections = { ...bench.stored, profiles: { ...bench.stored.profiles, delete: async () => false } }
    const answer = await bench.remove()
    expect({ answer, markers: (await bench.left())['markers'] }).toEqual({ answer: 'changed', markers: 0 })
  })

  it('writes its marker over one an earlier try left', async () => {
    const bench = await markerBench()
    await bench.stored.profileDeletions.put('forge', PROFILE, { ...MARKER, startedAt: 0 }, null)
    await bench.remove()
    expect(await bench.left()).toEqual({ profiles: 2, markers: 0, records: 1, entries: 0 })
  })

  it('reads again when its marker is written beside it', async () => {
    const bench = await markerBench()
    let lost = false
    onMarkerPut(bench, (_value, real) => (lost ? real() : ((lost = true), Promise.resolve(null))))
    expect(await bench.remove()).toBe('deleted')
  })

  it('answers busy when its marker is written beside it eight times', async () => {
    const bench = await markerBench()
    onMarkerPut(bench, () => Promise.resolve(null))
    await expect(bench.remove()).rejects.toMatchObject({ status: 503, code: 'busy' })
  })

  it('counts nothing when another claimed the count beside it', async () => {
    const bench = await markerBench()
    onMarkerPut(bench, async (value, real) => {
      if (!value.counted) return real()
      // how: another finisher's claim lands first, so this one's compare is lost
      const earlier = await bench.stored.profileDeletions.get('forge', PROFILE)
      await bench.stored.profileDeletions.put('forge', PROFILE, value, earlier?.version ?? null)
      return null
    })
    await bench.remove()
    expect((await bench.left())['profiles']).toBe(3)
  })

  it('records nothing when another finished the deletion beside it', async () => {
    const bench = await markerBench()
    onMarkerPut(bench, async (value, real) => {
      if (!value.counted) return real()
      const earlier = await bench.stored.profileDeletions.get('forge', PROFILE)
      await bench.stored.profileDeletions.delete('forge', PROFILE, earlier?.version ?? 0)
      return null
    })
    await bench.remove()
    expect((await bench.left())['records']).toBe(0)
  })

  it('answers busy when its claim on the count is lost eight times', async () => {
    const bench = await markerBench()
    onMarkerPut(bench, (value, real) => (value.counted ? Promise.resolve(null) : real()))
    await expect(bench.remove()).rejects.toMatchObject({ status: 503, code: 'busy' })
  })
})

describe('finishDeletions', () => {
  it('finishes a deletion whose profile went: counted once, recorded, walked and unmarked', async () => {
    const bench = await markerBench(false)
    await bench.stored.profileDeletions.put('forge', PROFILE, MARKER, null)
    await bench.finish()
    expect(await bench.left()).toEqual({ profiles: 2, markers: 0, records: 1, entries: 0 })
  })

  it('finishes a deletion whose id a later sign-in took, and keeps what the new profile holds', async () => {
    const bench = await markerBench()
    await bench.stored.profileDeletions.put('forge', PROFILE, { ...MARKER, firstSignInAt: 5 }, null)
    await bench.finish()
    expect(await bench.left()).toEqual({ profiles: 2, markers: 0, records: 1, entries: 1 })
  })

  it('removes a marker more than a day old whose profile is still the one it named', async () => {
    const bench = await markerBench()
    await bench.stored.profileDeletions.put('forge', PROFILE, MARKER, null)
    await bench.finish(NOW + DAY_MS + 1)
    expect(await bench.left()).toEqual({ profiles: 3, markers: 0, records: 0, entries: 1 })
  })

  it('keeps a marker a day old or younger whose profile is still the one it named', async () => {
    const bench = await markerBench()
    await bench.stored.profileDeletions.put('forge', PROFILE, MARKER, null)
    await bench.finish(NOW + DAY_MS)
    expect((await bench.left())['markers']).toBe(1)
  })

  it('stops before the next marker when it is told to', async () => {
    const bench = await markerBench(false)
    await bench.stored.profileDeletions.put('forge', PROFILE, MARKER, null)
    await bench.finish(NOW, AbortSignal.abort())
    expect((await bench.left())['markers']).toBe(1)
  })

  it('walks every page of the markers', async () => {
    const bench = await markerBench(false)
    for (let index = 0; index < 201; index++) {
      await bench.stored.profileDeletions.put('forge', index.toString(16).padStart(32, '0'), MARKER, null)
    }
    await bench.finish()
    expect((await bench.left())['markers']).toBe(0)
  })
})
