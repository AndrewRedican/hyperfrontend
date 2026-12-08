import type { ServiceRequest, ServiceResponse } from '@hyperfrontend/server'
import { createHash } from 'node:crypto'
import { stringify } from '@hyperfrontend/immutable-api-utils/built-in-copy/json'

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

/** An image with its entity tag, worked out once. */
export interface Drawn {
  /** The image, as SVG text. */
  readonly image: string
  /** Its weak entity tag. */
  readonly tag: string
}

// note: how long a badge may be kept, and the two hints of how long a stale one may still be shown
const BADGE_CACHE = 'public, max-age=300, stale-while-revalidate=600, stale-if-error=604800'

/**
 * The weak entity tag of a body: the first 32 hexadecimal characters of the SHA-256 of its text.
 *
 * @param body - What an answer carries, written out.
 * @returns `W/` and the quoted digest.
 */
function tagOf(body: string): string {
  return `W/"${createHash('sha256').update(body).digest('hex').slice(0, 32)}"`
}

/**
 * Pairs an image with its entity tag, so an image answered many times is hashed once.
 *
 * @param image - The image, as SVG text.
 * @returns The image and its tag.
 *
 * @example An image made once at boot
 * ```typescript
 * drawn('<svg xmlns="http://www.w3.org/2000/svg"/>').tag.startsWith('W/"') // => true
 * ```
 */
export function drawn(image: string): Drawn {
  return { image, tag: tagOf(image) }
}

/**
 * Answers a badge: the image with its entity tag, kept five minutes by any cache, never sniffed as another type, and under a policy that
 * runs no script when the image is opened directly. A request that already holds the tag is answered 304 without the image.
 *
 * @param request - The read.
 * @param badge - The image and its tag.
 * @returns 200 with the image, or 304.
 *
 * @example The headers of a badge
 * ```typescript
 * declare const request: ServiceRequest
 *
 * answerBadge(request, drawn('<svg xmlns="http://www.w3.org/2000/svg"/>')).headers['X-Content-Type-Options'] // => 'nosniff'
 * ```
 */
export function answerBadge(request: ServiceRequest, badge: Drawn): ServiceResponse {
  const headers = {
    ETag: badge.tag,
    'Cache-Control': BADGE_CACHE,
    'X-Content-Type-Options': 'nosniff',
    'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'",
  }
  return isHeld(request.headers['if-none-match'], badge.tag)
    ? { status: 304, headers, body: null }
    : { status: 200, headers: { 'Content-Type': 'image/svg+xml; charset=utf-8', ...headers }, body: Buffer.from(badge.image) }
}

/**
 * Answers a read with a body, an entity tag and how long the answer may be kept: the tag is weak, the first 32 hexadecimal characters of the
 * SHA-256 of the body, and a request that already holds it is answered 304 without the body.
 *
 * @param request - The read.
 * @param body - What the answer carries, already written out.
 * @param type - The media type of the body.
 * @param maxAgeSeconds - How long any cache may keep the answer, or null for an answer that is never kept.
 * @returns 200 with the body, or 304.
 *
 * @example Answering an image a proxy may keep for five minutes
 * ```typescript
 * declare const request: ServiceRequest
 *
 * answerText(request, '<svg xmlns="http://www.w3.org/2000/svg"/>', 'image/svg+xml; charset=utf-8', 300).headers['Cache-Control']
 * // => 'public, max-age=300'
 * ```
 */
export function answerText(request: ServiceRequest, body: string, type: string, maxAgeSeconds: number | null): ServiceResponse {
  const tag = tagOf(body)
  const headers = { ETag: tag, 'Cache-Control': maxAgeSeconds === null ? 'no-store' : `public, max-age=${maxAgeSeconds}` }
  return isHeld(request.headers['if-none-match'], tag)
    ? { status: 304, headers, body: null }
    : { status: 200, headers: { 'Content-Type': type, ...headers }, body: Buffer.from(body) }
}

/**
 * Answers a read with a JSON document, an entity tag of its text and how long the answer may be kept.
 *
 * @param request - The read.
 * @param document - Any value JSON can write.
 * @param maxAgeSeconds - How long any cache may keep the answer, or null for an answer that is never kept.
 * @returns 200 with the document, or 304 for a request that already holds it.
 *
 * @example A reader that polls with the tag it was given
 * ```typescript
 * declare const request: ServiceRequest
 *
 * // the request carries If-None-Match with the tag of the same document
 * answerJson(request, { schema: 1, planned: [] }, null).status // => 304
 * ```
 */
export function answerJson(request: ServiceRequest, document: unknown, maxAgeSeconds: number | null): ServiceResponse {
  return answerText(request, stringify(document), 'application/json; charset=utf-8', maxAgeSeconds)
}
