import type { TypeDocOutput } from '@/components/api-reference/types'
import { sharedPlace } from '@/components/api-reference/api-entries'
import { getLibraryApi, getManifest } from './docs-loader'
import { libraryRoute } from './library-routes'

/**
 * The route of the shared page that a library page under a platform's root is a view of. The
 * browser and Node.js entry points of an isomorphic API, and the folders holding them, are each
 * documented once on a shared page, which their own pages name as canonical.
 *
 * @param route - A site route with a trailing slash, such as `/docs/libraries/network-protocol/browser/channel/`
 * @returns The shared page's route with a trailing slash, or null for a page under no platform's root
 *
 * @example
 * ```typescript
 * sharedPageRoute('/docs/libraries/network-protocol/browser/channel/') // '/docs/libraries/network-protocol/channel/'
 * sharedPageRoute('/docs/libraries/utils/string/node/') // '/docs/libraries/utils/string/'
 * sharedPageRoute('/docs/libraries/network-protocol/queue/') // null
 * ```
 */
export function sharedPageRoute(route: string): string | null {
  for (const library of getManifest()?.libraries ?? []) {
    const base = `${libraryRoute(library.slug, library.category)}/`
    if (!route.startsWith(base) || route === base) continue
    const api = getLibraryApi(library.slug) as TypeDocOutput | null
    const shared = api === null ? null : sharedPlace(api, route.slice(base.length, -1))
    if (shared !== null) return `${base}${shared === '' ? '' : `${shared}/`}`
  }
  return null
}
