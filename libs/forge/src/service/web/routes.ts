import type { Route } from '@hyperfrontend/server'
import type { PageDeps } from './visit'
import { freeze } from '@hyperfrontend/immutable-api-utils/built-in-copy/object'
import { chain, guard, route } from '@hyperfrontend/server'
import { aboutHandler } from './about'
import { browseHandlers } from './browse'
import { fragmentHandlers } from './fragments'
import { historyHandlers } from './history'
import { listingHandlers } from './listing'
import { rawHandler } from './raw'

/**
 * Builds the read-only pages: the home page, the About page and a namespace's, a repository's own page, its directories, files and their
 * bytes, the fragments a row unfolds and previews, its changesets, its commits, one commit, a comparison, its branches and its tags. Each is behind the pages' identity, a session or nobody, and the caller
 * limit. The paths are the ones the `forge` address scheme writes, so every address it writes is answered.
 *
 * @param deps - What the pages are built from.
 * @returns The routes, by name.
 *
 * @example In the instance's router
 * ```typescript
 * router({ ...pageRoutes({ runtime, registry, identities, egress, limits, readme }) })
 * ```
 */
export function pageRoutes(deps: PageDeps): Readonly<Record<string, Route>> {
  const front = chain(deps.identities.optional.step, deps.limits.caller)
  const listing = listingHandlers(deps)
  const browse = browseHandlers(deps)
  const history = historyHandlers(deps)
  const fragments = fragmentHandlers(deps)
  return freeze({
    'web.home': route('GET', '/', guard(front, listing.home)),
    'web.about': route('GET', '/-/about', guard(front, aboutHandler(deps))),
    'web.namespace': route('GET', '/:ns', guard(front, listing.namespace)),
    'web.repository': route('GET', '/:ns/:repo', guard(front, browse.repository)),
    'web.tree': route('GET', '/:ns/:repo/tree/*rest', guard(front, browse.tree)),
    'web.blob': route('GET', '/:ns/:repo/blob/*rest', guard(front, browse.blob)),
    'web.raw': route('GET', '/:ns/:repo/raw/*rest', guard(front, rawHandler(deps))),
    'web.fold': route('GET', '/:ns/:repo/fold/*rest', guard(front, fragments.fold)),
    'web.peek': route('GET', '/:ns/:repo/peek/*rest', guard(front, fragments.peek)),
    'web.changes': route('GET', '/:ns/:repo/changes/*rest', guard(front, history.changes)),
    'web.commits': route('GET', '/:ns/:repo/commits/*rest', guard(front, history.commits)),
    'web.commit': route('GET', '/:ns/:repo/commit/:id', guard(front, history.commit)),
    'web.compare': route('GET', '/:ns/:repo/compare/*rest', guard(front, history.compare)),
    'web.branches': route('GET', '/:ns/:repo/branches', guard(front, history.branches)),
    'web.tags': route('GET', '/:ns/:repo/tags', guard(front, history.tags)),
  })
}
