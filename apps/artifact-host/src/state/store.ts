import type { MetadataDocument, BlobStore, MetadataStore } from '@hyperfrontend/server/store'
import type { DigestPointer, PathDocument, ReleaseSummary, UsageDocument } from './documents'
import { createHash } from 'node:crypto'
import { createError } from '@hyperfrontend/immutable-api-utils/built-in-copy/error'
import { typedCollection } from '@hyperfrontend/server/store'
import { isDigestPointer, isPathDocument, isReleaseSummary, isUsageDocument } from './documents'

/** One tenant's documents: the summaries, the path documents, the pointers and the count of its bytes. */
export interface ReleaseStore {
  /** Reads the summary of a name's version, or null. */
  summary(name: string, version: string): Promise<MetadataDocument<ReleaseSummary> | null>
  /** Reads every summary of a name: at most five pages of 200. */
  summaries(name: string): Promise<readonly ReleaseSummary[]>
  /** Reads the document of one listed path of a release, or null. */
  pathDocument(release: string, path: string): Promise<PathDocument | null>
  /** Reads the pointer of a digest, or null. */
  pointer(release: string): Promise<MetadataDocument<DigestPointer> | null>
  /** Creates a path document; one that is there already is left, since its id fixes its content. */
  createPath(release: string, document: PathDocument): Promise<void>
  /** Writes a digest's pointer against the version read, null to create it; answers whether it wrote. */
  putPointer(release: string, pointer: DigestPointer, expectedVersion: number | null): Promise<boolean>
  /** Creates a release's summary, the commit of a publish; answers false where one is there. */
  createSummary(summary: ReleaseSummary, name: string): Promise<boolean>
  /** Reads the count of the tenant's bytes, zero before the first publish. */
  usage(): Promise<number>
  /** Adds bytes to the count by compare-and-set on its version. */
  addUsage(bytes: number): Promise<void>
  /** Sums the sizes of every blob of the tenant and makes that the count. */
  recount(blobs: BlobStore): Promise<number>
}

// note: The page of a listing, and how many pages a name's summaries take at most: a name holds at most 1,000 releases.
const PAGE = 200
const MOST_PAGES = 5

// note: How many times an addition to the count is tried before the publish fails.
const MOST_TRIES = 5

/**
 * Names the path document of one listed path of a release: the release digest, then the SHA-256 of the path's UTF-8 bytes, so a path of any
 * text makes an id the store takes.
 *
 * @param release - The release's digest.
 * @param path - The path as the manifest lists it.
 * @returns `<release>/<sha256 of the path>`, 129 characters.
 *
 * @example The id of a shell's entry
 * ```typescript
 * pathId('74aa9ac9...', 'index.mjs') // => '74aa9ac9.../<64 hexadecimal characters>'
 * ```
 */
export function pathId(release: string, path: string): string {
  return `${release}/${createHash('sha256').update(path, 'utf8').digest('hex')}`
}

/**
 * Binds the metadata store to one tenant and to the host's four collections, each read through its guard.
 *
 * @param metadata - The kernel's store of JSON documents.
 * @param tenant - The tenant every document is kept under.
 * @returns The tenant's documents.
 *
 * @example Creating a summary once, whoever asks first
 * ```typescript
 * import { memoryMetadataStore } from '@hyperfrontend/server/store'
 *
 * const store = releaseStore(memoryMetadataStore(), 'hyperfrontend')
 * await store.createSummary(summary, 'demo-clock-shell') // => true
 * await store.createSummary(summary, 'demo-clock-shell') // => false
 * ```
 */
export function releaseStore(metadata: MetadataStore, tenant: string): ReleaseStore {
  const releases = typedCollection(metadata, 'releases', isReleaseSummary)
  const paths = typedCollection(metadata, 'paths', isPathDocument)
  const digests = typedCollection(metadata, 'digests', isDigestPointer)
  const usage = typedCollection(metadata, 'usage', isUsageDocument)
  const count = async (): Promise<MetadataDocument<UsageDocument> | null> => usage.get(tenant, 'bytes')
  return {
    summary: (name, version) => releases.get(tenant, `${name}/${version}`),
    summaries: async (name) => {
      const found: ReleaseSummary[] = []
      let after: string | undefined
      for (let page = 0; page < MOST_PAGES; page++) {
        const listed = await releases.list(tenant, { prefix: `${name}/`, limit: PAGE, ...(after === undefined ? {} : { after }) })
        found.push(...listed.data.map((document) => document.value))
        after = listed.after
        if (after === undefined) {
          break
        }
      }
      return found
    },
    pathDocument: async (release, path) => (await paths.get(tenant, pathId(release, path)))?.value ?? null,
    pointer: (release) => digests.get(tenant, release),
    createPath: async (release, document) => {
      await paths.put(tenant, pathId(release, document.path), document, null)
    },
    putPointer: async (release, pointer, expectedVersion) => (await digests.put(tenant, release, pointer, expectedVersion)) !== null,
    createSummary: async (summary, name) => (await releases.put(tenant, `${name}/${summary.version}`, summary, null)) !== null,
    usage: async () => (await count())?.value.bytes ?? 0,
    addUsage: async (bytes) => {
      for (let tries = 0; tries < MOST_TRIES; tries++) {
        const held = await count()
        const next: UsageDocument = { schema: 1, bytes: (held?.value.bytes ?? 0) + bytes }
        if ((await usage.put(tenant, 'bytes', next, held?.version ?? null)) !== null) {
          return
        }
      }
      throw createError("the count of the tenant's bytes was changed by another write on every try")
    },
    recount: async (blobs) => {
      let sum = 0
      let after: string | undefined
      do {
        const page = await blobs.list(tenant, { limit: PAGE, ...(after === undefined ? {} : { after }) })
        sum += page.data.reduce((total, blob) => total + blob.size, 0)
        after = page.after
      } while (after !== undefined)
      const held = await count()
      // why: the recount runs under the publish slot, where nothing else writes the count, so a replacement that loses changes nothing that matters: the count stays high
      await usage.put(tenant, 'bytes', { schema: 1, bytes: sum }, held?.version ?? null)
      return sum
    },
  }
}
