/**
 * The labels a pull request carries now, read through the REST interface: a label put on after
 * the run started is seen by a job run again.
 *
 * @module host/github/labels
 */

import type { FetchLike, GitHubEnvironment } from './api'
import { parse } from '@hyperfrontend/immutable-api-utils/built-in-copy/json'
import { answeredError, apiUrlOf, githubHeaders } from './api'

/** A label of the labels endpoint, as far as it is read. */
interface ListedLabel {
  /** What the label is called. */
  readonly name?: unknown
}

/** A pull request of the pulls endpoint, as far as it is read. */
interface PullRequest {
  /** Its labels. */
  readonly labels?: readonly ListedLabel[]
}

/**
 * The lookup of a pull request's labels.
 *
 * @param env - The workflow environment
 * @param request - The request function
 * @returns The lookup, rejecting when the host answers anything but the labels; null without the token or repository
 */
export function githubLabels(env: GitHubEnvironment, request: FetchLike): ((id: string) => Promise<readonly string[]>) | null {
  const { GITHUB_TOKEN: token, GITHUB_REPOSITORY: repository } = env
  if (token === undefined || repository === undefined) return null
  return async (id) => {
    const url = `${apiUrlOf(env)}/repos/${repository}/pulls/${encodeURIComponent(id)}`
    const response = await request(url, { headers: githubHeaders(token) })
    if (!response.ok) throw answeredError('GET', url, response.status)
    const { labels = [] } = parse(await response.text()) as PullRequest
    return labels.flatMap((label) => (typeof label.name === 'string' ? [label.name] : []))
  }
}
