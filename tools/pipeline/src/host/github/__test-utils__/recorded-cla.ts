/**
 * What the host answered on 2026-12-22 about pull request 116, opened from a fork by an account that signed the Contributor
 * License Agreement with a comment, and holding two merges of the base branch made by the repository's owner: the pull request,
 * the commits it adds to its base branch, and its comments. Each answer is as the host served it but for the members nothing
 * reads, and for the repository, written `o/r`. Of the six comments three are kept, the one before the signature, the signature
 * and a later one by the same account, and the two that do not sign are cut to their first sentence.
 *
 * @module host/github/__test-utils__/recorded-cla
 */

/** The pull request, as the host names it. */
export const RECORDED_CHANGE = '116'

/** The head commit of the pull request. */
export const RECORDED_HEAD = 'f39bbea5246c98b5c9ae4ef9af4a66cea53c94db'

/** The account that opened the pull request. */
export const RECORDED_OPENER = { login: 'kavitha-047', id: 194811758, type: 'User' } as const

/** The account that owns the repository. */
export const RECORDED_OWNER = { login: 'AndrewRedican', id: 24832471, type: 'User' } as const

/** The answer of `GET /repos/{repository}/pulls/{number}`. */
export const RECORDED_PULL = {
  number: 116,
  state: 'closed',
  user: RECORDED_OPENER,
  created_at: '2026-04-08T10:40:17Z',
  head: { ref: 'patch-2', sha: RECORDED_HEAD },
  base: {
    ref: 'main',
    sha: 'cc38cf164a4e370ebda6614e6b6f5fee06cba323',
    repo: { id: 1137650466, name: 'r', owner: RECORDED_OWNER },
  },
  commits: 3,
} as const

/** The answer of `GET /repos/{repository}/compare/{base}...{head}?per_page=100&page=1`. */
export const RECORDED_COMPARE = {
  status: 'diverged',
  ahead_by: 3,
  total_commits: 3,
  commits: [
    {
      sha: '15a78f31294e500ee5df2ff7aee1fb04bd0b5e37',
      commit: {
        author: { name: 'kavi', date: '2026-04-08T10:38:24Z' },
        message: 'docs: improve architecture page fallback navigation',
      },
      author: RECORDED_OPENER,
    },
    {
      sha: '17326c49343b4b98c4749b9528f63555ae976057',
      commit: { author: { name: 'Andrew Redican', date: '2026-04-09T20:23:38Z' }, message: "Merge branch 'main' into patch-2" },
      author: RECORDED_OWNER,
    },
    {
      sha: RECORDED_HEAD,
      commit: { author: { name: 'Andrew Redican', date: '2026-04-10T04:20:19Z' }, message: "Merge branch 'main' into patch-2" },
      author: RECORDED_OWNER,
    },
  ],
} as const

/** The answer of `GET /repos/{repository}/issues/{number}/comments?per_page=100&page=1`. */
export const RECORDED_COMMENTS = [
  {
    id: 4205647427,
    html_url: 'https://github.com/o/r/pull/116#issuecomment-4205647427',
    user: { login: 'vercel[bot]', id: 35613825, type: 'Bot' },
    created_at: '2026-04-08T10:40:22Z',
    updated_at: '2026-04-08T10:40:22Z',
    body: '@kavitha-047 is attempting to deploy a commit to the **hyperfrontend** Team on [Vercel](https://vercel.com).',
  },
  {
    id: 4205723908,
    html_url: 'https://github.com/o/r/pull/116#issuecomment-4205723908',
    user: RECORDED_OPENER,
    created_at: '2026-04-08T10:54:15Z',
    updated_at: '2026-04-08T10:54:15Z',
    body: 'I have read the CLA Document and I hereby sign the CLA',
  },
  {
    id: 4297596111,
    html_url: 'https://github.com/o/r/pull/116#issuecomment-4297596111',
    user: RECORDED_OPENER,
    created_at: '2026-04-22T15:32:59Z',
    updated_at: '2026-04-22T15:32:59Z',
    body: 'Hi @AndrewRedican, thanks for the clarification!',
  },
] as const
