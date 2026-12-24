import type { Handler, ServiceResponse } from '@hyperfrontend/server'
import type { MaybeIdentified } from '@hyperfrontend/server/identity'
import type { Release } from '../git/slots'
import type { TreeEntry } from './git'
import type { Resolved } from './resolve'
import type { PageDeps, RestParams, Visit } from './visit'
import { createMap } from '@hyperfrontend/immutable-api-utils/built-in-copy/map'
import { httpError } from '@hyperfrontend/server'
import { openSession } from '../transport/session'
import { segmentsOf } from './browse'
import { isBinary, SNIFF_BYTES, unknownWhenClosing } from './git'
import { resolveRevision, walkPath } from './resolve'
import { enterRepository, inPageSlot } from './visit'

/** What `raw` reads under its page slot. */
interface RawRead {
  /** The revision and the path. */
  readonly resolved: Resolved
  /** The file's entry in its directory. */
  readonly entry: TreeEntry
  /** The file's media type. */
  readonly type: string
  /** The file's bytes, when the answer is a buffer; `null` for a `HEAD` and for a file that is streamed. */
  readonly bytes: Buffer | null
}

/** The largest file `raw` reads whole and answers as a buffer, in bytes; a larger one is streamed. */
export const RAW_BUFFERED_BYTES = 1048576

// note: The four kinds of picture a browser is told to show; every other file is text or bytes, an SVG included, since it can carry script.
const IMAGES = /*#__PURE__*/ createMap<string, string>([
  ['png', 'image/png'],
  ['jpg', 'image/jpeg'],
  ['jpeg', 'image/jpeg'],
  ['gif', 'image/gif'],
  ['webp', 'image/webp'],
])

// note: How long a large file waits for a slot of the transport's pool.
const SLOT_WAIT_MS = 10000

/**
 * Answers the cache rule of a file's bytes: for ever when the address names a commit of a public repository, five minutes when it names
 * a branch or a tag of one, and never in a shared cache for a private repository.
 *
 * @param visit - The repository and its visibility.
 * @param resolved - The revision the address named.
 * @returns The `Cache-Control` value.
 */
function cachingOf(visit: Visit, resolved: Resolved): string {
  if (visit.record.visibility !== 'public') return 'private, no-cache'
  return resolved.pinned ? 'public, max-age=31536000, immutable' : 'public, max-age=300'
}

/**
 * Streams a file from a child of the transport's pool, as a clone is: nobody may have two transfers in flight per address, the child waits
 * for a slot at most 10 s or until the request ends, and the repository counts the transfer until the body closes. Whatever was taken is
 * given back when the stream cannot start, and a repository that is being removed is answered as an unknown path.
 *
 * @param deps - What the pages are built from.
 * @param visit - The repository and whom the file is answered to.
 * @param blob - The file's blob id.
 * @param signal - The request's signal, which ends the wait for a slot.
 * @param headers - The answer's headers.
 * @returns The response, whose body is the child's output.
 *
 * @example A file too large to read whole
 * ```typescript
 * return streamBlob(deps, visit, entry.id, context.signal, headers)
 * ```
 */
export async function streamBlob(
  deps: PageDeps,
  visit: Visit,
  blob: string,
  signal: AbortSignal,
  headers: ServiceResponse['headers']
): Promise<ServiceResponse> {
  const { runtime, registry, egress } = deps
  const taken: Release[] = []
  try {
    const address = visit.anonymous ? runtime.pools.transfers.take(visit.subject.address) : null
    if (visit.anonymous && address === null) throw httpError(429, 'too-many-transfers', { 'Retry-After': '10' })
    if (address !== null) taken.push(address)
    const slot = await runtime.pools.transport.acquire(visit.anonymous, SLOT_WAIT_MS, signal)
    if (slot === null) throw httpError(503, 'busy', { 'Retry-After': '10' })
    taken.push(slot)
    const transfer = registry.transfers.begin(visit.record.id)
    taken.push(transfer)
    const session = openSession(
      { git: runtime.git, clock: runtime.clock, ceilingMs: runtime.values.time.FORGE_TRANSFER_CEILING },
      {
        args: ['--git-dir', visit.repository.directory, 'cat-file', 'blob', blob],
        repository: visit.record.id,
        protocol: null,
        input: false,
        prefix: Buffer.alloc(0),
      },
      {
        bodyClosed: (bytes) => {
          transfer()
          address?.()
          if (visit.anonymous) void egress.charge(visit.subject, bytes)
        },
        childClosed: slot,
      }
    )
    return { status: 200, headers, body: session.body }
  } catch (error) {
    for (const release of taken) release()
    return unknownWhenClosing(error)
  }
}

/**
 * Builds the handler of a file's bytes. The path is walked under a slot of the pages' pool, where a file of at most 1,048,576 bytes is
 * read whole and answered as a buffer, so the slot is free before the client reads a byte. A larger file, up to the instance's object
 * bound, is streamed from a child of the transport's pool, under the transfer ceiling and, for nobody, the count of two transfers per
 * address. The media type is one of four kinds of picture by the path's extension, and otherwise plain text or bytes by the file's first
 * 8,000 bytes. A `HEAD` request is answered with the head `GET` sends and reads at most those 8,000 bytes.
 *
 * @param deps - What the pages are built from.
 * @returns What the route of a file's bytes runs.
 *
 * @example The route of a file's bytes
 * ```typescript
 * route('GET', '/:ns/:repo/raw/*rest', guard(front, rawHandler(deps)))
 * ```
 */
export function rawHandler(deps: PageDeps): Handler<MaybeIdentified, RestParams> {
  const { runtime, egress } = deps
  return async (request, context) => {
    const visit = await enterRepository(deps, request, context)
    const head = request.method === 'HEAD'
    const read = await inPageSlot(deps, visit, context.signal, async (): Promise<RawRead> => {
      const resolved = await resolveRevision(visit.source, segmentsOf(request.params.rest))
      const entry = resolved === null ? null : await walkPath(visit.git, await visit.git.treeOf(resolved.commit), resolved.path)
      if (resolved === null || entry === null || entry.type !== 'blob') throw httpError(404, 'not-found')
      const size = entry.size as number
      if (size > runtime.values.limits.FORGE_MAX_OBJECT_BYTES) throw httpError(413, 'blob-too-large')
      const image = IMAGES.get(entry.name.slice(entry.name.lastIndexOf('.') + 1).toLowerCase())
      const whole = !head && size <= RAW_BUFFERED_BYTES
      // how: a picture's type is its name's, so only a file read whole, or one whose first bytes decide its type, is read here
      const bytes = whole || image === undefined ? (await visit.git.blob(entry.id, whole ? RAW_BUFFERED_BYTES : SNIFF_BYTES)).bytes : null
      const sniffed = bytes !== null && isBinary(bytes) ? 'application/octet-stream' : 'text/plain; charset=utf-8'
      return { resolved, entry, type: image ?? sniffed, bytes: whole ? bytes : null }
    })
    const headers = {
      'Content-Type': read.type,
      'Content-Length': `${read.entry.size as number}`,
      'X-Content-Type-Options': 'nosniff',
      'Content-Security-Policy': "default-src 'none'; sandbox",
      'Cross-Origin-Resource-Policy': 'same-origin',
      'Cache-Control': cachingOf(visit, read.resolved),
    }
    if (head) return { status: 200, headers, body: null }
    if (read.bytes === null) return streamBlob(deps, visit, read.entry.id, context.signal, headers)
    if (visit.anonymous) void egress.charge(visit.subject, read.bytes.length)
    return { status: 200, headers, body: read.bytes }
  }
}
