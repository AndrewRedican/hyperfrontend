import type { Handler } from '@hyperfrontend/server'
import type { MaybeIdentified } from '@hyperfrontend/server/identity'
import type { RefTip } from './git'
import type { CommitParams, PageDeps, RepositoryParams, RestParams } from './visit'
import { freeze } from '@hyperfrontend/immutable-api-utils/built-in-copy/object'
import { httpError } from '@hyperfrontend/server'
import { segmentsOf } from './browse'
import { isObjectId, resolveName, resolveRevision } from './resolve'
import { commitView } from './views/commit'
import { commitsView } from './views/commits'
import { compareView } from './views/compare'
import { repositoryHead } from './views/parts'
import { refsView } from './views/refs'
import { answerPage, enterRepository, inPageSlot } from './visit'

/** The pages of a repository's history. */
export interface HistoryHandlers {
  /** Fifty commits from a revision. */
  readonly commits: Handler<MaybeIdentified, RestParams>
  /** One commit and its diff. */
  readonly commit: Handler<MaybeIdentified, CommitParams>
  /** What one revision has that another has not. */
  readonly compare: Handler<MaybeIdentified, RestParams>
  /** The branches. */
  readonly branches: Handler<MaybeIdentified, RepositoryParams>
  /** The tags. */
  readonly tags: Handler<MaybeIdentified, RepositoryParams>
}

/** How many commits a page of commits shows. */
export const COMMITS_PER_PAGE = 50

/** The last page of commits served. */
export const MOST_COMMIT_PAGES = 200

/** The most commits a comparison lists. */
export const MOST_COMPARED = 250

/** The most branches or tags a page shows. */
export const MOST_REFS = 1000

/**
 * Orders refs newest first, and by name where two are as new.
 *
 * @param refs - The branches or the tags, by name.
 * @returns The refs in the order their page shows them.
 */
function newestFirst(refs: ReadonlyMap<string, RefTip>): readonly RefTip[] {
  return [...refs.values()].sort((left, right) => right.created - left.created || (left.name < right.name ? -1 : 1))
}

/**
 * Builds the pages of a repository's history: its commits by page, one commit, a comparison, its branches and its tags. Each makes its
 * Git calls under one slot of the pages' pool.
 *
 * @param deps - What the pages are built from.
 * @returns The five handlers.
 *
 * @example The route of a commit's page
 * ```typescript
 * const { commit } = historyHandlers(deps)
 * route('GET', '/:ns/:repo/commit/:id', guard(front, commit))
 * ```
 */
export function historyHandlers(deps: PageDeps): HistoryHandlers {
  const refsPage =
    (heading: 'Branches' | 'Tags'): Handler<MaybeIdentified, RepositoryParams> =>
    async (request, context) => {
      const visit = await enterRepository(deps, request, context)
      const refs = await inPageSlot(deps, visit, context.signal, () => visit.git.refs())
      const ordered = newestFirst(heading === 'Branches' ? refs.heads : refs.tags)
      return answerPage(deps, request, visit, {
        title: `${heading} · ${visit.record.namespace}/${visit.record.name}`,
        body: [
          repositoryHead(visit.names),
          refsView({ base: visit.names.base, heading, refs: ordered.slice(0, MOST_REFS), more: ordered.length > MOST_REFS }),
        ].join('\n'),
      })
    }
  return freeze({
    commits: async (request, context) => {
      const visit = await enterRepository(deps, request, context)
      const asked = request.query.get('page') ?? '1'
      const page = /^[1-9][0-9]{0,2}$/.test(asked) ? Number(asked) : 0
      if (page < 1 || page > MOST_COMMIT_PAGES) throw httpError(400, 'invalid-page')
      const read = await inPageSlot(deps, visit, context.signal, async () => {
        const resolved = await resolveRevision(visit.source, segmentsOf(request.params.rest))
        // why: what follows the revision would read as a path filter, which this page does not have
        if (resolved === null || resolved.path.length > 0) throw httpError(404, 'not-found')
        return { resolved, list: await visit.git.log(resolved.commit, null, (page - 1) * COMMITS_PER_PAGE, COMMITS_PER_PAGE + 1) }
      })
      return answerPage(deps, request, visit, {
        title: `Commits of ${read.resolved.revision} · ${visit.record.namespace}/${visit.record.name}`,
        body: [
          repositoryHead(visit.names),
          commitsView({
            base: visit.names.base,
            revision: read.resolved.revision,
            commits: read.list.commits.slice(0, COMMITS_PER_PAGE),
            page,
            older: read.list.commits.length > COMMITS_PER_PAGE && page < MOST_COMMIT_PAGES,
          }),
        ].join('\n'),
      })
    },
    commit: async (request, context) => {
      const visit = await enterRepository(deps, request, context)
      const { id } = request.params
      if (!isObjectId(visit.source.hex, id)) throw httpError(404, 'not-found')
      const read = await inPageSlot(deps, visit, context.signal, async () => {
        const detail = (await visit.git.typeOf(id)) === 'commit' ? await visit.git.commit(id) : null
        if (detail === null) throw httpError(404, 'not-found')
        return { detail, diff: await visit.git.diff(detail.parents[0] ?? null, id) }
      })
      return answerPage(deps, request, visit, {
        title: `Commit ${id.slice(0, 10)} · ${visit.record.namespace}/${visit.record.name}`,
        body: [repositoryHead(visit.names), commitView({ base: visit.names.base, id, ...read })].join('\n'),
      })
    },
    compare: async (request, context) => {
      const visit = await enterRepository(deps, request, context)
      const { rest } = request.params
      const dots = rest.indexOf('...')
      // why: two dots would compare the tips and never their common ancestor, which is another page than this one
      if (dots === -1) throw httpError(404, 'not-found')
      const read = await inPageSlot(deps, visit, context.signal, async () => {
        const from = await resolveName(visit.source, rest.slice(0, dots))
        const to = from === null ? null : await resolveName(visit.source, rest.slice(dots + 3))
        if (from === null || to === null) throw httpError(404, 'not-found')
        const list = await visit.git.log(to.commit, from.commit, 0, MOST_COMPARED + 1)
        const ancestor = await visit.git.mergeBase(from.commit, to.commit)
        return { from, to, list, diff: ancestor === null ? null : await visit.git.diff(ancestor, to.commit) }
      })
      return answerPage(deps, request, visit, {
        title: `${read.from.revision}...${read.to.revision} · ${visit.record.namespace}/${visit.record.name}`,
        body: [
          repositoryHead(visit.names),
          compareView({
            base: visit.names.base,
            from: read.from.revision,
            to: read.to.revision,
            commits: read.list.commits.slice(0, MOST_COMPARED),
            more: read.list.truncated || read.list.commits.length > MOST_COMPARED,
            diff: read.diff,
          }),
        ].join('\n'),
      })
    },
    branches: refsPage('Branches'),
    tags: refsPage('Tags'),
  })
}
