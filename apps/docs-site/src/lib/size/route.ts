import type { Compression } from './metrics'
import { readCompression } from './metrics'

/**
 * What a size page's link carries: the version, how figures are compressed,
 * and the entry point that is open. A link to the page as it first loads
 * carries none of them, so the default view has one address.
 */

/** The query parameter naming the version. */
const VERSION_PARAM = 'v'

/** The query parameter naming the compression. */
const COMPRESSION_PARAM = 'c'

/** The query parameter naming the open entry point. */
const ENTRY_PARAM = 'entry'

/** Anything that answers `get(name)` for a query parameter, as `URLSearchParams` and the router's read-only copy both do. */
export interface QuerySource {
  /**
   * Reads one query parameter.
   *
   * @param name - The parameter's name
   * @returns Its value, or null when absent
   */
  get(name: string): string | null
}

/** The view a size page's link asks for. */
export interface SizeRouteState {
  /** The version asked for, or null for the newest. */
  readonly version: string | null
  /** How figures are compressed. */
  readonly compression: Compression
  /** The subpath of the open entry point, or null where the link names none. */
  readonly entry: string | null
}

/**
 * Reads the view a link asks for.
 *
 * @param params - The query parameters of the address
 * @returns The view, each part at its default where the link does not name it
 *
 * @example
 * ```typescript
 * readSizeRoute(createURLSearchParams('v=0.6.0&c=gzip&entry=./service'))
 * // => { version: '0.6.0', compression: 'gzip', entry: './service' }
 * ```
 */
export function readSizeRoute(params: QuerySource): SizeRouteState {
  return { version: params.get(VERSION_PARAM), compression: readCompression(params.get(COMPRESSION_PARAM)), entry: params.get(ENTRY_PARAM) }
}

/**
 * The address of a view of a size page.
 *
 * @param pathname - The page's path
 * @param state - The view
 * @returns The path, with a query string that names only what differs from the page as it first loads
 *
 * @example
 * ```typescript
 * sizeRouteHref('/docs/sizes/forge/', { version: null, compression: 'gzip', entry: './service' })
 * // => '/docs/sizes/forge/?c=gzip&entry=.%2Fservice'
 * ```
 */
export function sizeRouteHref(pathname: string, state: SizeRouteState): string {
  const query = [
    state.version === null ? null : `${VERSION_PARAM}=${encodeURIComponent(state.version)}`,
    state.compression === 'none' ? null : `${COMPRESSION_PARAM}=${state.compression}`,
    state.entry === null ? null : `${ENTRY_PARAM}=${encodeURIComponent(state.entry)}`,
  ].filter((part) => part !== null)
  return query.length === 0 ? pathname : `${pathname}?${query.join('&')}`
}
