/**
 * Maps a request onto the files of a static export the way the deployed site's static host does, for the local preview's file server.
 *
 * @module lib/site-preview/export-files
 */
import { posix } from 'node:path'
import { parseInt } from '@hyperfrontend/immutable-api-utils/built-in-copy/number'

/** The file an export answers a path with, and the status it answers. */
export interface ExportAnswer {
  /** Path of the file below the export's directory, with forward slashes, or null when the export holds nothing to answer with */
  readonly file: string | null
  /** The status */
  readonly status: 200 | 404
}

/** The bytes of a file a range asks for, the first and the last both included. */
export interface ByteRange {
  /** The first byte */
  readonly start: number
  /** The last byte */
  readonly end: number
}

/** Files of an export that steer the edge and are never answered themselves. */
const EDGE_FILES = ['_headers']

/** The page an export answers a path it does not hold with. */
const NOT_FOUND_PAGE = '404.html'

/**
 * Content type of each kind of file an export holds, as the static host answers it. Markdown takes its type from the export's
 * `_headers` file, which names every Markdown file, so the type here is only what a file missing from it would get.
 */
const CONTENT_TYPES: Readonly<Record<string, string>> = {
  '.avif': 'image/avif',
  '.css': 'text/css; charset=utf-8',
  '.gif': 'image/gif',
  '.html': 'text/html; charset=utf-8',
  '.ico': 'image/x-icon',
  '.jpeg': 'image/jpeg',
  '.jpg': 'image/jpeg',
  '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json',
  '.map': 'application/json',
  '.md': 'text/markdown; charset=utf-8',
  '.mp4': 'video/mp4',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.txt': 'text/plain; charset=utf-8',
  '.wasm': 'application/wasm',
  '.webm': 'video/webm',
  '.webmanifest': 'application/manifest+json',
  '.webp': 'image/webp',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.xml': 'application/xml',
}

/**
 * The file a request's path is answered with.
 *
 * A path ending in `/` is its directory's `index.html`. A path without the slash is the file it names, or else its directory's
 * `index.html`: the host answers both addresses of a page with the page, and the page names the slashed one canonical. Anything
 * else, a path that climbs out of the export, and the edge's own files are answered with the export's 404 page.
 *
 * @param urlPath - The URL path asked for, without its query, still percent-encoded
 * @param isFile - Whether the export holds a file at a path below its directory
 * @returns The file and the status
 * @example
 * ```ts
 * exportAnswer('/docs/', (file) => file === 'docs/index.html') // { file: 'docs/index.html', status: 200 }
 * exportAnswer('/docs', (file) => file === 'docs/index.html') // { file: 'docs/index.html', status: 200 }
 * ```
 */
export function exportAnswer(urlPath: string, isFile: (file: string) => boolean): ExportAnswer {
  const notFound: ExportAnswer = { file: isFile(NOT_FOUND_PAGE) ? NOT_FOUND_PAGE : null, status: 404 }
  let decoded: string
  try {
    decoded = decodeURIComponent(urlPath)
  } catch {
    return notFound
  }
  const normal = posix.normalize(decoded)
  if (!decoded.startsWith('/') || normal !== decoded || decoded.includes('\0')) return notFound
  const relative = normal.slice(1)
  if (EDGE_FILES.includes(relative)) return notFound
  const candidates = relative === '' || relative.endsWith('/') ? [`${relative}index.html`] : [relative, `${relative}/index.html`]
  const file = candidates.find(isFile)
  return file === undefined ? notFound : { file, status: 200 }
}

/**
 * The content type a file of the export is answered with.
 *
 * @param file - The file's path or name
 * @returns The type its extension names, or `application/octet-stream` for one the host does not name
 * @example
 * ```ts
 * contentTypeOf('docs/index.html') // 'text/html; charset=utf-8'
 * ```
 */
export function contentTypeOf(file: string): string {
  return CONTENT_TYPES[posix.extname(file).toLowerCase()] ?? 'application/octet-stream'
}

/**
 * The bytes a `Range` header asks for, as a player asks for a video: one range, from a first byte to a last or to the end, or the
 * last so many bytes.
 *
 * @param header - The header's value
 * @param size - The file's size in bytes
 * @returns The first and last byte, both included; `'unsatisfiable'` for a range outside the file; null for a header that asks for
 * no single range, which is answered with the whole file
 * @example
 * ```ts
 * byteRange('bytes=0-1', 10) // { start: 0, end: 1 }
 * byteRange('bytes=-3', 10) // { start: 7, end: 9 }
 * ```
 */
export function byteRange(header: string, size: number): ByteRange | 'unsatisfiable' | null {
  const match = /^bytes=(\d*)-(\d*)$/.exec(header.trim())
  if (match === null || (match[1] === '' && match[2] === '')) return null
  const [, first = '', last = ''] = match
  if (first === '') {
    const length = parseInt(last, 10)
    return length === 0 || size === 0 ? 'unsatisfiable' : { start: size - length < 0 ? 0 : size - length, end: size - 1 }
  }
  const start = parseInt(first, 10)
  const end = last === '' || parseInt(last, 10) >= size ? size - 1 : parseInt(last, 10)
  return start >= size || end < start ? 'unsatisfiable' : { start, end }
}

/**
 * Point a machine-readable file's links to the site at the review's origin.
 *
 * The docs generation writes each page's Markdown counterpart and `llms.txt` into `public/` once, naming the deployed origin, and
 * every build of the checkout copies them. A review rewrites its own export's copies, so an agent reading a review follows links into
 * the review. An origin that merely starts with the deployed one, another host, is left as written.
 *
 * @param text - The file's text
 * @param deployed - The deployed site's origin, without a trailing slash
 * @param review - The review's origin, without a trailing slash
 * @returns The text, each link to the deployed site pointed at the review
 * @example
 * ```ts
 * retargetOrigin('[Docs](https://www.hyperfrontend.dev/docs.md)', 'https://www.hyperfrontend.dev', 'http://localhost:3200')
 * // '[Docs](http://localhost:3200/docs.md)'
 * ```
 */
export function retargetOrigin(text: string, deployed: string, review: string): string {
  return text
    .split(deployed)
    .reduce((written, part) => (/^[\w.-]/.test(part) ? `${written}${deployed}${part}` : `${written}${review}${part}`))
}
