import { createHash } from 'node:crypto'
import { readdirSync, rmSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { SIZE_BOUNDS } from '@hyperfrontend/badges/size-report'
import { directoryBlobStore } from '@hyperfrontend/server/store'
import { TENANT } from './documents'

/** The bytes of the size reports, each under its own SHA-256. */
export interface ReportBlobs {
  /** Stores bytes under their digest. */
  put(digest: string, bytes: Uint8Array): Promise<void>
  /** The bytes under a digest, or null where none are held. */
  get(digest: string): Promise<Uint8Array | null>
  /** Removes the bytes under a digest; a digest with none is left alone. */
  remove(digest: string): Promise<void>
  /** How many bytes every blob held takes. */
  held(): number
}

/**
 * Sums the sizes of every file below a directory.
 *
 * @param directory - Where to sum from.
 * @returns How many bytes its files take.
 * @throws {Error} When the directory does not exist.
 */
function bytesBelow(directory: string): number {
  let total = 0
  for (const entry of readdirSync(directory, { withFileTypes: true, recursive: true })) {
    if (entry.isFile()) total += statSync(join(entry.parentPath, entry.name)).size
  }
  return total
}

/**
 * Keeps the size reports as the kernel's blob store keeps blobs, under one directory of the volume. The kernel's store has no removal, so a
 * replaced report is removed from where that store documents it keeps a blob: `t-<SHA-256 of the tenant>/<first two characters>/<digest>`.
 *
 * @param root - The directory, an absolute path; it is made on the first report.
 * @returns The blobs, kept under that directory.
 *
 * @example
 * ```typescript
 * const blobs = directoryReportBlobs('/data/blobs')
 * await blobs.put(digest, bytes)
 * blobs.held() // => bytes.length
 * ```
 */
export function directoryReportBlobs(root: string): ReportBlobs {
  const store = directoryBlobStore({ root, maxBytes: SIZE_BOUNDS.reportBytes })
  const tenantDirectory = join(root, `t-${createHash('sha256').update(TENANT).digest('hex')}`)
  return {
    put: async (digest, bytes) => void (await store.put(TENANT, digest, bytes)),
    get: async (digest) => {
      const blob = await store.get(TENANT, digest)
      return blob === null ? null : blob.bytes(SIZE_BOUNDS.reportBytes)
    },
    remove: async (digest) => rmSync(join(tenantDirectory, digest.slice(0, 2), digest), { force: true }),
    held: () => {
      try {
        return bytesBelow(tenantDirectory)
      } catch {
        // why: the directory is made with the first report, and until then nothing is held
        return 0
      }
    },
  }
}
