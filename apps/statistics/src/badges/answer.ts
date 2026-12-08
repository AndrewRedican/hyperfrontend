import type { ServiceRequest, ServiceResponse } from '@hyperfrontend/server'
import { createHash } from 'node:crypto'
import { createMap } from '@hyperfrontend/immutable-api-utils/built-in-copy/map'
import { httpError } from '@hyperfrontend/server'

/** An image with its entity tag, worked out once. */
export interface Drawn {
  /** The image, as SVG text. */
  readonly image: string
  /** Its weak entity tag. */
  readonly tag: string
  /** Whether it shows a value not known yet, which a cache keeps a minute rather than five. */
  readonly pending: boolean
}

/** An image kept, with the values it was drawn from. */
interface Kept {
  /** The values, as JSON text. */
  readonly values: string
  /** The image and its tag. */
  readonly drawn: Drawn
}

/** The images a service drew, each kept until what it shows changes. */
export interface Drawings {
  /** The image under a key: the one held while the values it was drawn from are the same, else one drawn now and kept. */
  get(key: string, values: string, pending: boolean, draw: () => string): Drawn
}

// note: how long a badge may be kept, and the two hints of how long a stale one may still be shown; a pending one only a minute
const BADGE_CACHE = 'public, max-age=300, stale-while-revalidate=600, stale-if-error=604800'
const PENDING_CACHE = 'public, max-age=60'

/**
 * Tells whether a request already holds the answer a tag names: its `If-None-Match` lists the tag, weak or strong, or is `*`.
 *
 * @param header - The request's `If-None-Match`, or `undefined`.
 * @param tag - The entity tag of the answer.
 * @returns `true` where the answer need not be sent again.
 */
function isHeld(header: string | undefined, tag: string): boolean {
  return (header ?? '').split(',').some((entry) => {
    const offered = entry.trim()
    return offered === '*' || offered === tag || `W/${offered}` === tag
  })
}

/**
 * Keeps every image a service drew under its key, with the values it was drawn from: the same values answer the same image, hashed once.
 * The keys are a finite set, every tracked package's badges and the repository's in both looks, so nothing bounds it further.
 *
 * @returns The drawings, empty.
 *
 * @example An image drawn once, then answered from memory
 * ```typescript
 * const drawings = badgeDrawings()
 * drawings.get('version|@acme/a|plain', '"1.0.0"', false, () => versionBadge('@acme/a', '1.0.0', 'plain'))
 * ```
 */
export function badgeDrawings(): Drawings {
  const kept = createMap<string, Kept>()
  return {
    get: (key, values, pending, draw) => {
      const hit = kept.get(key)
      if (hit !== undefined && hit.values === values) return hit.drawn
      const image = draw()
      const drawn: Drawn = { image, tag: `W/"${createHash('sha256').update(image).digest('hex').slice(0, 32)}"`, pending }
      kept.set(key, { values, drawn })
      return drawn
    },
  }
}

/**
 * Reads the query of a badge request, which may name the look and nothing else: `theme` absent or `dark`, at most once. Anything else is
 * refused, so the images the service can be asked for are a finite set and no text of a request is drawn.
 *
 * @param url - The request's target as it arrived.
 * @returns The look.
 * @throws {HttpError} 400 `query-invalid` for any other name, a repeated one, or another look.
 *
 * @example
 * ```typescript
 * themeOf('/v1/badges/@acme/a/version.svg?theme=dark') // => 'dark'
 * themeOf('/v1/badges/@acme/a/version.svg?theme=light') // throws 400
 * ```
 */
export function themeOf(url: string): 'plain' | 'dark' {
  const at = url.indexOf('?')
  if (at === -1) return 'plain'
  if (url.slice(at + 1) !== 'theme=dark') throw httpError(400, 'query-invalid')
  return 'dark'
}

/**
 * Answers a badge: the image with its entity tag, kept five minutes by any cache (a pending one a minute), never sniffed as another type,
 * and under a policy that runs no script when the image is opened directly. A request that already holds the tag is answered 304.
 *
 * @param request - The read.
 * @param badge - The image and its tag.
 * @returns 200 with the image, or 304.
 *
 * @example The headers of a badge
 * ```typescript
 * declare const request: ServiceRequest
 * declare const drawn: Drawn
 *
 * answerBadge(request, drawn).headers['X-Content-Type-Options'] // => 'nosniff'
 * ```
 */
export function answerBadge(request: ServiceRequest, badge: Drawn): ServiceResponse {
  const headers = {
    ETag: badge.tag,
    'Cache-Control': badge.pending ? PENDING_CACHE : BADGE_CACHE,
    'X-Content-Type-Options': 'nosniff',
    'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'",
  }
  return isHeld(request.headers['if-none-match'], badge.tag)
    ? { status: 304, headers, body: null }
    : { status: 200, headers: { 'Content-Type': 'image/svg+xml; charset=utf-8', ...headers }, body: Buffer.from(badge.image) }
}
