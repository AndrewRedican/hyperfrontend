import type { ServiceRequest, ServiceResponse } from '@hyperfrontend/server'
import { createHash } from 'node:crypto'
import { stringify } from '@hyperfrontend/immutable-api-utils/built-in-copy/json'
import { createMap } from '@hyperfrontend/immutable-api-utils/built-in-copy/map'

// note: The media type of a file by its last extension, lower-cased; anything else is bytes. No `text/html`, so no file runs as a page of the host.
const TYPES = createMap<string, string>([
  ['js', 'text/javascript; charset=utf-8'],
  ['mjs', 'text/javascript; charset=utf-8'],
  ['cjs', 'text/javascript; charset=utf-8'],
  ['json', 'application/json; charset=utf-8'],
  ['map', 'application/json; charset=utf-8'],
  ['css', 'text/css; charset=utf-8'],
  ['md', 'text/markdown; charset=utf-8'],
  ['txt', 'text/plain; charset=utf-8'],
  ['ts', 'text/plain; charset=utf-8'],
  ['wasm', 'application/wasm'],
  ['svg', 'image/svg+xml'],
  ['png', 'image/png'],
  ['woff2', 'font/woff2'],
])

// note: What a file of unknown kind is served as.
const BYTES = 'application/octet-stream'

// note: How long a list or a selection may be kept: how late a new version may appear in a cache's copy.
const LISTING_SECONDS = 60

/**
 * Tells whether a request already holds the answer a tag names: its `If-None-Match` lists the tag, weak or strong, or is `*`.
 *
 * @param request - The read.
 * @param tag - The entity tag of the answer.
 * @returns `true` where the answer need not be sent again.
 *
 * @example A request that holds a strong tag
 * ```typescript
 * declare const request: ServiceRequest // If-None-Match: "74aa..."
 *
 * isHeld(request, '"74aa..."') // => true
 * ```
 */
export function isHeld(request: ServiceRequest, tag: string): boolean {
  return (request.headers['if-none-match'] ?? '').split(',').some((entry) => {
    const offered = entry.trim()
    return offered === '*' || offered === tag || `W/${offered}` === tag || offered === `W/${tag}`
  })
}

/**
 * Finds the media type a file is served as, by its last extension, lower-cased, from a closed table.
 *
 * @param path - The file's path.
 * @returns The type, `application/octet-stream` for anything the table does not name.
 *
 * @example Three files
 * ```typescript
 * contentTypeOf('INDEX.JS') // => 'text/javascript; charset=utf-8'
 * contentTypeOf('index.html') // => 'application/octet-stream'
 * contentTypeOf('LICENSE') // => 'application/octet-stream'
 * ```
 */
export function contentTypeOf(path: string): string {
  const name = path.slice(path.lastIndexOf('/') + 1)
  const dot = name.lastIndexOf('.')
  const extension = dot === -1 ? '' : name.slice(dot + 1).toLowerCase()
  return TYPES.get(extension) ?? BYTES
}

/**
 * Writes the headers of an immutable file: the manifest, the tarball or one file of a release. It is kept a year, by anyone for a public
 * release and by its caller alone for a private one, and it never runs as a page of the host's origin.
 *
 * @param visibility - Who may read the release.
 * @param sha256 - The SHA-256 of the bytes, which is the strong entity tag.
 * @param type - The media type.
 * @returns The cache, tag, type, sniffing, policy and resource-policy headers of the answer.
 *
 * @example The headers of a public shell's entry
 * ```typescript
 * artifactHeaders('public', '9f86...', 'text/javascript; charset=utf-8')['Cache-Control'] // => 'public, max-age=31536000, immutable'
 * ```
 */
export function artifactHeaders(visibility: 'public' | 'private', sha256: string, type: string): Record<string, string> {
  return {
    'Cache-Control': `${visibility}, max-age=31536000, immutable`,
    ETag: `"${sha256}"`,
    'Content-Type': type,
    'X-Content-Type-Options': 'nosniff',
    'Content-Security-Policy': "default-src 'none'; sandbox",
    'Cross-Origin-Resource-Policy': visibility === 'public' ? 'cross-origin' : 'same-origin',
  }
}

/**
 * Answers a list or a selection: the document with a weak entity tag of its text, kept sixty seconds by anyone for a caller without a
 * credential and by the caller alone for one with, varying by the credential since the answer does, and 304 for a request that holds it.
 *
 * @param request - The read.
 * @param document - The list or selection to send.
 * @param identified - Whether the caller presented a credential.
 * @returns 200 with the document, or 304.
 *
 * @example A selection asked again with its tag
 * ```typescript
 * declare const request: ServiceRequest // If-None-Match with the tag of the same selection
 *
 * answerListing(request, { schema: 1, name: 'demo-clock-shell' }, false).status // => 304
 * ```
 */
export function answerListing(request: ServiceRequest, document: unknown, identified: boolean): ServiceResponse {
  const body = stringify(document)
  const tag = `W/"${createHash('sha256').update(body).digest('hex').slice(0, 32)}"`
  const headers = {
    ETag: tag,
    'Cache-Control': `${identified ? 'private' : 'public'}, max-age=${LISTING_SECONDS}`,
    Vary: 'Authorization, X-Api-Key',
  }
  return isHeld(request, tag)
    ? { status: 304, headers, body: null }
    : { status: 200, headers: { 'Content-Type': 'application/json; charset=utf-8', ...headers }, body: Buffer.from(body) }
}
