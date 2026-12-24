import type { Handler, ServiceResponse } from '@hyperfrontend/server'
import type { MaybeIdentified } from '@hyperfrontend/server/identity'
import type { Changeset, Touch } from './changes'
import type { RefTip, TreeEntry, TreeListing } from './git'
import type { Stance } from './prefs'
import type { ReadmePlan } from './readme-plan'
import type { Resolved } from './resolve'
import type { BlobFace } from './views/blob'
import type { StartPick } from './views/repository'
import type { PageContext, PageDeps, RepositoryParams, RestParams, Visit } from './visit'
import { freeze } from '@hyperfrontend/immutable-api-utils/built-in-copy/object'
import { httpError } from '@hyperfrontend/server'
import { heatOf, touchesOf } from './changes'
import { isBinary } from './git'
import { escapeHtml } from './html'
import { highlight } from './lex/highlight'
import { provenanceOf } from './provenance'
import { joinReadme } from './readme'
import { planReadme, README_MARKDOWN_BYTES, settleReadme } from './readme-plan'
import { resolveRevision, walkPath } from './resolve'
import { endingOf, helpOf, isPicture } from './roles'
import { blobView, PAGE_SHOWN_LINES } from './views/blob'
import { changeRows } from './views/changes'
import { addressOf, note, plainAddress } from './views/parts'
import { readmeView } from './views/readme'
import { emptyView, ledeView, startView } from './views/repository'
import { rowsView } from './views/rows'
import { stripView } from './views/strip'
import { pathView } from './views/tree'
import { answerPage, enterRepository, inPageSlot } from './visit'

/** The pages of a repository's files. */
export interface BrowseHandlers {
  /** The repository's own page, in the reader's stance. */
  readonly repository: Handler<MaybeIdentified, RepositoryParams>
  /** A directory at a revision. */
  readonly tree: Handler<MaybeIdentified, RestParams>
  /** A file at a revision. */
  readonly blob: Handler<MaybeIdentified, RestParams>
}

/** What a listing of a directory reads under its slot. */
export interface DirectoryRead {
  /** The commit's root tree. */
  readonly root: string
  /** The directory's entries. */
  readonly listing: TreeListing
  /** The changesets read: the latest, or the latest thirty for a reader who traces. */
  readonly sets: readonly Changeset[]
  /** When each path was last touched within them. */
  readonly touches: ReadonlyMap<string, Touch>
}

/** What a directory's page reads under its slot. */
interface PageRead extends DirectoryRead {
  /** The revision and the path. */
  readonly resolved: Resolved
  /** What is known of its README. */
  readonly readme: ReadmePlan
  /** The newest tags first, for the repository's own page. */
  readonly tags: readonly RefTip[]
  /** Where to start, for the repository's own page read to understand. */
  readonly picks: readonly StartPick[]
}

/** The most entries of a directory a page shows. */
export const MOST_ENTRIES = 5000

/** The largest file a page shows, in bytes. */
export const BLOB_SHOWN_BYTES = 1048576

/** The largest page of a file's text, in bytes of HTML; past it the file is linked and not shown. */
export const PAGE_BYTES = 4194304

/** How many changesets a reader who traces has read for them. */
export const TRACE_SETS = 30

// note: How many files a newcomer is pointed to, and how helpful one must be to be among them.
const START_PICKS = 4
const START_HELP = 0.45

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
 * Reads a directory at a commit and what changed lately, for its page or for the fragment a row unfolds.
 *
 * @param visit - The request about the repository.
 * @param commit - The object name the directory is read at.
 * @param path - The directory's segments.
 * @param stance - The reader's stance, which decides how many changesets are read.
 * @returns The entries and the changesets.
 * @throws {HttpError} 404 `not-found` for a path that names no directory.
 *
 * @example A directory read within the page slot
 * ```typescript
 * const read = await inPageSlot(deps, visit, context.signal, () => readDirectory(visit, commit, ['src'], 'inspect'))
 * ```
 */
export async function readDirectory(visit: Visit, commit: string, path: readonly string[], stance: Stance): Promise<DirectoryRead> {
  const root = await visit.git.treeOf(commit)
  const entry = await walkPath(visit.git, root, path)
  if (entry === null || entry.type !== 'tree') throw httpError(404, 'not-found')
  const listing = await visit.git.tree(entry.id)
  const { sets } = await visit.changes.changesets(commit, 0, stance === 'trace' ? TRACE_SETS : 1)
  return { root, listing, sets, touches: touchesOf(sets) }
}

/**
 * Writes the rows of a directory that was read.
 *
 * @param visit - The request about the repository.
 * @param read - What was read.
 * @param place - The revision as the address wrote it, the commit, and the directory's segments.
 * @param now - The present, in milliseconds.
 * @param current - The name of the file being read beside the listing, or `null`; a listing beside a file is never grouped.
 * @param whole - Whether the listing is a page's own.
 * @returns The rows, with a line for a directory that holds more than is shown.
 *
 * @example The rows of a repository's root
 * ```typescript
 * directoryRows(visit, read, { revision: 'main', commit, path: [], pinned: false }, runtime.now(), null, true)
 * ```
 */
export function directoryRows(
  visit: Visit,
  read: DirectoryRead,
  place: Resolved,
  now: number,
  current: string | null,
  whole: boolean
): string {
  const rows = rowsView({
    base: visit.names.base,
    revision: place.revision,
    commit: place.commit,
    path: place.path,
    entries: read.listing.entries.slice(0, MOST_ENTRIES),
    stance: visit.prefs.stance,
    touches: read.touches,
    sets: read.sets,
    now,
    current,
    whole,
  })
  return `${rows}${read.listing.truncated || read.listing.entries.length > MOST_ENTRIES ? note('This directory holds more entries than the 5,000 shown.') : ''}`
}

/**
 * Chooses where a newcomer starts: the files most likely to help, the README the page shows itself left out.
 *
 * @param files - Every file of the commit, by path.
 * @returns At most four files, the most helpful first.
 */
function startPicks(files: readonly TreeEntry[]): readonly StartPick[] {
  return files
    .filter((file) => file.type === 'blob' && file.mode !== '120000' && !file.name.toLowerCase().startsWith('readme'))
    .map((file) => ({ path: file.name.split('/'), mode: file.mode }))
    .map((pick) => ({ pick, help: helpOf(pick.path) }))
    .filter(({ help }) => help >= START_HELP)
    .sort((left, right) => right.help - left.help || (left.pick.path.join('/') < right.pick.path.join('/') ? -1 : 1))
    .slice(0, START_PICKS)
    .map(({ pick }) => pick)
}

/**
 * Builds the pages of a repository's files: its own page, a directory and a file, each in the reader's stance. Each makes its Git calls
 * under one slot of the pages' pool and gives it back before it waits for a render of Markdown.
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
  const { runtime } = deps
  const clone = (visit: Visit): string => `${runtime.values.http.FORGE_ORIGIN}${visit.names.base}.git`
  const strip = async (visit: Visit, latest: RefTip | null, stances = true): Promise<string> =>
    stripView({
      names: visit.names,
      record: visit.record,
      provenance: await provenanceOf(deps, visit.record),
      latest,
      stance: stances ? visit.prefs.stance : null,
      here: visit.here,
      clone: clone(visit),
      now: runtime.now(),
    })
  const placeOf = (visit: Visit, resolved: Resolved, directory: readonly string[]): Parameters<typeof joinReadme>[1] => ({
    base: visit.names.base,
    revision: resolved.revision
      .split('/')
      .map((part) => encodeURIComponent(part))
      .join('/'),
    directory,
  })
  const isTrunk = (visit: Visit, resolved: Resolved): boolean =>
    resolved.revision === visit.record.defaultBranch || resolved.revision === 'HEAD'
  const directory = async (context: PageContext, visit: Visit, segments: readonly string[] | null): Promise<ServiceResponse> => {
    const { stance } = visit.prefs
    const own = segments === null
    const path = `${visit.record.namespace}/${visit.record.name}`
    const read = await inPageSlot(deps, visit, context.signal, async (): Promise<PageRead | null> => {
      const resolved = await resolveRevision(visit.source, segments ?? visit.record.defaultBranch.split('/'))
      if (resolved === null) return null
      const found = await readDirectory(visit, resolved.commit, resolved.path, stance)
      return {
        ...found,
        resolved,
        readme:
          stance === 'trace'
            ? null
            : await planReadme({ git: visit.git, readme: deps.readme }, found.listing.entries, placeOf(visit, resolved, resolved.path)),
        tags: own ? deps.conventions.newestFirst([...(await visit.git.refs()).tags.values()]) : [],
        picks: own && stance === 'read' ? startPicks((await visit.changes.files(found.root)).entries) : [],
      }
    })
    if (read === null) {
      // why: a directory's address names a revision the repository lacks, while the repository's own page of a repository without a commit says how to make one
      if (!own) throw httpError(404, 'not-found')
      return answerPage(deps, visit, {
        title: path,
        // why: the three stances show one and the same page of a repository without a commit, so none is offered
        body: `${await strip(visit, null, false)}${ledeView(visit.record)}${emptyView(visit.record, clone(visit))}`,
      })
    }
    const { resolved } = read
    const now = runtime.now()
    const readme = readmeView(await settleReadme(deps.readme, read.readme))
    const rows = directoryRows(visit, read, resolved, now, null, true)
    const where = pathView({ base: visit.names.base, revision: resolved.revision, path: resolved.path, trunk: isTrunk(visit, resolved) })
    const head = await strip(visit, read.tags[0] ?? null)
    const body =
      stance === 'trace'
        ? [
            head,
            own ? '' : where,
            own
              ? `<h2 class="label">Latest changes on ${escapeHtml(resolved.revision)}</h2>${changeRows({ base: visit.names.base, sets: read.sets.slice(0, 12), classOf: deps.conventions.classOf, now })}<nav class="pages"><a class="btn" href="${addressOf(visit.names.base, 'changes', resolved.revision, [])}">All changes</a><a class="btn" href="${addressOf(visit.names.base, 'commits', resolved.revision, [])}">Every commit</a></nav><h2 class="label">Files, by what changed last</h2>`
              : '',
            rows,
          ]
        : stance === 'inspect'
          ? [head, where, readme === '' ? rows : `<div class="split"><div class="side">${rows}</div><div>${readme}</div></div>`]
          : [
              head,
              own ? ledeView(visit.record) : where,
              readme === ''
                ? `${startView(visit.names.base, resolved.revision, read.picks)}${rows}`
                : `<div class="split read"><div class="first">${startView(visit.names.base, resolved.revision, read.picks)}</div><div class="main">${readme}</div><div class="rest">${rows}</div></div>`,
            ]
    return answerPage(deps, visit, {
      title: own ? path : `${resolved.path.join('/') || '/'} at ${resolved.revision} · ${path}`,
      body: body.join('\n'),
      stanced: true,
      ...(own && visit.record.description !== null ? { description: visit.record.description } : {}),
      ...(resolved.pinned
        ? {}
        : { canonical: own ? visit.names.base : plainAddress(visit.names.base, 'tree', resolved.revision, resolved.path) }),
    })
  }
  return freeze({
    repository: async (request, context) => directory(context, await enterRepository(deps, request, context), null),
    tree: async (request, context) => directory(context, await enterRepository(deps, request, context), segmentsOf(request.params.rest)),
    blob: async (request, context) => {
      const visit = await enterRepository(deps, request, context)
      const { stance } = visit.prefs
      const read = await inPageSlot(deps, visit, context.signal, async () => {
        const resolved = await resolveRevision(visit.source, segmentsOf(request.params.rest))
        const root = resolved === null ? null : await visit.git.treeOf(resolved.commit)
        const entry = resolved === null || root === null ? null : await walkPath(visit.git, root, resolved.path)
        if (resolved === null || root === null || entry === null || entry.type !== 'blob') throw httpError(404, 'not-found')
        const picture = isPicture(entry.name)
        const bytes = picture || (entry.size as number) > BLOB_SHOWN_BYTES ? null : (await visit.git.blob(entry.id, BLOB_SHOWN_BYTES)).bytes
        const beside = stance === 'inspect' ? await readDirectory(visit, resolved.commit, resolved.path.slice(0, -1), stance) : null
        return {
          resolved,
          entry,
          picture,
          bytes,
          beside,
          touches: beside === null ? touchesOf((await visit.changes.changesets(resolved.commit, 0, 1)).sets) : beside.touches,
        }
      })
      const { resolved, entry, bytes } = read
      const name = entry.name
      const text = bytes === null || isBinary(bytes) ? null : bytes.toString('utf8')
      const markdown = ['md', 'markdown'].includes(endingOf(name)) && entry.mode !== '120000'
      const asked = request.query.get('face') ?? (stance === 'read' ? 'rendered' : 'source')
      const renders =
        markdown && text !== null && asked === 'rendered' && deps.readme.enabled && (entry.size as number) <= README_MARKDOWN_BYTES
      const outcome = renders ? (deps.readme.cached(entry.id) ?? (await deps.readme.render(entry.id, text))) : null
      const lines = text === null || outcome?.kind === 'rendered' ? [] : highlight(name, text)
      const shown = lines.slice(0, PAGE_SHOWN_LINES)
      const fits = shown.reduce((sum, line) => sum + line.length + 64, 0) <= PAGE_BYTES
      const face: BlobFace = read.picture
        ? 'picture'
        : text === null || !fits
          ? bytes === null || !fits
            ? 'large'
            : 'binary'
          : outcome?.kind === 'rendered'
            ? 'rendered'
            : 'source'
      const panel = blobView({
        base: visit.names.base,
        revision: resolved.revision,
        path: resolved.path,
        entry,
        face,
        lines: face === 'source' ? shown : [],
        more: lines.length > PAGE_SHOWN_LINES,
        rendered: outcome?.kind === 'rendered' ? joinReadme(outcome.parts, placeOf(visit, resolved, resolved.path.slice(0, -1))) : '',
        line:
          outcome === null || face !== 'source'
            ? outcome?.kind === 'rendered' && outcome.html
              ? 'This file holds HTML, which is not shown.'
              : null
            : outcome.kind === 'busy'
              ? 'The renderer is busy, so this file is shown as its source; reload the page to render it.'
              : 'This file could not be rendered, so it is shown as its source.',
        markdown,
        heat: heatOf(read.touches, resolved.path.join('/'), false),
      })
      const now = runtime.now()
      const place = { ...resolved, path: resolved.path.slice(0, -1) }
      return answerPage(deps, visit, {
        title: `${resolved.path.join('/')} at ${resolved.revision} · ${visit.record.namespace}/${visit.record.name}`,
        body: [
          await strip(visit, null),
          pathView({ base: visit.names.base, revision: resolved.revision, path: resolved.path, trunk: isTrunk(visit, resolved) }),
          read.beside === null
            ? panel
            : `<div class="split"><div class="side">${directoryRows(visit, read.beside, place, now, name, false)}</div><div>${panel}</div></div>`,
        ].join('\n'),
        stanced: true,
        ...(resolved.pinned ? {} : { canonical: plainAddress(visit.names.base, 'blob', resolved.revision, resolved.path) }),
      })
    },
  })
}
