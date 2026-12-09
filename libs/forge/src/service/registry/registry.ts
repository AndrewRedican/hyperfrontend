/* lint-disable workspace/lib-require-jsdoc-example */
import type { MetadataDocument } from '@hyperfrontend/server/store'
import type { ForgeJobs } from '../jobs'
import type { Preparation, PrepareStep } from '../prepare'
import type { ForgeRuntime } from '../runtime'
import type { RegistryCollections, RepositoryRecord } from './documents'
import type { TransferCounts, WriteLocks } from './lock'
import type { Repositories } from './repositories'
import type { TokenService } from './tokens'
import { freeze } from '@hyperfrontend/immutable-api-utils/built-in-copy/object'
import { createJobs } from '../jobs'
import { createPreparation } from '../prepare'
import { tokenPrefixOf } from '../settings'
import { registryCollections } from './documents'
import { createTransferCounts, createWriteLocks } from './lock'
import { createRepositories } from './repositories'
import { createTokenService } from './tokens'

/** The registry of an instance and everything that works on it. */
export interface Registry {
  /** Every collection. */
  readonly collections: RegistryCollections
  /** The write locks. */
  readonly locks: WriteLocks
  /** The transfers in flight per repository. */
  readonly transfers: TransferCounts
  /** Creation, change and deletion. */
  readonly repositories: Repositories
  /** Tokens. */
  readonly tokens: TokenService
  /** The two queues. */
  readonly jobs: ForgeJobs
  /** The boot's preparation and its gate. */
  readonly preparation: Preparation
  /** Finds a repository by its path; a closing one reads as unknown. */
  find(namespace: string, name: string): Promise<MetadataDocument<RepositoryRecord> | null>
}

/**
 * Builds the registry of a started instance, and reads what the boot's preparation will walk.
 *
 * @param runtime - The running instance.
 * @param steps - What the preparation does to each repository beside its configuration.
 * @returns The registry, its preparation not run yet.
 */
export async function createRegistry(runtime: ForgeRuntime, steps: readonly PrepareStep[]): Promise<Registry> {
  const collections = registryCollections(runtime.stores.metadata)
  const locks = createWriteLocks(runtime.clock)
  const transfers = createTransferCounts()
  const repositories = createRepositories({ runtime, collections, locks, transfers })
  const preparation = await createPreparation({ runtime, collections, locks, configure: repositories.configure, steps })
  return freeze({
    collections,
    locks,
    transfers,
    repositories,
    preparation,
    jobs: createJobs(runtime.stores.jobs, runtime.tenant),
    tokens: createTokenService({
      collections,
      tenant: runtime.tenant,
      settings: runtime.settings,
      prefix: tokenPrefixOf(runtime.settings),
      audit: runtime.stores.audit,
      now: runtime.now,
    }),
    find: async (namespace: string, name: string) => {
      const found = await collections.repositories.get(runtime.tenant, `${namespace}/${name}`)
      return found === null || runtime.git.closing(found.value.id) ? null : found
    },
  })
}
