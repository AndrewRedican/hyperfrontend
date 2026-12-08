import type { Route, ServiceRequest, Step } from '@hyperfrontend/server'
import type { Identified } from '@hyperfrontend/server/identity'
import type { ReportBlobs } from '../state/blobs'
import type { Held } from '../state/held'
import type { ListedSize } from './model'
import type { NpmAsk, Sizes } from './sizes'
import { SIZE_BOUNDS } from '@hyperfrontend/badges/size-report'
import { guard, httpError, jsonResponse, route } from '@hyperfrontend/server'
import { isVersion, newestFirst } from './model'

/** What the size routes are made with. */
export interface SizeRouteOptions {
  /** The tracked packages: the only packages a size route answers for. */
  readonly packages: readonly string[]
  /** What the service holds. */
  readonly held: Held
  /** The size entries and their writes. */
  readonly sizes: Sizes
  /** Where the reports' bytes are kept. */
  readonly blobs: ReportBlobs
  /** Asks npm, for the check a write makes. */
  readonly ask: NpmAsk
  /** Lets through only a caller the settings grant `sizes:write`, before a byte of the body is read. */
  readonly writers: Step<Identified>
}

// note: the most bytes of a failure record: four short members and a detail of at most 512 characters, each up to four bytes in UTF-8
const FAILURE_BYTES = 4096

// note: no answer to a write is ever kept by a cache
const UNCACHED = { 'Cache-Control': 'no-store' }

/** A package and a version a path names, once both hold. */
interface Named {
  /** The package's full name. */
  readonly name: string
  /** The version, or empty for a route that names none. */
  readonly version: string
}

/**
 * Reads the package and the version a size route's path names.
 *
 * @param request - The routed request.
 * @param packages - The tracked packages.
 * @returns The package and the version.
 * @throws {HttpError} 404 for a package the settings do not track; 400 for a version of another shape.
 */
function namedBy(request: ServiceRequest, packages: readonly string[]): Named {
  const { scope, name, version = '' } = request.params
  const packageName = `${scope as string}/${name as string}`
  if (!packages.includes(packageName)) throw httpError(404, 'not-found')
  if (request.params['version'] !== undefined && !isVersion(version)) throw httpError(400, 'version-invalid')
  return { name: packageName, version }
}

/**
 * Builds the size routes: the list of a package's versions, a verified report as it was received, and the two writes, a report and a
 * failure record, each of which only a caller the settings grant `sizes:write` may make, refused before a byte of its body is read.
 *
 * @param options - See {@link SizeRouteOptions}.
 * @returns The routes, by name, for the kernel's router.
 *
 * @example
 * ```typescript
 * router(sizeRoutes({ packages, held, sizes, blobs, ask, writers: chain(callers.step, requireRole('sizes:write')) }))
 * ```
 */
export function sizeRoutes(options: SizeRouteOptions): Record<string, Route> {
  const { packages, held, sizes, blobs, ask, writers } = options
  return {
    sizeList: route('GET', '/v1/sizes/:scope/:name', (request) => {
      const { name } = namedBy(request, packages)
      const published = held.facts.get(name)?.published ?? {}
      const versions: ListedSize[] = newestFirst(held.sizes.get(name)).map(([version, entry]) => ({
        version,
        format: entry.format,
        state: entry.state,
        reason: entry.reason,
        publishedAt: published[version] ?? null,
        headline: entry.headline,
        packed: entry.packed,
        unpacked: entry.unpacked,
        files: entry.files,
        npm: entry.npm,
      }))
      return jsonResponse(200, { schema: 1, versions }, { 'Cache-Control': 'public, max-age=300' })
    }),
    sizeReport: route('GET', '/v1/sizes/:scope/:name/:version', async (request) => {
      const { name, version } = namedBy(request, packages)
      const entry = held.sizes.get(name)?.get(version)
      const bytes = entry?.state === 'verified' ? await blobs.get(entry.blob as string) : null
      if (bytes === null) throw httpError(404, 'not-found')
      const headers = { ETag: `"${entry?.blob as string}"`, 'Cache-Control': 'public, max-age=86400' }
      if (request.headers['if-none-match'] === headers.ETag) return { status: 304, headers, body: null }
      return { status: 200, headers: { 'Content-Type': 'application/json; charset=utf-8', ...headers }, body: Buffer.from(bytes) }
    }),
    putSizeReport: route(
      'PUT',
      '/v1/sizes/:scope/:name/:version',
      guard(writers, async (request, context) => {
        const { name, version } = namedBy(request, packages)
        const written = await sizes.putReport(context.principal, name, version, await request.body.bytes(SIZE_BOUNDS.reportBytes), ask)
        return jsonResponse(written.status, written.body, UNCACHED)
      })
    ),
    putSizeFailure: route(
      'PUT',
      '/v1/sizes/:scope/:name/:version/failure',
      guard(writers, async (request, context) => {
        const { name, version } = namedBy(request, packages)
        const written = await sizes.putFailure(context.principal, name, version, await request.body.bytes(FAILURE_BYTES), ask)
        return jsonResponse(written.status, written.body, UNCACHED)
      })
    ),
  }
}
