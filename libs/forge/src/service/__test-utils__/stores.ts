import type { ForgeStores } from '../runtime'
import { promiseResolve } from '@hyperfrontend/immutable-api-utils/built-in-copy/promise'
import { memoryAuditLog, memoryJobQueue, memoryKeyValueStore, memoryMetadataStore } from '@hyperfrontend/server/store'

/**
 * Builds the four stores in memory, on a clock a spec gives, with the bounds Forge's own stores are opened with.
 *
 * @param now - The stores' clock.
 * @returns Stores whose `close` does nothing.
 *
 * @example Stores for a spec's instance
 * ```typescript
 * const stores = memoryStores(() => clock.now)
 * ```
 */
export function memoryStores(now: () => number): ForgeStores {
  return {
    metadata: memoryMetadataStore({ maxDocumentBytes: 4194304 }, { now }),
    audit: memoryAuditLog({}, { now }),
    keyValue: memoryKeyValueStore({}, { now }),
    jobs: memoryJobQueue({}, { now }),
    close: () => promiseResolve(),
  }
}
