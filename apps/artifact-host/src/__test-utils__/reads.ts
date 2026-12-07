import type { BlobStore, StoredBlob } from '@hyperfrontend/server/store'
import type { Answer } from './run'
import { createSet } from '@hyperfrontend/immutable-api-utils/built-in-copy/set'

/** What a caller can see of an answer: its status, its headers but those of the connection and the clock, and its body. */
export interface Face {
  /** The status. */
  readonly status: number
  /** The headers, without `date`, `connection` and `keep-alive`. */
  readonly headers: Readonly<Record<string, string>>
  /** The body's bytes, in base64. */
  readonly body: string
}

/** A blob store whose reads a spec watches and can break. */
export interface WatchedBlobs {
  /** The store. */
  readonly store: BlobStore
  /** How many streams of a blob were opened. */
  opened(): number
  /** Makes the store answer that it lacks a blob it holds. */
  lose(digest: string): void
}

// note: The headers that tell the connection and the clock, which differ between two answers of the same bytes.
const UNSEEN = createSet(['date', 'connection', 'keep-alive'])

/**
 * Reads what a caller can see of an answer, so two answers that must be the same bytes compare whole.
 *
 * @param answer - What the service answered, its body read.
 * @returns Its status, its headers but those of the connection and the clock, and its body.
 */
export function faceOf(answer: Answer): Face {
  const headers: Record<string, string> = {}
  answer.headers.forEach((value, name) => {
    if (!UNSEEN.has(name)) {
      headers[name] = value
    }
  })
  return { status: answer.status, headers, body: answer.bytes.toString('base64') }
}

/**
 * Wraps a blob store so that a spec sees each stream opened and can make a blob go missing.
 *
 * @param base - The store that holds the blobs.
 * @returns The watched store.
 */
export function watchedBlobs(base: BlobStore): WatchedBlobs {
  let opened = 0
  const lost = createSet<string>()
  return {
    store: {
      put: (tenant, digest, body) => base.put(tenant, digest, body),
      exists: (tenant, digest) => base.exists(tenant, digest),
      list: (tenant, query) => base.list(tenant, query),
      get: async (tenant, digest) => {
        const blob = lost.has(digest) ? null : await base.get(tenant, digest)
        if (blob === null) {
          return null
        }
        const watched: StoredBlob = {
          tenant: blob.tenant,
          digest: blob.digest,
          size: blob.size,
          createdAt: blob.createdAt,
          bytes: (limitBytes) => blob.bytes(limitBytes),
          stream: () => {
            opened += 1
            return blob.stream()
          },
        }
        return watched
      },
    },
    opened: () => opened,
    lose: (digest) => {
      lost.add(digest)
    },
  }
}
