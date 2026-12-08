import type { ReportBlobs } from '../state/blobs'
import { createMap } from '@hyperfrontend/immutable-api-utils/built-in-copy/map'
import { promiseResolve } from '@hyperfrontend/immutable-api-utils/built-in-copy/promise'

/** Report blobs in memory, with the digests they hold. */
export interface MemoryBlobs extends ReportBlobs {
  /** The digests held, in the order they were stored. */
  digests(): string[]
}

/**
 * Report blobs in memory, as a volume that holds nothing yet.
 *
 * @returns Blobs that hold nothing, and tell which digests they hold.
 *
 * @example
 * ```typescript
 * const blobs = memoryReportBlobs()
 * await blobs.put('ab...', bytes)
 * blobs.digests() // => ['ab...']
 * ```
 */
export function memoryReportBlobs(): MemoryBlobs {
  const held = createMap<string, Uint8Array>()
  return {
    put: (digest, bytes) => promiseResolve(void held.set(digest, bytes)),
    get: (digest) => promiseResolve(held.get(digest) ?? null),
    remove: (digest) => promiseResolve(void held.delete(digest)),
    held: () => [...held.values()].reduce((sum, bytes) => sum + bytes.length, 0),
    digests: () => [...held.keys()],
  }
}
