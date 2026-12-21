import type { Handler } from '@hyperfrontend/server'
import type { MaybeIdentified } from '@hyperfrontend/server/identity'
import type { CommitParams, PageDeps, RepositoryParams, RestParams, Visit } from './visit'
import { freeze } from '@hyperfrontend/immutable-api-utils/built-in-copy/object'
import { createSet } from '@hyperfrontend/immutable-api-utils/built-in-copy/set'
import { httpError } from '@hyperfrontend/server'
import { segmentsOf } from './browse'
import { byDate } from './conventions'
import { escapeHtml } from './html'
import { isObjectId, resolveName, resolveRevision } from './resolve'
import { changeRows } from './views/changes'
import { commitView } from './views/commit'
import { commitRows, pagerView } from './views/commits'
import { compareView } from './views/compare'
import { note } from './views/parts'
import { refsView } from './views/refs'
import { historyNav } from './views/strip'
import { answerPage, enterRepository, inPageSlot } from './visit'

/** The pages of a repository's history. */
export interface HistoryHandlers {
  /** Thirty changesets from a revision: the steps of its first-parent line. */
  readonly changes: Handler<MaybeIdentified, RestParams>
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

/** How many changesets a page of changes shows. */
export const CHANGES_PER_PAGE = 30

/** The last page of commits or of changes served. */
export const MOST_COMMIT_PAGES = 200

/** The most commits a comparison lists. */
export const MOST_COMPARED = 250

/** The most branches or tags a page shows. */
export const MOST_REFS = 1000

/**
 * Reads the number of a page from an address.
 *
 * @param asked - The `page` of the query, or `null`.
 * @returns The number, from 1 to 200.
 * @throws {HttpError} 400 `invalid-page` for anything else.
 */
function pageOf(asked: string | null): number {
  const page = /^[1-9][0-9]{0,2}$/.test(asked ?? '1') ? Number(asked ?? '1') : 0
  if (page < 1 || page > MOST_COMMIT_PAGES) throw httpError(400, 'invalid-page')
  return page
}

/**
 * Builds the pages of a repository's history: its changesets and its commits by page, one commit, a comparison, its branches and its
 * tags. Each makes its Git calls under one slot of the pages' pool.
 *
 * @param deps - What the pages are built from.
 * @returns The six handlers.
 *
 * @example The route of a commit's page
 * ```typescript
 * const { commit } = historyHandlers(deps)
 * route('GET', '/:ns/:repo/commit/:id', guard(front, commit))
 * ```
 */
export function historyHandlers(deps: PageDeps): HistoryHandlers {
  const { conventions, runtime } = deps
  const pathOf = (visit: Visit): string => `${visit.record.namespace}/${visit.record.name}`
  const refsPage =
    (kind: 'branches' | 'tags'): Handler<MaybeIdentified, RepositoryParams> =>
    async (request, context) => {
      const visit = await enterRepository(deps, request, context)
      const refs = await inPageSlot(deps, visit, context.signal, () => visit.git.refs())
      const trunk = visit.record.defaultBranch
      const ordered =
        kind === 'tags'
          ? conventions.newestFirst([...refs.tags.values()])
          : // why: the trunk is what every other branch is read against, so it is first whenever it last moved
            [...byDate([...refs.heads.values()])].sort((left, right) => Number(right.name === trunk) - Number(left.name === trunk))
      return answerPage(deps, visit, {
        title: `${kind === 'tags' ? 'Tags' : 'Branches'} · ${pathOf(visit)}`,
        body: [
          historyNav(visit.names, trunk, kind === 'tags' ? 'Tags' : 'Branches'),
          refsView({
            base: visit.names.base,
            kind,
            refs: ordered.slice(0, MOST_REFS),
            more: ordered.length > MOST_REFS,
            trunk,
            now: runtime.now(),
          }),
        ].join('\n'),
        canonical: `${visit.names.base}/${kind}`,
      })
    }
  return freeze({
    changes: async (request, context) => {
      const visit = await enterRepository(deps, request, context)
      const page = pageOf(request.query.get('page'))
      const picked = request.query.get('class')
      if (picked !== null && !/^[a-z0-9-]{1,24}$/.test(picked)) throw httpError(400, 'invalid-class')
      const read = await inPageSlot(deps, visit, context.signal, async () => {
        const resolved = await resolveRevision(visit.source, segmentsOf(request.params.rest))
        if (resolved === null || resolved.path.length > 0) throw httpError(404, 'not-found')
        return { resolved, list: await visit.changes.changesets(resolved.commit, (page - 1) * CHANGES_PER_PAGE, CHANGES_PER_PAGE + 1) }
      })
      const sets = read.list.sets.slice(0, CHANGES_PER_PAGE)
      const types = [...createSet(sets.flatMap((set) => conventions.classOf(set.subject)?.type ?? []))].sort()
      const filter =
        types.length === 0
          ? ''
          : `<ul class="facts"><li class="fact"><a href="?"${picked === null ? ' aria-current="true"' : ''}>Every class</a></li>${types.map((type) => `<li class="fact"><a href="?class=${type}"${type === picked ? ' aria-current="true"' : ''}>${type}</a></li>`).join('')}</ul>`
      return answerPage(deps, visit, {
        title: `Changes of ${read.resolved.revision} · ${pathOf(visit)}`,
        body: [
          historyNav(visit.names, read.resolved.revision, 'Changes'),
          `<h2>Changes of <code>${escapeHtml(read.resolved.revision)}</code></h2>`,
          note('Each row is one step of this branch: a merge with everything it brought, or a single commit.'),
          filter,
          changeRows({
            base: visit.names.base,
            sets: picked === null ? sets : sets.filter((set) => conventions.classOf(set.subject)?.type === picked),
            classOf: conventions.classOf,
            now: runtime.now(),
          }),
          pagerView(
            page,
            read.list.sets.length > CHANGES_PER_PAGE && page < MOST_COMMIT_PAGES,
            picked === null ? '' : `class=${picked}&amp;`
          ),
        ].join('\n'),
      })
    },
    commits: async (request, context) => {
      const visit = await enterRepository(deps, request, context)
      const page = pageOf(request.query.get('page'))
      const read = await inPageSlot(deps, visit, context.signal, async () => {
        const resolved = await resolveRevision(visit.source, segmentsOf(request.params.rest))
        // why: what follows the revision would read as a path filter, which this page does not have
        if (resolved === null || resolved.path.length > 0) throw httpError(404, 'not-found')
        return { resolved, list: await visit.git.log(resolved.commit, null, (page - 1) * COMMITS_PER_PAGE, COMMITS_PER_PAGE + 1) }
      })
      return answerPage(deps, visit, {
        title: `Commits of ${read.resolved.revision} · ${pathOf(visit)}`,
        body: [
          historyNav(visit.names, read.resolved.revision, 'Commits'),
          `<h2>Commits of <code>${escapeHtml(read.resolved.revision)}</code></h2>`,
          commitRows({
            base: visit.names.base,
            commits: read.list.commits.slice(0, COMMITS_PER_PAGE),
            classOf: conventions.classOf,
            now: runtime.now(),
          }),
          pagerView(page, read.list.commits.length > COMMITS_PER_PAGE && page < MOST_COMMIT_PAGES, ''),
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
      return answerPage(deps, visit, {
        title: `Commit ${id.slice(0, 10)} · ${pathOf(visit)}`,
        body: [
          historyNav(visit.names, visit.record.defaultBranch, null),
          commitView({
            base: visit.names.base,
            id,
            ...read,
            klass: conventions.classOf(read.detail.message.split(/\r?\n/, 1)[0] as string),
            now: runtime.now(),
          }),
        ].join('\n'),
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
      return answerPage(deps, visit, {
        title: `${read.from.revision}...${read.to.revision} · ${pathOf(visit)}`,
        body: [
          historyNav(visit.names, visit.record.defaultBranch, null),
          compareView({
            base: visit.names.base,
            from: read.from.revision,
            to: read.to.revision,
            commits: read.list.commits.slice(0, MOST_COMPARED),
            more: read.list.truncated || read.list.commits.length > MOST_COMPARED,
            diff: read.diff,
            classOf: conventions.classOf,
            now: runtime.now(),
          }),
        ].join('\n'),
      })
    },
    branches: refsPage('branches'),
    tags: refsPage('tags'),
  })
}
