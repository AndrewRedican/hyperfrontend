import type { MetadataStore } from '@hyperfrontend/server/store'
import type { Trust } from '../identity/trust'
import { createMap } from '@hyperfrontend/immutable-api-utils/built-in-copy/map'
import { createSet } from '@hyperfrontend/immutable-api-utils/built-in-copy/set'

/** The names of the projects a tenant holds a document of, which are the only names a badge is drawn from the store for. */
export interface HeldNames {
  /** Whether the tenant holds a `status` document of the project. */
  hasStatus(tenant: string, project: string): boolean
  /** Whether the tenant holds a `coverage` document of the project on its coverage leg. */
  hasCoverage(tenant: string, project: string): boolean
  /** Lists the names of each public tenant from the store, page by page. */
  load(metadata: MetadataStore, tenants: readonly string[]): Promise<void>
  /** Wraps a store so that every document of either kind it writes adds its name. */
  watch(metadata: MetadataStore): MetadataStore
}

// note: how many documents one page of the boot's listing reads
const PAGE = 200

/**
 * Keeps the names of the projects each public tenant holds a `status` document of, and a `coverage` document of on the tenant's coverage
 * leg. They are listed from the store at boot and added to by every write that stores such a document; none is ever removed, as the
 * documents never are. Only an authenticated write stores a document, so only one adds a name, and a badge asked for any other name is
 * answered without reading the store.
 *
 * @param trust - Which tenants anyone may read, and each one's coverage leg.
 * @returns The names, empty until loaded.
 *
 * @example The names a service holds after one main run
 * ```typescript
 * declare const trust: Trust
 * declare const metadata: MetadataStore
 *
 * const held = heldNames(trust)
 * await held.load(metadata, ['acme-app'])
 * held.hasStatus('acme-app', 'lib-forge') // => true once a main run wrote its status
 * ```
 */
export function heldNames(trust: Trust): HeldNames {
  const statuses = createMap<string, Set<string>>()
  const coverages = createMap<string, Set<string>>()
  const namesOf = (table: Map<string, Set<string>>, tenant: string): Set<string> => {
    const found = table.get(tenant) ?? createSet<string>()
    table.set(tenant, found)
    return found
  }
  // why: a coverage document's id is `<leg>/<project>`, and only the coverage leg's are drawn
  const add = (tenant: string, collection: string, id: string): void => {
    if (!trust.isPublic(tenant)) return
    if (collection === 'status') namesOf(statuses, tenant).add(id)
    const prefix = `${trust.coverageLeg(tenant)}/`
    if (collection === 'coverage' && id.startsWith(prefix)) namesOf(coverages, tenant).add(id.slice(prefix.length))
  }
  const listAll = async (metadata: MetadataStore, tenant: string, collection: 'status' | 'coverage'): Promise<void> => {
    let after: string | undefined
    do {
      const page = await metadata.list(
        tenant,
        collection,
        after === undefined ? { prefix: '', limit: PAGE } : { prefix: '', limit: PAGE, after }
      )
      for (const document of page.data) add(tenant, collection, document.id)
      after = page.after
    } while (after !== undefined)
  }
  return {
    hasStatus: (tenant, project) => statuses.get(tenant)?.has(project) === true,
    hasCoverage: (tenant, project) => coverages.get(tenant)?.has(project) === true,
    load: async (metadata, tenants) => {
      for (const tenant of tenants) {
        await listAll(metadata, tenant, 'status')
        await listAll(metadata, tenant, 'coverage')
      }
    },
    watch: (metadata) => ({
      get: (tenant, collection, id) => metadata.get(tenant, collection, id),
      put: async (tenant, collection, id, value, version) => {
        const written = await metadata.put(tenant, collection, id, value, version)
        if (written !== null) add(tenant, collection, id)
        return written
      },
      delete: (tenant, collection, id, version) => metadata.delete(tenant, collection, id, version),
      list: (tenant, collection, query) => metadata.list(tenant, collection, query),
    }),
  }
}
