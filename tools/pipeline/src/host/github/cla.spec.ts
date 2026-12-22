import type { ClaReads } from '../../release/cla'
import type { FetchLike } from './api'
import { from } from '@hyperfrontend/immutable-api-utils/built-in-copy/array'
import { stringify } from '@hyperfrontend/immutable-api-utils/built-in-copy/json'
import { describe, expect, it } from '@hyperfrontend/testing'
import {
  RECORDED_CHANGE,
  RECORDED_COMMENTS,
  RECORDED_COMPARE,
  RECORDED_HEAD,
  RECORDED_OPENER,
  RECORDED_OWNER,
  RECORDED_PULL,
} from './__test-utils__/recorded-cla'
import { CLA_MAX_PAGES, githubCla } from './cla'

const ENV = { GITHUB_TOKEN: 't0k', GITHUB_REPOSITORY: 'o/r' }

const API = 'https://api.github.com/repos/o/r'

/** The pull request of the cases that are not the recorded one, and its head commit. */
const CHANGE = '5'
const HEAD = 'def'

/** An account as the cases list it. */
interface CaseAccount {
  /** The account's name. */
  readonly login: string
  /** The account's number. */
  readonly id: number
  /** `User` or `Bot`. */
  readonly type: string
}

/** A commit as the cases list it: its id, the account of its author or null, and the author's name. */
type CaseCommit = readonly [sha: string, author: CaseAccount | null, name: string]

/**
 * The address of a pull request.
 *
 * @param change - The pull request
 * @returns The address the reader asks
 */
function pullUrl(change: string): string {
  return `${API}/pulls/${change}`
}

/**
 * The address of a page of the commits a head commit adds to a base branch.
 *
 * @param head - The head commit
 * @param page - Which page
 * @param base - The base branch, as the address writes it
 * @returns The address the reader asks
 */
function compareUrl(head: string, page = 1, base = 'main'): string {
  return `${API}/compare/${base}...${head}?per_page=100&page=${page}`
}

/**
 * The address of a page of the comments on a pull request.
 *
 * @param change - The pull request
 * @param page - Which page
 * @returns The address the reader asks
 */
function commentsUrl(change: string, page = 1): string {
  return `${API}/issues/${change}/comments?per_page=100&page=${page}`
}

/** What the host answered about the recorded pull request, by address. */
const RECORDED: Readonly<Record<string, unknown>> = {
  [pullUrl(RECORDED_CHANGE)]: RECORDED_PULL,
  [compareUrl(RECORDED_HEAD)]: RECORDED_COMPARE,
  [commentsUrl(RECORDED_CHANGE)]: RECORDED_COMMENTS,
}

/**
 * The answer about the pull request of the cases.
 *
 * @param base - The branch it is proposed to
 * @returns The pull request, opened by the recorded account in the recorded owner's repository
 */
function pullOf(base = 'main'): unknown {
  return { user: RECORDED_OPENER, head: { sha: HEAD }, base: { ref: base, repo: { owner: RECORDED_OWNER } } }
}

/**
 * A page of a comparison.
 *
 * @param total - How many commits the comparison counts
 * @param commits - What this page lists of them
 * @returns The page as the host serves it
 */
function comparePage(total: number, commits: readonly CaseCommit[]): unknown {
  return { total_commits: total, commits: commits.map(([sha, author, name]) => ({ sha, author, commit: { author: { name } } })) }
}

/**
 * Commits by the recorded account that opened the pull request.
 *
 * @param count - How many
 * @param first - The number the first is named by
 * @returns The commits, named `c<number>`
 */
function commitsOf(count: number, first = 0): CaseCommit[] {
  return from({ length: count }, (_value, index) => [`c${first + index}`, RECORDED_OPENER, 'kavi'] as const)
}

/**
 * Comments that sign nothing.
 *
 * @param count - How many
 * @returns The comments as the host lists them, each by the recorded owner
 */
function commentsOf(count: number): unknown[] {
  return from({ length: count }, (_value, index) => ({
    user: RECORDED_OWNER,
    body: `comment ${index}`,
    created_at: '2026-04-08T10:00:00Z',
    html_url: `https://github.com/o/r/pull/5#issuecomment-${index}`,
  }))
}

/**
 * A host that answers by address and remembers what it was asked.
 *
 * @param answers - The body of each address, or how any address at all is answered; an address with no answer is not found
 * @param failing - The status of each address that fails
 * @returns The request function, the addresses it was asked and the authorization of each request
 */
function hostOf(
  answers: Readonly<Record<string, unknown>> | ((url: string) => unknown),
  failing: Readonly<Record<string, number>> = {}
): { request: FetchLike; asked: string[]; authorized: string[] } {
  const asked: string[] = []
  const authorized: string[] = []
  const answerOf = typeof answers === 'function' ? answers : (url: string): unknown => answers[url]
  return {
    asked,
    authorized,
    request: async (url, init) => {
      asked.push(url)
      authorized.push(init.headers['authorization'] ?? '')
      const answer = answerOf(url)
      const status = failing[url] ?? (answer === undefined ? 404 : 200)
      return { ok: status < 300, status, text: async () => stringify(answer) }
    },
  }
}

/**
 * The reads of a host, which the cases expect to be there.
 *
 * @param request - The request function
 * @returns What reads a pull request through it
 */
function readsOf(request: FetchLike): ClaReads {
  const { value, reason } = githubCla(ENV, request)
  if (value === null) throw new Error(reason)
  return value
}

/**
 * What a read rejects with.
 *
 * @param read - A read that is expected to fail
 * @returns What it rejected with, or what it answered where it did not reject
 */
function rejectionOf(read: Promise<unknown>): Promise<unknown> {
  return read.catch((reason: unknown) => reason)
}

describe('githubCla', () => {
  it.each([
    ['token', { GITHUB_REPOSITORY: 'o/r' }],
    ['repository', { GITHUB_TOKEN: 't0k' }],
  ])('answers why there are no reads without the %s', (_missing, env) => {
    expect(githubCla(env, hostOf({}).request)).toEqual({ value: null, reason: 'no GitHub token or repository' })
  })

  it('sends the token with every request', async () => {
    const host = hostOf(RECORDED)
    const reads = readsOf(host.request)
    await reads.change(RECORDED_CHANGE)
    await reads.comments(RECORDED_CHANGE)
    expect(host.authorized).toEqual(['Bearer t0k', 'Bearer t0k', 'Bearer t0k'])
  })
})

describe('githubCla change', () => {
  it('reads the recorded pull request as who opened it, who owns the repository, its base branch and the commits it adds', async () => {
    const opener = { id: 194811758, name: 'kavitha-047', application: false }
    const owner = { id: 24832471, name: 'AndrewRedican', application: false }
    expect(await readsOf(hostOf(RECORDED).request).change(RECORDED_CHANGE)).toEqual({
      opener,
      owner,
      baseBranch: 'main',
      commits: [
        { id: '15a78f31294e500ee5df2ff7aee1fb04bd0b5e37', author: opener, authorName: 'kavi' },
        { id: '17326c49343b4b98c4749b9528f63555ae976057', author: owner, authorName: 'Andrew Redican' },
        { id: RECORDED_HEAD, author: owner, authorName: 'Andrew Redican' },
      ],
    })
  })

  it('asks for the pull request, then for what its head commit adds to its base branch', async () => {
    const host = hostOf(RECORDED)
    await readsOf(host.request).change(RECORDED_CHANGE)
    expect(host.asked).toEqual([pullUrl(RECORDED_CHANGE), compareUrl(RECORDED_HEAD)])
  })

  it('reads the account of an application as one', async () => {
    const updater = { login: 'updater[bot]', id: 49699333, type: 'Bot' }
    const host = hostOf({ [pullUrl(CHANGE)]: pullOf(), [compareUrl(HEAD)]: comparePage(1, [['c0', updater, 'updater[bot]']]) })
    expect((await readsOf(host.request).change(CHANGE)).commits[0]?.author).toEqual({
      id: 49699333,
      name: 'updater[bot]',
      application: true,
    })
  })

  it('reads a commit whose author is linked to no account with no account, and with the name the commit carries', async () => {
    const host = hostOf({ [pullUrl(CHANGE)]: pullOf(), [compareUrl(HEAD)]: comparePage(1, [['c0', null, 'Jane Doe']]) })
    expect((await readsOf(host.request).change(CHANGE)).commits).toEqual([{ id: 'c0', author: null, authorName: 'Jane Doe' }])
  })

  it('reads a pull request that adds no commit', async () => {
    const host = hostOf({ [pullUrl(CHANGE)]: pullOf(), [compareUrl(HEAD)]: comparePage(0, []) })
    expect((await readsOf(host.request).change(CHANGE)).commits).toEqual([])
  })

  it('writes a base branch into the address so that no character of its name is taken for a part of the address', async () => {
    const host = hostOf({ [pullUrl(CHANGE)]: pullOf('release/1.x'), [compareUrl(HEAD, 1, 'release%2F1.x')]: comparePage(0, []) })
    expect((await readsOf(host.request).change(CHANGE)).baseBranch).toBe('release/1.x')
  })

  it('reads the commits page by page until it holds as many as the host counts', async () => {
    const host = hostOf({
      [pullUrl(CHANGE)]: pullOf(),
      [compareUrl(HEAD, 1)]: comparePage(201, commitsOf(100)),
      [compareUrl(HEAD, 2)]: comparePage(201, commitsOf(100, 100)),
      [compareUrl(HEAD, 3)]: comparePage(201, commitsOf(1, 200)),
    })
    const { commits } = await readsOf(host.request).change(CHANGE)
    expect({ asked: host.asked.length, first: commits[0]?.id, last: commits[200]?.id, count: commits.length }).toEqual({
      asked: 4,
      first: 'c0',
      last: 'c200',
      count: 201,
    })
  })

  it('rejects where the host serves fewer commits than it counts, and asks no further than the page that held none', async () => {
    const host = hostOf({
      [pullUrl(CHANGE)]: pullOf(),
      [compareUrl(HEAD, 1)]: comparePage(150, commitsOf(100)),
      [compareUrl(HEAD, 2)]: comparePage(150, []),
    })
    const error = await rejectionOf(readsOf(host.request).change(CHANGE))
    expect({ error, asked: host.asked.length }).toEqual({
      error: expect.objectContaining({
        message: `GET ${API}/compare/main...def listed 100 of the 150 commits it counts, and its end was not read`,
        kind: 'unavailable',
      }),
      asked: 3,
    })
  })

  it('stops at its bound where the host keeps serving full pages short of what it counts', async () => {
    const page = comparePage(1_000_000, commitsOf(100))
    const host = hostOf((url) => (url === pullUrl(CHANGE) ? pullOf() : page))
    const error = await rejectionOf(readsOf(host.request).change(CHANGE))
    expect({ error, asked: host.asked.length }).toEqual({
      error: expect.objectContaining({
        message: `GET ${API}/compare/main...def listed ${CLA_MAX_PAGES * 100} of the 1000000 commits it counts, and its end was not read`,
      }),
      asked: 1 + CLA_MAX_PAGES,
    })
  })

  it('rejects with what the host answered a request that failed, and asks nothing more', async () => {
    const host = hostOf(RECORDED, { [pullUrl(RECORDED_CHANGE)]: 403 })
    const error = await rejectionOf(readsOf(host.request).change(RECORDED_CHANGE))
    expect({ error, asked: host.asked }).toEqual({
      error: expect.objectContaining({ message: `GET ${pullUrl(RECORDED_CHANGE)} answered 403`, kind: 'refused' }),
      asked: [pullUrl(RECORDED_CHANGE)],
    })
  })
})

describe('githubCla comments', () => {
  it('reads the recorded comments, the oldest first, each with its account, its text, its time and its page', async () => {
    expect(await readsOf(hostOf(RECORDED).request).comments(RECORDED_CHANGE)).toEqual([
      {
        author: 35613825,
        body: '@kavitha-047 is attempting to deploy a commit to the **hyperfrontend** Team on [Vercel](https://vercel.com).',
        at: '2026-04-08T10:40:22Z',
        url: 'https://github.com/o/r/pull/116#issuecomment-4205647427',
      },
      {
        author: 194811758,
        body: 'I have read the CLA Document and I hereby sign the CLA',
        at: '2026-04-08T10:54:15Z',
        url: 'https://github.com/o/r/pull/116#issuecomment-4205723908',
      },
      {
        author: 194811758,
        body: 'Hi @AndrewRedican, thanks for the clarification!',
        at: '2026-04-22T15:32:59Z',
        url: 'https://github.com/o/r/pull/116#issuecomment-4297596111',
      },
    ])
  })

  it('asks for one page where it holds fewer comments than a page takes', async () => {
    const host = hostOf(RECORDED)
    await readsOf(host.request).comments(RECORDED_CHANGE)
    expect(host.asked).toEqual([commentsUrl(RECORDED_CHANGE)])
  })

  it('reads the comments page by page until a page is not full', async () => {
    const host = hostOf({
      [commentsUrl(CHANGE, 1)]: commentsOf(100),
      [commentsUrl(CHANGE, 2)]: commentsOf(100),
      [commentsUrl(CHANGE, 3)]: [],
    })
    const comments = await readsOf(host.request).comments(CHANGE)
    expect({ asked: host.asked, count: comments.length }).toEqual({
      asked: [commentsUrl(CHANGE, 1), commentsUrl(CHANGE, 2), commentsUrl(CHANGE, 3)],
      count: 200,
    })
  })

  it('leaves out a comment the host names no account for, which signs for nobody', async () => {
    const [kept] = commentsOf(1)
    const host = hostOf({ [commentsUrl(CHANGE)]: [{ ...(kept as object), user: null }, kept] })
    expect((await readsOf(host.request).comments(CHANGE)).map((comment) => comment.author)).toEqual([RECORDED_OWNER.id])
  })

  it('stops at its bound where the host keeps serving full pages', async () => {
    const page = commentsOf(100)
    const host = hostOf(() => page)
    const error = await rejectionOf(readsOf(host.request).comments(CHANGE))
    expect({ error, asked: host.asked.length }).toEqual({
      error: expect.objectContaining({
        message: `GET ${API}/issues/5/comments listed ${CLA_MAX_PAGES} full pages, and its end was not read`,
        kind: 'unavailable',
      }),
      asked: CLA_MAX_PAGES,
    })
  })

  it('rejects with what the host answered a request that failed', async () => {
    const host = hostOf(RECORDED, { [commentsUrl(RECORDED_CHANGE)]: 502 })
    expect(await rejectionOf(readsOf(host.request).comments(RECORDED_CHANGE))).toEqual(
      expect.objectContaining({ message: `GET ${commentsUrl(RECORDED_CHANGE)} answered 502`, kind: 'unavailable' })
    )
  })
})
