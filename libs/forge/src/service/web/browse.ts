import type { Handler, ServiceRequest, ServiceResponse } from '@hyperfrontend/server'
import type { MaybeIdentified } from '@hyperfrontend/server/identity'
import type { TreeListing } from './git'
import type { ReadmePlan } from './readme-plan'
import type { Resolved } from './resolve'
import type { PageContext, PageDeps, RepositoryParams, RestParams, Visit } from './visit'
import { freeze } from '@hyperfrontend/immutable-api-utils/built-in-copy/object'
import { httpError } from '@hyperfrontend/server'
import { isBinary } from './git'
import { planReadme, settleReadme } from './readme-plan'
import { resolveRevision, walkPath } from './resolve'
import { blobView } from './views/blob'
import { repositoryHead } from './views/parts'
import { readmeView } from './views/readme'
import { emptyView, summaryView } from './views/repository'
import { treeView } from './views/tree'
import { answerPage, enterRepository, inPageSlot } from './visit'

/** The pages of a repository's files. */
export interface BrowseHandlers {
  /** The repository's own page: the default branch's root directory. */
  readonly repository: Handler<MaybeIdentified, RepositoryParams>
  /** A directory at a revision. */
  readonly tree: Handler<MaybeIdentified, RestParams>
  /** A file at a revision. */
  readonly blob: Handler<MaybeIdentified, RestParams>
}

/** What a directory's page reads under its slot. */
interface DirectoryRead {
  /** The revision and the path. */
  readonly resolved: Resolved
  /** The directory's entries. */
  readonly listing: TreeListing
  /** What is known of its README. */
  readonly readme: ReadmePlan
}

/** The most entries of a directory a page shows. */
export const MOST_ENTRIES = 5000

/** The largest file a page shows, in bytes. */
export const BLOB_SHOWN_BYTES = 1048576

/**
 * Takes apart what an address holds after its route's word. The kernel decoded every segment once and refused a dot segment and an
 * encoded separator, so a slash here always parts two segments; one slash at the very end names the same thing as none.
 *
 * @param rest - Everything after the route's word.
 * @returns The segments, at least one.
 *
 * @example A directory's address written with a slash at its end
 * ```typescript
 * segmentsOf('main/docs/') // => ['main', 'docs']
 * ```
 */
export function segmentsOf(rest: string): readonly string[] {
  const segments = rest.split('/')
  return segments.length > 1 && segments[segments.length - 1] === '' ? segments.slice(0, -1) : segments
}

/**
 * Builds the pages of a repository's files: its own page, a directory and a file. Each makes its Git calls under one slot of the pages'
 * pool and gives it back before it waits for a README's render.
 *
 * @param deps - What the pages are built from.
 * @returns The three handlers.
 *
 * @example The three routes
 * ```typescript
 * const { repository, tree, blob } = browseHandlers(deps)
 * route('GET', '/:ns/:repo/tree/*rest', guard(front, tree))
 * ```
 */
export function browseHandlers(deps: PageDeps): BrowseHandlers {
  const clone = (visit: Visit): string => `${deps.runtime.values.http.FORGE_ORIGIN}${visit.names.base}.git`
  const directory = async (
    request: ServiceRequest<RepositoryParams>,
    context: PageContext,
    visit: Visit,
    segments: readonly string[] | null
  ): Promise<ServiceResponse> => {
    const read = await inPageSlot(deps, visit, context.signal, async (): Promise<DirectoryRead | null> => {
      const resolved = await resolveRevision(visit.source, segments ?? ['HEAD'])
      if (resolved === null) return null
      const entry = await walkPath(visit.git, await visit.git.treeOf(resolved.commit), resolved.path)
      if (entry === null || entry.type !== 'tree') throw httpError(404, 'not-found')
      const listing = await visit.git.tree(entry.id)
      const place = {
        base: visit.names.base,
        revision: resolved.revision
          .split('/')
          .map((part) => encodeURIComponent(part))
          .join('/'),
        directory: resolved.path,
      }
      return { resolved, listing, readme: await planReadme({ git: visit.git, readme: deps.readme }, listing.entries, place) }
    })
    const path = `${visit.record.namespace}/${visit.record.name}`
    const summary = segments === null ? summaryView(visit.record, clone(visit)) : ''
    if (read === null) {
      // why: a directory's address names a revision the repository lacks, while the repository's own page of a repository without a commit says how to make one
      if (segments !== null) throw httpError(404, 'not-found')
      return answerPage(deps, request, visit, {
        title: path,
        body: [repositoryHead(visit.names), emptyView(visit.record, clone(visit))].join('\n'),
      })
    }
    const { resolved, listing } = read
    const readme = await settleReadme(deps.readme, read.readme)
    return answerPage(deps, request, visit, {
      title: segments === null ? path : `${resolved.path.join('/') || '/'} at ${resolved.revision} · ${path}`,
      body: [
        repositoryHead(visit.names),
        summary,
        treeView({
          base: visit.names.base,
          revision: resolved.revision,
          path: resolved.path,
          entries: listing.entries.slice(0, MOST_ENTRIES),
          more: listing.truncated || listing.entries.length > MOST_ENTRIES,
        }),
        readmeView(readme),
      ].join('\n'),
    })
  }
  return freeze({
    repository: async (request, context) => directory(request, context, await enterRepository(deps, request, context), null),
    tree: async (request, context) =>
      directory(request, context, await enterRepository(deps, request, context), segmentsOf(request.params.rest)),
    blob: async (request, context) => {
      const visit = await enterRepository(deps, request, context)
      const read = await inPageSlot(deps, visit, context.signal, async () => {
        const resolved = await resolveRevision(visit.source, segmentsOf(request.params.rest))
        const entry = resolved === null ? null : await walkPath(visit.git, await visit.git.treeOf(resolved.commit), resolved.path)
        if (resolved === null || entry === null || entry.type !== 'blob') throw httpError(404, 'not-found')
        const bytes = (entry.size as number) > BLOB_SHOWN_BYTES ? null : (await visit.git.blob(entry.id, BLOB_SHOWN_BYTES)).bytes
        return { resolved, entry, bytes }
      })
      const { resolved, entry, bytes } = read
      const binary = bytes !== null && isBinary(bytes)
      return answerPage(deps, request, visit, {
        title: `${resolved.path.join('/')} at ${resolved.revision} · ${visit.record.namespace}/${visit.record.name}`,
        body: [
          repositoryHead(visit.names),
          blobView({
            base: visit.names.base,
            revision: resolved.revision,
            path: resolved.path,
            entry,
            text: bytes === null || binary ? null : bytes.toString('utf8'),
            binary,
          }),
        ].join('\n'),
      })
    },
  })
}
