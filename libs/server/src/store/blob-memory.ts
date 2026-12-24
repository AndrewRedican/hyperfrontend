import type { BlobInfo, BlobListQuery, BlobMemoryOptions, BlobPage, BlobStore, StoreDeps, StoredBlob } from './contract'
import { Readable } from 'node:stream'
import { dateNow } from '@hyperfrontend/immutable-api-utils/built-in-copy/date'
import { createMap } from '@hyperfrontend/immutable-api-utils/built-in-copy/map'
import { MAX_SAFE_INTEGER } from '@hyperfrontend/immutable-api-utils/built-in-copy/number'
import { freeze } from '@hyperfrontend/immutable-api-utils/built-in-copy/object'
import { checkOptions, isIntegerBetween } from '../service/option-checks'
import { collectBody, digestOf, discardBody } from './blob-body'
import { refuse } from './built-in-support'
import {
  copyBytes,
  DEFAULT_LIMIT,
  digestPrefixProblem,
  digestProblem,
  firstProblem,
  integerOptionProblem,
  listQueryProblem,
  tenantProblem,
} from './rules'
import { storeError } from './store-error'

// note: The names of the options, which are all an options object may hold.
const OPTIONS: readonly string[] = /*#__PURE__*/ freeze(['maxBytes', 'maxTotalBytes'])

/** One blob as the store keeps it. */
interface Held {
  /** The store's own copy of the bytes. */
  readonly bytes: Uint8Array
  /** The clock's reading at the first `put`. */
  readonly createdAt: number
}

/**
 * Builds a blob store in the memory of this process. It holds no timer and nothing to close.
 * A body is held whole while it is verified, a blob larger than `maxBytes` is refused where it passes the bound,
 * and a `put` that would take the store past `maxTotalBytes` rejects with `store-full`.
 *
 * @param options - The bounds of the store; each one left out takes its default.
 * @param deps - The clock, which is `Date.now` when left out.
 * @returns The store, frozen.
 * @throws {TypeError} `Invalid memoryBlobStore options:` and one line per option outside its range and per member that is no option.
 *
 * @example Storing bytes under their digest and reading them back
 * ```typescript
 * import { createHash } from 'node:crypto'
 * import { memoryBlobStore } from '@hyperfrontend/server/store'
 *
 * const blobs = memoryBlobStore()
 * const bytes = new TextEncoder().encode('export default 1')
 * const digest = createHash('sha256').update(bytes).digest('hex')
 * await blobs.put('acme', digest, bytes)
 * const blob = await blobs.get('acme', digest)
 * // blob.size === 16, and blob.bytes(1048576) resolves a copy of the bytes
 * ```
 */
export function memoryBlobStore(options: BlobMemoryOptions = {}, deps: StoreDeps = {}): BlobStore {
  checkOptions('memoryBlobStore', options, OPTIONS, (given) => [
    integerOptionProblem('maxBytes', given['maxBytes'], 1, MAX_SAFE_INTEGER),
    integerOptionProblem('maxTotalBytes', given['maxTotalBytes'], 1, MAX_SAFE_INTEGER),
  ])
  const { maxBytes = 67108864, maxTotalBytes = 268435456 } = options
  const now = deps.now ?? dateNow
  const tenants = createMap<string, Map<string, Held>>()
  let total = 0
  const infoOf = (tenant: string, digest: string, held: Held): BlobInfo =>
    freeze({ tenant, digest, size: held.bytes.byteLength, createdAt: held.createdAt })
  const blobOf = (tenant: string, digest: string, held: Held): StoredBlob =>
    freeze({
      ...infoOf(tenant, digest, held),
      stream: () => Readable.from([Buffer.from(held.bytes)], { objectMode: false }),
      bytes: async (limitBytes: number) => {
        refuse(
          isIntegerBetween(limitBytes, 1, MAX_SAFE_INTEGER) ? null : 'store-argument-invalid',
          held.bytes.byteLength > limitBytes ? 'store-value-too-large' : null
        )
        return copyBytes(held.bytes)
      },
    })
  return freeze({
    put: async (tenant: string, digest: string, body: Uint8Array | Readable) => {
      const problem = firstProblem(tenantProblem(tenant), digestProblem(digest))
      if (problem !== null) {
        // why: a body is always read to its end or destroyed, a refused one included
        discardBody(body)
        throw storeError(problem)
      }
      const bytes = await collectBody(body, maxBytes)
      // why: the body is verified even when the blob is already there, so a wrong body is always reported
      refuse(digestOf(bytes) === digest ? null : 'store-digest-mismatch')
      const blobs = tenants.get(tenant) ?? createMap<string, Held>()
      const known = blobs.get(digest)
      if (known !== undefined) {
        return infoOf(tenant, digest, known)
      }
      refuse(total + bytes.byteLength > maxTotalBytes ? 'store-full' : null)
      const held = { bytes, createdAt: now() }
      total += bytes.byteLength
      blobs.set(digest, held)
      tenants.set(tenant, blobs)
      return infoOf(tenant, digest, held)
    },
    get: async (tenant: string, digest: string) => {
      refuse(tenantProblem(tenant), digestProblem(digest))
      const held = tenants.get(tenant)?.get(digest)
      return held === undefined ? null : blobOf(tenant, digest, held)
    },
    exists: async (tenant: string, digest: string) => {
      refuse(tenantProblem(tenant), digestProblem(digest))
      return tenants.get(tenant)?.has(digest) === true
    },
    list: async (tenant: string, query: BlobListQuery = {}): Promise<BlobPage> => {
      const { prefix = '', after = '', limit = DEFAULT_LIMIT } = query
      refuse(tenantProblem(tenant), listQueryProblem(query, digestPrefixProblem, digestProblem))
      const blobs = tenants.get(tenant) ?? createMap<string, Held>()
      const digests = [...blobs.keys()].filter((digest) => digest.startsWith(prefix) && digest > after).sort()
      const data = digests.slice(0, limit).map((digest) => infoOf(tenant, digest, blobs.get(digest) as Held))
      return freeze({ data: freeze(data), ...(digests.length > limit ? { after: data[limit - 1].digest } : {}) })
    },
  })
}
