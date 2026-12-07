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
  const tag = `W/"${createHash('sha256').update(body).digest('hex').slice(0, 32)}"`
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
