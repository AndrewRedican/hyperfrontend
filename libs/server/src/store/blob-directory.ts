import type { Readable, Writable } from 'node:stream'
import type {
  BlobDirectoryDeps,
  BlobDirectoryOptions,
  BlobFileStat,
  BlobInfo,
  BlobListQuery,
  BlobPage,
  BlobStore,
  StoredBlob,
} from './contract'
import { randomBytes } from 'node:crypto'
import { isAbsolute, join } from 'node:path'
import { dateNow } from '@hyperfrontend/immutable-api-utils/built-in-copy/date'
import { round } from '@hyperfrontend/immutable-api-utils/built-in-copy/math'
import { MAX_SAFE_INTEGER } from '@hyperfrontend/immutable-api-utils/built-in-copy/number'
import { freeze } from '@hyperfrontend/immutable-api-utils/built-in-copy/object'
import { checkOptions, isIntegerBetween } from '../service/option-checks'
import { collectBody, discardBody, readBody } from './blob-body'
import { blobFiles } from './blob-files'
import { fileFailure, guarded, refuse } from './built-in-support'
import {
  DEFAULT_LIMIT,
  digestPrefixProblem,
  digestProblem,
  integerOptionProblem,
  listQueryProblem,
  sha256Hex,
  tenantProblem,
} from './rules'
import { storeError } from './store-error'

// note: The names of the options, which are all an options object may hold.
const OPTIONS: readonly string[] = /*#__PURE__*/ freeze(['root', 'maxBytes'])

// note: How long a temporary file may lie before the first `put` of a store takes it for one a killed process left: one day.
const ABANDONED_AFTER_MS = 86400000

// note: The name of a shard directory: the first two characters of the digests it holds.
const SHARD = /^[0-9a-f]{2}$/

/**
 * Builds a blob store as files under one directory. It runs on every Node.js the package supports, and two processes may share the directory.
 * A blob is the file `<root>/t-<SHA-256 of the tenant>/<first two characters of the digest>/<digest>`, raw bytes and nothing else.
 *
 * A `put` writes to a temporary file under `<root>/.incoming` while it hashes, flushes the file, sets its modification time from the store's clock
 * and puts it in place only if no blob is there; a blob that is there keeps its first created time. A blob's `createdAt` is its file's modification time,
 * rounded to the whole millisecond, so a copy of the directory that does not keep modification times resets created times.
 * The file is flushed and its directory is not: a `put` that resolved can be gone after a power loss, and whoever keeps a record that names a blob treats a missing one as one to store again.
 * The first `put` of a store removes the temporary files a killed process left more than a day before. `.incoming` must be on the same volume as the blobs, since a blob is put in place by a hard link or a rename.
 *
 * It holds no handle between two operations and no timer, so there is nothing to close. Files are created with the process's own mode mask, and the directory is writable by the deployment alone, like the root of a static server.
 *
 * @param options - The directory, and the largest blob accepted.
 * @param deps - The clock and the file access; each function left out is the default one.
 * @returns The store, frozen.
 * @throws {TypeError} `Invalid directoryBlobStore options:` and one line per problem: a root that is no absolute path, a `maxBytes` that is no positive integer, a member that is no option.
 *
 * @example Storing an upload as it streams in
 * ```typescript
 * import { directoryBlobStore } from '@hyperfrontend/server/store'
 *
 * const blobs = directoryBlobStore({ root: '/var/lib/app/blobs' })
 * const info = await blobs.put('acme', digest, request.body.stream(1073741824))
 * const blob = await blobs.get('acme', info.digest)
 * // blob.stream() reads the file, and blob.size is its length without opening it
 * ```
 */
export function directoryBlobStore(options: BlobDirectoryOptions, deps: BlobDirectoryDeps = {}): BlobStore {
  checkOptions('directoryBlobStore', options, OPTIONS, (given) => [
    typeof given['root'] === 'string' && isAbsolute(given['root']) ? null : '"root" must be an absolute path.',
    integerOptionProblem('maxBytes', given['maxBytes'], 1, MAX_SAFE_INTEGER),
  ])
  const { root, maxBytes = 1073741824 } = options
  const now = deps.now ?? dateNow
  const files = blobFiles(deps.files)
  const incoming = join(root, '.incoming')
  let swept = false

  // why: the name is the hash of the tenant, so no character of a tenant reaches a path and two tenants that differ only in case have two directories
  const tenantPath = (tenant: string): string => join(root, `t-${sha256Hex(tenant)}`)
  const blobPath = (tenant: string, digest: string): string => join(tenantPath(tenant), digest.slice(0, 2), digest)
  const infoOf = (tenant: string, digest: string, stat: BlobFileStat): BlobInfo =>
    // why: a modification time reads back a fraction below what was written on some runtimes, and rounded it is the whole millisecond that was set
    freeze({ tenant, digest, size: stat.size, createdAt: round(stat.modifiedMs) })
  const discard = (path: string): void => {
    try {
      files.remove(path)
    } catch {
      // why: a temporary file that cannot be removed now is removed by the first `put` of a later day, and must not hide what the `put` answers
    }
  }
  const sweep = (): void => {
    for (const name of files.list(incoming)) {
      const stat = files.stat(join(incoming, name))
      if (stat !== null && stat.modifiedMs < now() - ABANDONED_AFTER_MS) {
        files.remove(join(incoming, name))
      }
    }
    swept = true
  }
  const open = (temporary: string): Writable => {
    if (!swept) {
      sweep()
    }
    files.makeDirectory(incoming)
    return files.writeStream(temporary)
  }
  const settle = (tenant: string, digest: string, temporary: string): BlobInfo => {
    const target = blobPath(tenant, digest)
    files.sync(temporary)
    files.setModified(temporary, now())
    files.makeDirectory(join(tenantPath(tenant), digest.slice(0, 2)))
    if (!files.place(temporary, target)) {
      // why: the blob was already there and is left as it is, with its first created time
      discard(temporary)
    }
    const stat = files.stat(target)
    if (stat === null) {
      throw storeError('store-failed')
    }
    return infoOf(tenant, digest, stat)
  }
  const blobOf = (tenant: string, digest: string, stat: BlobFileStat): StoredBlob =>
    freeze({
      ...infoOf(tenant, digest, stat),
      stream: () => files.readStream(blobPath(tenant, digest)),
      bytes: async (limitBytes: number) => {
        refuse(
          isIntegerBetween(limitBytes, 1, MAX_SAFE_INTEGER) ? null : 'store-argument-invalid',
          stat.size > limitBytes ? 'store-value-too-large' : null
        )
        try {
          return await collectBody(files.readStream(blobPath(tenant, digest)), limitBytes)
        } catch (error) {
          throw fileFailure(error)
        }
      },
    })

  return freeze({
    put: async (tenant: string, digest: string, body: Uint8Array | Readable) => {
      const temporary = join(incoming, `${process.pid}-${randomBytes(16).toString('hex')}`)
      let sink: Writable
      try {
        refuse(tenantProblem(tenant), digestProblem(digest))
        sink = guarded(() => open(temporary))
      } catch (error) {
        // why: a body is always read to its end or destroyed, a refused one included
        discardBody(body)
        throw error
      }
      try {
        const reading = await readBody(body, maxBytes, sink)
        refuse(reading.digest === digest ? null : 'store-digest-mismatch')
        return guarded(() => settle(tenant, digest, temporary))
      } catch (error) {
        discard(temporary)
        throw error
      }
    },
    get: async (tenant: string, digest: string) => {
      refuse(tenantProblem(tenant), digestProblem(digest))
      const stat = guarded(() => files.stat(blobPath(tenant, digest)))
      return stat === null ? null : blobOf(tenant, digest, stat)
    },
    exists: async (tenant: string, digest: string) => {
      refuse(tenantProblem(tenant), digestProblem(digest))
      return guarded(() => files.stat(blobPath(tenant, digest))) !== null
    },
    list: async (tenant: string, query: BlobListQuery = {}): Promise<BlobPage> => {
      const { prefix = '', after = '', limit = DEFAULT_LIMIT } = query
      refuse(tenantProblem(tenant), listQueryProblem(query, digestPrefixProblem, digestProblem))
      return guarded(() => {
        const data: BlobInfo[] = []
        const shards = files
          .list(tenantPath(tenant))
          .filter((shard) => SHARD.test(shard) && shard.startsWith(prefix.slice(0, 2)) && shard >= after.slice(0, 2))
          .sort()
        // why: only the shard directories the prefix allows are read, in order, and only the files of the page are examined
        const more = shards.some((shard) =>
          files
            .list(join(tenantPath(tenant), shard))
            .filter((name) => digestProblem(name) === null && name.startsWith(shard) && name.startsWith(prefix) && name > after)
            .sort()
            .some((name) => {
              if (data.length === limit) {
                return true
              }
              const stat = files.stat(blobPath(tenant, name))
              if (stat !== null) {
                data.push(infoOf(tenant, name, stat))
              }
              return false
            })
        )
        return freeze({ data: freeze(data), ...(more ? { after: data[limit - 1].digest } : {}) })
      })
    },
  })
}
