/* lint-disable workspace/lib-require-jsdoc-example */
import type { QueryPair } from '../address/parts'
import type { ChangeRequest, ChangeRequests, NewChangeRequest } from '../change-requests'
import type { RestAnswer } from './answer'
import type { PageSize, RestList } from './pages'
import type { HostRecord } from './record'
import type { HostRest } from './transport'
import { freeze } from '@hyperfrontend/immutable-api-utils/built-in-copy/object'
import { forgeError } from '../error'
import { jsonOf } from './answer'
import { keptOnceKnown } from './memo'
import { keepNote } from './notes'
import { everyRecord, firstRecord } from './pages'
import { idAt, valueAt } from './record'

/** Where a host keeps the notes of one change request. */
export interface NoteDialect {
  /** The route that lists them, the oldest first. */
  readonly list: RestList
  /** The path one is posted to. */
  readonly path: string
  /** The path that holds one by its id. */
  readonly one: string
  /** The method that replaces the text of one. */
  readonly edit: 'PATCH' | 'PUT'
}

/** Answers the repository the calls are for, as the host holds it now: under its present name, whatever the remote still says. */
export type OwnRepository = () => Promise<HostRecord>

/** How one host names and answers what a contract asks of a change request. */
export interface HostDialect {
  /** The path of the change requests. */
  readonly requests: string
  /** How a page of them is asked for. */
  readonly size: PageSize
  /** What a new one is opened with, under the host's names. */
  opening(request: NewChangeRequest): Readonly<Record<string, string>>
  /** The query that asks for the open ones of a branch, the newest first, and for those to one base where it is given. */
  search(branch: string, base: string | undefined, own: OwnRepository): Promise<readonly QueryPair[]>
  /** Whether a record's head is the branch of that name in this repository. */
  isHeadOf(row: HostRecord, branch: string): boolean
  /** A record as the contract holds it. */
  read(row: HostRecord): ChangeRequest
  /** The record of the change request to this repository whose merge made a commit. */
  merging(rest: HostRest, commit: string, ownId: string): Promise<HostRecord | null>
  /** Asks the host what it takes to tell the notes the token may keep from a stranger's, and answers the test. */
  authorship(rest: HostRest): Promise<(row: HostRecord) => boolean>
  /** The notes of one change request. */
  notes(id: string): NoteDialect
}

// note: An id of any of the hosts: a whole number, counted from 1.
const ID = /^[1-9][0-9]{0,18}$/

// note: A whole commit id, of either hash.
const COMMIT = /^(?:[0-9a-f]{40}|[0-9a-f]{64})$/

/**
 * Refuses a branch name that would name another repository's branch: two hosts read `owner:branch` so, and Git allows no colon in a name.
 *
 * @param branch - The short name of a branch.
 */
function checkBranch(branch: string): void {
  if (branch.includes(':')) {
    throw forgeError('refused', 'A branch is named by its short name, which holds no colon.', { detail: 'branch-name' })
  }
}

/**
 * Reads the Markdown of a note. One without any is nobody's marked note, and no reason to fail.
 *
 * @param row - A note, as the host lists it.
 * @returns The text, empty where the host gives none.
 */
function bodyOf(row: HostRecord): string {
  const body = valueAt(row, 'body')
  return typeof body === 'string' ? body : ''
}

/**
 * Builds the change requests of one repository from how its host names and answers them.
 *
 * @param rest - The calls of the repository's API.
 * @param dialect - What the host does its own way.
 * @param notePrefix - What the marker of every note starts with.
 * @returns The contract, over the host's API.
 */
export function changeRequestsOver(rest: HostRest, dialect: HostDialect, notePrefix: string): ChangeRequests {
  const { requests } = dialect
  // why: a call that names no status as nothing there never resolves null, here and below
  const own: OwnRepository = keptOnceKnown(async () => jsonOf((await rest({ method: 'GET', path: '' })) as RestAnswer) as HostRecord)
  const authorship = keptOnceKnown(() => dialect.authorship(rest))
  return freeze({
    async open(request: NewChangeRequest) {
      checkBranch(request.headBranch)
      checkBranch(request.baseBranch)
      const answer = await rest({ method: 'POST', path: requests, body: dialect.opening(request) })
      return dialect.read(jsonOf(answer as RestAnswer) as HostRecord)
    },
    async find(headBranch: string, baseBranch?: string) {
      const query = await dialect.search(headBranch, baseBranch, own)
      const row = await firstRecord(
        rest,
        { path: requests, query, size: dialect.size, absent: [] },
        (listed) => dialect.isHeadOf(listed, headBranch) && (baseBranch === undefined || dialect.read(listed).base.branch === baseBranch)
      )
      return row === null ? null : dialect.read(row)
    },
    async get(id: string) {
      if (!ID.test(id)) {
        return null
      }
      const answer = await rest({ method: 'GET', path: `${requests}/${id}`, absent: [404] })
      if (answer === null) {
        // why: a host answers the same for a repository that is not there, which is a failure and no answer
        await own()
        return null
      }
      return dialect.read(jsonOf(answer) as HostRecord)
    },
    async forCommit(commit: string) {
      const wanted = commit.toLowerCase()
      if (!COMMIT.test(wanted)) {
        throw forgeError('refused', 'A commit is named by its whole id, 40 or 64 hexadecimal digits.', { detail: 'commit-id' })
      }
      const row = await dialect.merging(rest, wanted, idAt(await own(), 'id'))
      return row === null ? null : dialect.read(row)
    },
    async setNote(id: string, key: string, body: string | null) {
      if (!ID.test(id)) {
        throw forgeError('refused', 'A change request is named by its number.', { detail: 'change-request-id' })
      }
      const { list, path, one, edit } = dialect.notes(id)
      await keepNote(
        {
          list: async () =>
            (await everyRecord(rest, list)).filter(await authorship()).map((row) => ({ id: idAt(row, 'id'), body: bodyOf(row) })),
          post: (text) => rest({ method: 'POST', path, body: { body: text } }),
          edit: (note, text) => rest({ method: edit, path: `${one}/${note}`, body: { body: text } }),
          remove: (note) => rest({ method: 'DELETE', path: `${one}/${note}`, absent: [404] }),
        },
        key,
        body,
        notePrefix
      )
    },
  })
}
