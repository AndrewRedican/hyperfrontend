import type { ScheduleOptions } from '@hyperfrontend/server'
import type { ProfileRecord, RegistryCollections, RepositoryRecord } from '../registry/documents'
import type { Registry } from '../registry/registry'
import type { TokenService } from '../registry/tokens'
import type { ForgeRuntime } from '../runtime'
import type { ForgeLimits, ForgeOwner } from '../settings'
import type { MirrorBench, MirrorBenchSetup } from './mirrors'
import { createError } from '@hyperfrontend/immutable-api-utils/built-in-copy/error'
import { maintenanceSchedule } from '../maintenance'
import { refsRecorder } from '../pushes/record'
import { createTransferCounts } from '../registry/lock'
import { createRepositories } from '../registry/repositories'
import { createTokenService } from '../registry/tokens'
import { limitsOf } from '../settings'
import { mirrorBench } from './mirrors'

/** What a spec may change about the bench. */
export interface MaintenanceBenchSetup extends Omit<MirrorBenchSetup, 'settings'> {
  /** The settings' limits; each its default when omitted. */
  readonly limits?: ForgeLimits
  /** The settings' owners; none when omitted. */
  readonly owners?: readonly ForgeOwner[]
  /** Stands in for the token service's reading of a person's live tokens, with the service's own at hand; the service's own when omitted. */
  readonly liveOf?: (profile: string, real: TokenService['liveOf']) => ReturnType<TokenService['liveOf']>
  /** Stands in for the schedule's deletion of a token's record or of its index entry, with the store's own at hand; the store's own when omitted. */
  readonly deleting?: TokenDeletion
}

/** A stand-in for the deletion of one document of the tokens or of their index, which may call the store's own. */
export type TokenDeletion = (collection: 'tokens' | 'tokenOwners', id: string, real: () => Promise<boolean>) => Promise<boolean>

/** The maintenance schedule over real Git, memory stores and a hand clock. */
export interface MaintenanceBench {
  /** The bench it stands on: the data directory, a working tree, the clock, the events and every Git call. */
  readonly bench: MirrorBench
  /** The runtime the schedule was built on. */
  readonly runtime: ForgeRuntime
  /** The registry's parts the schedule uses, with its creation and deletion of repositories and its tokens. */
  readonly registry: Registry
  /** The schedule. */
  readonly schedule: ScheduleOptions
  /** Runs one turn, under a signal of the spec's when given. */
  turn(signal?: AbortSignal): Promise<void>
  /** Reads a repository's record as the store holds it now, or `null`. */
  stored(name: string): Promise<RepositoryRecord | null>
  /** Writes a profile and counts it, as a first sign-in does. */
  profile(id: string, record: Partial<ProfileRecord>): Promise<void>
  /** Writes that many files in one commit on `main` of a bare repository, every object of it loose, by one `git fast-import` that unpacks what it imports. */
  loose(directory: string, files: number): Promise<void>
}

/**
 * Builds the maintenance schedule over what a running instance gives it, with real Git: the mirror bench's data directory, stores and
 * clock, the registry's own creation and deletion of repositories, and its token service. A spec drives single turns.
 *
 * @param setup - The spec's directory, and what differs from the bench's own.
 * @returns The schedule with everything it touches.
 *
 * @example One turn over a repository
 * ```typescript
 * const { bench, turn, stored } = await maintenanceBench({ root: temp.path })
 * await bench.repository('widgets', null)
 * await turn()
 * const measured = (await stored('widgets'))?.sizeBytes
 * ```
 */
export async function maintenanceBench(setup: MaintenanceBenchSetup): Promise<MaintenanceBench> {
  const { limits, owners, liveOf, deleting, ...rest } = setup
  const bench = await mirrorBench({
    ...rest,
    settings: () => ({ owners: owners ?? [], ...(limits === undefined ? {} : { limits }) }),
  })
  const runtime = { ...bench.runtime, limits: limitsOf(bench.runtime.settings) } as ForgeRuntime
  const { collections, locks } = bench.registry
  const tokens = createTokenService({
    collections,
    tenant: runtime.tenant,
    settings: runtime.settings,
    prefix: 'forge_',
    audit: runtime.stores.audit,
    now: runtime.now,
  })
  const watched = <Name extends 'tokens' | 'tokenOwners'>(name: Name): RegistryCollections[Name] =>
    ({
      ...collections[name],
      delete: (tenant: string, id: string, version: number) =>
        deleting === undefined
          ? collections[name].delete(tenant, id, version)
          : deleting(name, id, () => collections[name].delete(tenant, id, version)),
    }) as RegistryCollections[Name]
  const registry = {
    ...bench.registry,
    collections: { ...collections, tokens: watched('tokens'), tokenOwners: watched('tokenOwners') },
    repositories: createRepositories({ runtime, collections, locks, transfers: createTransferCounts() }),
    tokens: liveOf === undefined ? tokens : { ...tokens, liveOf: (profile: string) => liveOf(profile, tokens.liveOf) },
  } as Registry
  await collections.counters.put(runtime.tenant, 'instance', { schema: 1, repositories: 0, profiles: 0, instance: 'f'.repeat(32) }, null)
  const schedule = maintenanceSchedule(runtime, registry, refsRecorder(runtime, registry))
  return {
    bench,
    runtime,
    registry,
    schedule,
    turn: (signal) => bench.turn(schedule, signal),
    stored: async (name) => (await collections.repositories.get(runtime.tenant, `acme/${name}`))?.value ?? null,
    profile: async (id, record) => {
      const counters = await collections.counters.get(runtime.tenant, 'instance')
      if (counters === null) throw createError('the bench lost its counters')
      await collections.counters.put(
        runtime.tenant,
        'instance',
        { ...counters.value, profiles: counters.value.profiles + 1 },
        counters.version
      )
      await collections.profiles.put(
        runtime.tenant,
        id,
        { schema: 1, issuer: 'https://one.test', subject: id, name: null, email: null, firstSignInAt: 0, lastSignInAt: 0, ...record },
        null
      )
    },
    loose: async (directory, files) => {
      const lines = ['commit refs/heads/main', 'committer Spec <spec@example.com> 1765238400 +0000', 'data 5', 'many']
      for (let index = 0; index < files; index++) {
        const content = `loose object ${index}`
        lines.push(`M 100644 inline f${index}.txt`, `data ${content.length + 1}`, content)
      }
      // how: below the limit given here `fast-import` unpacks its pack into loose objects, so one call writes them all
      const outcome = await bench.client.run(
        ['-c', 'fastimport.unpackLimit=1000000', '--git-dir', directory, 'fast-import', '--quiet'],
        null,
        setup.root,
        `${lines.join('\n')}\n\n`
      )
      if (outcome.code !== 0) throw createError(`the bench could not write loose objects: ${outcome.stderr}`)
    },
  }
}
