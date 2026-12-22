/**
 * What the Contributor License Agreement check reads of a pull request on GitHub, with the token of
 * a job that may only read: who opened it, who owns the repository, its base branch, every commit
 * it adds with the account GitHub links its author to, and its comments. The commits come from the
 * comparison of the base branch with the head commit, which lists them all when read page by page
 * and reaches a head commit that lives in a fork; the pull request's own list of commits stops at 250.
 *
 * @module host/github/cla
 */

import type { Capability } from '@hyperfrontend/forge'
import type { ClaAccount, ClaChange, ClaComment, ClaReads } from '../../release/cla'
import type { FetchLike, GitHubEnvironment } from './api'
import { absent, forgeError, present } from '@hyperfrontend/forge'
import { parse } from '@hyperfrontend/immutable-api-utils/built-in-copy/json'
import { answeredError, apiUrlOf, githubHeaders } from './api'

/** How many entries one page of a list holds. */
const PAGE_SIZE = 100

/** The most pages of one list that are read: past them the list's end is not known, which is said and never guessed. */
export const CLA_MAX_PAGES = 100

/** The type of an account that is an application's. */
const APPLICATION = 'Bot'

/** An account, as far as it is read. */
interface ListedAccount {
  /** The account's number. */
  readonly id: number
  /** The account's name. */
  readonly login: string
  /** `User`, `Organization` or `Bot`. */
  readonly type: string
}

/** The repository a pull request is proposed to, as far as it is read. */
interface ListedRepository {
  /** The account that owns it. */
  readonly owner: ListedAccount
}

/** The base of a pull request, as far as it is read. */
interface ListedBase {
  /** The short name of the branch the pull request is proposed to. */
  readonly ref: string
  /** The repository that branch is in. */
  readonly repo: ListedRepository
}

/** The head of a pull request, as far as it is read. */
interface ListedHead {
  /** The head commit, which may live in a fork. */
  readonly sha: string
}

/** A pull request, as far as it is read. */
interface ListedPull {
  /** The account that opened it. */
  readonly user: ListedAccount
  /** What it is proposed to. */
  readonly base: ListedBase
  /** What it proposes. */
  readonly head: ListedHead
}

/** Who wrote a commit, as the commit itself says. */
interface GitAuthor {
  /** The author's name. */
  readonly name: string
}

/** A commit as Git holds it, as far as it is read. */
interface GitCommit {
  /** Who wrote it. */
  readonly author: GitAuthor
}

/** One commit of a comparison, as far as it is read. */
interface ListedCommit {
  /** The commit's id. */
  readonly sha: string
  /** The account the author's email address is linked to, or null where it is linked to none. */
  readonly author: ListedAccount | null
  /** The commit itself. */
  readonly commit: GitCommit
}

/** One page of a comparison, as far as it is read. */
interface ComparePage {
  /** How many commits the comparison holds, on every page of it. */
  readonly total_commits: number
  /** The commits of the page, the oldest first. */
  readonly commits: readonly ListedCommit[]
}

/** One comment, as far as it is read. */
interface ListedComment {
  /** The account that wrote it, or null where the host names none. */
  readonly user: ListedAccount | null
  /** What it says. */
  readonly body: string
  /** When it was written. */
  readonly created_at: string
  /** Its page. */
  readonly html_url: string
}

/**
 * An account as the check reads it.
 *
 * @param listed - The account as the host lists it
 * @returns Its number, its name and whether it is an application's
 */
function accountOf(listed: ListedAccount): ClaAccount {
  return { id: listed.id, name: listed.login, application: listed.type === APPLICATION }
}

/**
 * A comment as the check reads it.
 *
 * @param listed - The comment as the host lists it
 * @returns The comment, or none for one the host names no account for, which signs for nobody
 */
function commentOf(listed: ListedComment): ClaComment[] {
  if (listed.user === null) return []
  return [{ author: listed.user.id, body: listed.body, at: listed.created_at, url: listed.html_url }]
}

/**
 * A pull request as the check reads it.
 *
 * @param pull - The pull request as the host lists it
 * @param commits - Every commit it adds to its base branch, as the comparison lists them
 * @returns Who opened it, who owns the repository, its base branch and the commits, each with the account of its author
 */
function changeOf(pull: ListedPull, commits: readonly ListedCommit[]): ClaChange {
  return {
    opener: accountOf(pull.user),
    owner: accountOf(pull.base.repo.owner),
    baseBranch: pull.base.ref,
    commits: commits.map((commit) => ({
      id: commit.sha,
      author: commit.author === null ? null : accountOf(commit.author),
      authorName: commit.commit.author.name,
    })),
  }
}

/**
 * What the Contributor License Agreement check reads of the pull requests of the repository a workflow job runs for.
 *
 * @param env - The workflow environment
 * @param request - The request function
 * @returns The reads, each rejecting with what the host answered or with a list whose end was not read, or the reason there are none when the environment lacks the token or the repository
 *
 * @example Who is asked to sign for a pull request
 * ```typescript
 * const { value: reads } = githubCla(process.env, fetch)
 * const change = await reads?.change('116')
 * change?.commits.map((commit) => commit.author?.name ?? commit.authorName)
 * ```
 */
export function githubCla(env: GitHubEnvironment, request: FetchLike): Capability<ClaReads> {
  const { GITHUB_TOKEN: token, GITHUB_REPOSITORY: repository } = env
  if (token === undefined || repository === undefined) return absent('no GitHub token or repository')
  const base = `${apiUrlOf(env)}/repos/${repository}`
  const read = async <Body>(path: string): Promise<Body> => {
    const url = `${base}${path}`
    const response = await request(url, { headers: githubHeaders(token) })
    if (!response.ok) throw answeredError('GET', url, response.status)
    return parse(await response.text()) as Body
  }
  return present({
    change: async (id): Promise<ClaChange> => {
      const pull = await read<ListedPull>(`/pulls/${id}`)
      const comparison = `/compare/${encodeURIComponent(pull.base.ref)}...${pull.head.sha}`
      const commits: ListedCommit[] = []
      let total = 0
      for (let page = 1, more = true; more && page <= CLA_MAX_PAGES; page += 1) {
        const listed = await read<ComparePage>(`${comparison}?per_page=${PAGE_SIZE}&page=${page}`)
        commits.push(...listed.commits)
        total = listed.total_commits
        if (commits.length >= total) return changeOf(pull, commits)
        // why: a page that holds nothing while commits are missing is the list's end as the host serves it, and asking on would only repeat it
        more = listed.commits.length > 0
      }
      throw forgeError(
        'unavailable',
        `GET ${base}${comparison} listed ${commits.length} of the ${total} commits it counts, and its end was not read`
      )
    },
    comments: async (id): Promise<readonly ClaComment[]> => {
      const comments: ClaComment[] = []
      for (let page = 1; page <= CLA_MAX_PAGES; page += 1) {
        const listed = await read<readonly ListedComment[]>(`/issues/${id}/comments?per_page=${PAGE_SIZE}&page=${page}`)
        comments.push(...listed.flatMap(commentOf))
        if (listed.length < PAGE_SIZE) return comments
      }
      throw forgeError('unavailable', `GET ${base}/issues/${id}/comments listed ${CLA_MAX_PAGES} full pages, and its end was not read`)
    },
  })
}
