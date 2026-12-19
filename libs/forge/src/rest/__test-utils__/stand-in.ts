/* lint-disable workspace/lib-require-jsdoc-example */
import type { ChangeRequestOptions, ChangeRequests } from '../../change-requests'
import type { HostEnvironment } from '../../host-environment'
import type { HostRecord } from '../record'
import type { HostCase } from './hosts'
import type { Loopback, ReceivedRequest, SentAnswer } from './server'
import { createError } from '@hyperfrontend/immutable-api-utils/built-in-copy/error'
import { createURLSearchParams } from '@hyperfrontend/immutable-api-utils/built-in-copy/url'
import { serveLoopback } from './server'

/** The token every case is called with. */
export const TOKEN = 'a-token-of-nobody'

/** What a stand-in starts with, and where it departs from what the host does. */
export interface StandInOptions {
  /** The change requests it holds, the newest first; one of each state when left out. */
  readonly records?: readonly HostRecord[]
  /** The Markdown of the notes on the open one, the oldest first. */
  readonly notes?: readonly string[]
  /** The Markdown of notes of somebody who can only comment, which come before the others. */
  readonly strangersNotes?: readonly string[]
  /** Whether the adapter is handed the path the repository had before it was renamed, which the host answers with a redirect. */
  readonly isRenamed?: boolean
  /** The most records it puts on a page, whatever it is asked for. */
  readonly pageLength?: number
  /** Whether it passes over the filter by branch, as a server that does not know it. */
  readonly ignoresBranch?: boolean
  /** Answers a request in place of the host; undefined leaves it to the host. */
  readonly instead?: (request: ReceivedRequest) => SentAnswer | undefined
  /** The options the adapter is opened with. */
  readonly adapter?: ChangeRequestOptions
}

/** A host on loopback that serves recorded records, and the adapter that speaks to it. */
export interface StandIn extends Loopback {
  /** The adapter. */
  readonly changes: ChangeRequests
  /** The Markdown of the notes it holds now, the oldest first. */
  readonly noted: () => readonly string[]
}

/**
 * Describes the repository of a case at an origin.
 *
 * @param host - The case.
 * @param origin - Where its server is.
 * @returns An environment that reaches it.
 */
export function environmentAt(host: HostCase, origin: string): HostEnvironment {
  const { kind, path } = host
  return { repository: { host: { kind, origin, numbering: 'shared' }, path, base: `${origin}/${path}` }, token: TOKEN }
}

/**
 * Starts a host that serves its recorded records, with the routes and the statuses the host's documentation gives it.
 *
 * @param host - Which host.
 * @param options - What it holds, and where it departs from the host.
 * @returns The server and the adapter that speaks to it.
 */
export async function standInFor(host: HostCase, options: StandInOptions = {}): Promise<StandIn> {
  const { records = [host.records.fork, host.records.closed, host.records.merged, host.records.open], pageLength = 100 } = options
  const rows = [...records]
  const openId = `${host.records.open[host.numberKey] as number}`
  const notes = [
    ...(options.strangersNotes ?? []).map((body) => ({ ...host.strangersNote, body })),
    ...(options.notes ?? []).map((body) => ({ ...host.note, body })),
  ].map((note, index) => ({ ...note, id: index + 1 }))

  const page = (listed: readonly HostRecord[], request: ReceivedRequest, origin: string): SentAnswer => {
    const number = Number(request.query['page'] ?? '1')
    const more = listed.length > number * pageLength
    const next = `<${origin}${request.urlPath}?page=${number + 1}>; rel="next", <${origin}${request.urlPath}?page=9>; rel="last"`
    return {
      status: 200,
      headers: { link: more ? next : `<${origin}${request.urlPath}?page=1>; rel="first"` },
      body: listed.slice((number - 1) * pageLength, number * pageLength),
    }
  }

  const [beforeCommit, afterCommit] = host.commitRoute.split('<commit>') as [string, string]

  const answerNotes = (request: ReceivedRequest, route: string, origin: string): SentAnswer | undefined => {
    if (route === host.notesOf(openId)) {
      if (request.method === 'GET') return page(notes, request, origin)
      const posted = { ...host.note, id: notes.length + 1, body: request.body?.['body'] ?? '' }
      notes.push(posted)
      return { status: 201, body: posted }
    }
    const index = notes.findIndex((note) => route === host.noteRoute(openId, `${note.id}`))
    const held = notes[index]
    if (held === undefined) return undefined
    if (request.method === 'DELETE') {
      notes.splice(index, 1)
      return { status: 204 }
    }
    if (request.method !== host.edit) return undefined
    notes[index] = { ...held, body: request.body?.['body'] ?? '' }
    return { status: 200, body: notes[index] }
  }

  const answerRequests = (request: ReceivedRequest, route: string, origin: string): SentAnswer | undefined => {
    if (route === host.requests && request.method === 'GET') {
      const branch = options.ignoresBranch ? undefined : host.wantedBranch(request.query)
      const onto = options.ignoresBranch ? undefined : request.query[host.baseQuery]
      const open = rows.filter((row) => row['state'] === request.query['state'] && (onto === undefined || host.baseBranchOf(row) === onto))
      return page(branch === undefined ? open : open.filter((row) => host.branchOf(row) === branch), request, origin)
    }
    if (route === host.requests) {
      const sent = request.body as Readonly<Record<string, string>>
      const branch = sent[host.opening.headBranch] as string
      const onto = sent[host.opening.baseBranch] as string
      const { open } = host.records
      if (rows.some((row) => row['state'] === open['state'] && host.branchOf(row) === branch && host.baseBranchOf(row) === onto)) {
        return { status: host.duplicate.status, body: host.duplicate.body }
      }
      const opened = { ...host.ontoBase(host.onBranch(open, branch), onto), title: sent['title'] }
      rows.unshift(opened)
      return { status: 201, body: opened }
    }
    if (route.startsWith(beforeCommit) && route.endsWith(afterCommit)) {
      const commit = route.slice(beforeCommit.length, -afterCommit.length)
      return host.commitAnswer(rows.filter((row) => row['merge_commit_sha'] === commit))
    }
    const named = rows.find((row) => route === `${host.requests}/${row[host.numberKey] as number}`)
    return named === undefined ? undefined : { status: 200, body: named }
  }

  const loopback = await serveLoopback((request, origin) => {
    const instead = options.instead?.(request)
    if (instead !== undefined) return instead
    if (request.authorization !== host.authorization(TOKEN)) return { status: 401, body: { message: 'Bad credentials' } }
    if (request.urlPath.startsWith(host.formerBase)) {
      const search = `${createURLSearchParams(request.query)}`
      const location = `${host.base}${request.urlPath.slice(host.formerBase.length)}${search === '' ? '' : `?${search}`}`
      return { status: request.method === 'GET' ? 301 : 307, headers: { location } }
    }
    if (request.urlPath === host.userRoute) return { status: 200, body: { id: 7 } }
    if (request.urlPath === host.base) return { status: 200, body: host.repository }
    const route = request.urlPath.startsWith(host.base) ? request.urlPath.slice(host.base.length) : ''
    return answerNotes(request, route, origin) ?? answerRequests(request, route, origin) ?? { status: 404, body: { message: 'Not Found' } }
  })
  const { value, reason } = host.factory(
    environmentAt(options.isRenamed ? { ...host, path: host.formerPath } : host, loopback.origin),
    options.adapter
  )
  if (value === null) throw createError(reason)
  return { ...loopback, changes: value, noted: () => notes.map((note) => note.body) }
}
