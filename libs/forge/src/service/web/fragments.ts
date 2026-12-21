import type { Handler, ServiceResponse } from '@hyperfrontend/server'
import type { MaybeIdentified } from '@hyperfrontend/server/identity'
import type { PageDeps, RestParams, Visit } from './visit'
import { freeze } from '@hyperfrontend/immutable-api-utils/built-in-copy/object'
import { httpError } from '@hyperfrontend/server'
import { directoryRows, readDirectory, segmentsOf } from './browse'
import { isBinary } from './git'
import { escapeHtml, htmlResponse } from './html'
import { highlight } from './lex/highlight'
import { isLocalAddress } from './prefs'
import { isObjectId, walkPath } from './resolve'
import { isPicture, kindOf } from './roles'
import { addressOf, note, sizeOf } from './views/parts'
import { enterRepository, inPageSlot } from './visit'

/** The fragments a page takes in without leaving: each is judged, bounded and counted as a page is. */
export interface FragmentHandlers {
  /** The entries of a directory at a commit, as rows. */
  readonly fold: Handler<MaybeIdentified, RestParams>
  /** The first lines of a file at a commit. */
  readonly peek: Handler<MaybeIdentified, RestParams>
}

/** How many of a file's first bytes a preview reads. */
export const PEEK_BYTES = 16384

/** How many of a file's first lines a preview shows. */
export const PEEK_LINES = 24

/**
 * Builds the two fragments. Each address pins a commit by its whole id, so what an address names never changes; anything else in the
 * commit's place is an unknown path.
 *
 * @param deps - What the pages are built from.
 * @returns The two handlers.
 *
 * @example The two routes
 * ```typescript
 * const { fold, peek } = fragmentHandlers(deps)
 * route('GET', '/:ns/:repo/fold/*rest', guard(front, fold))
 * ```
 */
export function fragmentHandlers(deps: PageDeps): FragmentHandlers {
  const pinned = (visit: Visit, rest: string): readonly [string, readonly string[]] => {
    const [commit, ...path] = segmentsOf(rest) as [string, ...string[]]
    if (!isObjectId(visit.source.hex, commit)) throw httpError(404, 'not-found')
    return [commit, path]
  }
  const answer = (visit: Visit, html: string): ServiceResponse => {
    const response = htmlResponse(200, html, visit.audience, { 'X-Robots-Tag': 'noindex' })
    if (visit.anonymous) void deps.egress.charge(visit.subject, (response.body as Buffer).length)
    return response
  }
  return freeze({
    fold: async (request, context) => {
      const visit = await enterRepository(deps, request, context)
      const [commit, path] = pinned(visit, request.params.rest)
      const at = request.query.get('at') ?? commit
      // why: the rows link to the revision the page was at, and only a name an address can hold is written into them: no ref's name holds an empty or a dot segment, and a browser would resolve one out of the repository
      if (!isLocalAddress(`/${at}`) || at.length > 255 || at.split('/').some((segment) => ['', '.', '..'].includes(segment)))
        throw httpError(400, 'invalid-revision')
      const read = await inPageSlot(deps, visit, context.signal, async () => {
        if ((await visit.git.commitOf(commit)) !== commit) throw httpError(404, 'not-found')
        return readDirectory(visit, commit, path, visit.prefs.stance)
      })
      return answer(
        visit,
        directoryRows(visit, read, { commit, revision: at, pinned: at === commit, path }, deps.runtime.now(), null, false)
      )
    },
    peek: async (request, context) => {
      const visit = await enterRepository(deps, request, context)
      const [commit, path] = pinned(visit, request.params.rest)
      const read = await inPageSlot(deps, visit, context.signal, async () => {
        const entry = (await visit.git.commitOf(commit)) === commit ? await walkPath(visit.git, await visit.git.treeOf(commit), path) : null
        if (entry === null || entry.type !== 'blob') throw httpError(404, 'not-found')
        return { entry, read: isPicture(entry.name) ? null : await visit.git.blob(entry.id, PEEK_BYTES) }
      })
      const { entry } = read
      const size = sizeOf(entry.size as number)
      const kind = kindOf(entry.name)
      if (read.read === null)
        return answer(
          visit,
          `<img src="${addressOf(visit.names.base, 'raw', commit, path)}" alt="">${note(`${escapeHtml(kind)} · ${size}`)}`
        )
      if (isBinary(read.read.bytes)) return answer(visit, note(`Binary · ${size}`))
      const lines = highlight(entry.name, read.read.bytes.toString('utf8'))
      // why: a read cut at its cap may have cut its last line in two, and half a line is not shown
      const whole = read.read.truncated ? lines.slice(0, -1) : lines
      const said = [
        kind,
        size,
        whole.length > PEEK_LINES || read.read.truncated ? `the first ${PEEK_LINES < whole.length ? PEEK_LINES : whole.length} lines` : '',
      ]
      return answer(
        visit,
        `<pre><code>${whole.slice(0, PEEK_LINES).join('\n')}</code></pre>${note(
          said
            .filter((part) => part !== '')
            .map((part) => escapeHtml(part))
            .join(' · ')
        )}`
      )
    },
  })
}
