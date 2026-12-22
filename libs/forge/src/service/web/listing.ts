import type { Handler, ServiceRequest, ServiceResponse } from '@hyperfrontend/server'
import type { MaybeIdentified } from '@hyperfrontend/server/identity'
import type { RepositoryRecord } from '../registry/documents'
import type { PageContext, PageDeps } from './visit'
import { freeze } from '@hyperfrontend/immutable-api-utils/built-in-copy/object'
import { httpError } from '@hyperfrontend/server'
import { accessOf, listedCaller, meets } from '../registry/access'
import { collaborationsOf, profileIdOf } from '../registry/profiles'
import { isRepositoryName } from '../registry/repositories'
import { judgePath } from '../shield'
import { listingView } from './views/listing'
import { answerPage, enterSite } from './visit'

/** The path parameters of a namespace's page. */
export type NamespaceParams = {
  /** The namespace. */
  readonly ns: string
}

/** The two pages of repositories. */
export interface ListingHandlers {
  /** Every repository the caller can read. */
  readonly home: Handler<MaybeIdentified>
  /** Those of one namespace. */
  readonly namespace: Handler<MaybeIdentified, NamespaceParams>
}

/** How many registry records one page reads: the store's own page. */
export const LISTING_PAGE = 200

/**
 * Builds the home page and a namespace's: one read of at most 200 registry records, by path, from the path `after` names, of which those
 * the caller can read are shown, with a link to the next page while the store has one. A signed-in person first sees the repositories
 * they collaborate on. A namespace the settings do not list is handed to the shield's judge and answered as an unknown path.
 *
 * @param deps - What the pages are built from.
 * @returns The two handlers.
 *
 * @example The two routes
 * ```typescript
 * const { home, namespace } = listingHandlers(deps)
 * route('GET', '/', guard(front, home))
 * route('GET', '/:ns', guard(front, namespace))
 * ```
 */
export function listingHandlers(deps: PageDeps): ListingHandlers {
  const { runtime, registry } = deps
  const { settings, tenant } = runtime
  const { collections } = registry
  const isPath = (after: string, namespace: string | null): boolean => {
    const slash = after.indexOf('/')
    const first = after.slice(0, slash === -1 ? 0 : slash)
    return (
      settings.namespaces.includes(first) && (namespace === null || first === namespace) && isRepositoryName(first, after.slice(slash + 1))
    )
  }
  const listing = async (request: ServiceRequest, context: PageContext, namespace: string | null): Promise<ServiceResponse> => {
    const entered = await enterSite(deps, request, context)
    const after = request.query.get('after')
    if (after !== null && !isPath(after, namespace)) throw httpError(400, 'invalid-after')
    const caller = listedCaller(settings, context.principal)
    const page = await collections.repositories.list(tenant, {
      limit: LISTING_PAGE,
      ...(namespace === null ? {} : { prefix: `${namespace}/` }),
      ...(after === null ? {} : { after }),
    })
    const repositories: RepositoryRecord[] = []
    for (const { value } of page.data) {
      if (value.visibility === 'public' || meets(await accessOf(settings, collections, tenant, caller, value), 'read'))
        repositories.push(value)
    }
    const own = caller === null ? [] : await collaborationsOf(collections, tenant, profileIdOf(caller.issuer, caller.subject))
    return answerPage(deps, entered, {
      title: namespace ?? '',
      body: listingView({
        heading: namespace ?? settings.site.name,
        intro: namespace === null ? (settings.site.intro ?? null) : null,
        own: own.filter(({ record }) => namespace === null || record.namespace === namespace),
        repositories,
        next: page.after ?? null,
      }),
      ...(settings.site.intro === undefined ? {} : { description: settings.site.intro }),
      // why: a first page lists what anyone may see, while a later page is a cut of the same list under an address that moves
      ...(after === null ? { canonical: namespace === null ? '/' : `/${namespace}` } : {}),
    })
  }
  return freeze({
    home: (request, context) => listing(request, context, null),
    namespace: (request, context) => {
      if (!settings.namespaces.includes(request.params.ns)) {
        judgePath(runtime.shield, request, context)
        return deps.identities.optional.refuse(context.principal, { hide: true })
      }
      return listing(request, context, request.params.ns)
    },
  })
}
