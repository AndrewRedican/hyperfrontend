/**
 * Releases on GitHub: a release page found by its tag, and one created with its notes. Assets
 * are not attached here.
 *
 * @module host/github/releases
 */

import type { Capability, NewRelease, Release, Releases } from '@hyperfrontend/forge'
import type { FetchLike, GitHubEnvironment } from './api'
import { absent, present } from '@hyperfrontend/forge'
import { parse, stringify } from '@hyperfrontend/immutable-api-utils/built-in-copy/json'
import { answeredError, apiUrlOf, githubHeaders } from './api'

/** What the release endpoints answer, as far as it is read. */
interface ReleaseAnswer {
  /** The release's page. */
  readonly html_url?: unknown
}

/** The status GitHub answers for a tag without a release. */
const NOT_FOUND = 404

/**
 * A release as the contract reads it.
 *
 * @param tag - The tag it is of
 * @param text - What GitHub answered
 * @returns The release, its page empty where the answer names none
 */
function releaseOf(tag: string, text: string): Release {
  const { html_url: url } = parse(text) as ReleaseAnswer
  return { tag, url: typeof url === 'string' ? url : '' }
}

/**
 * The releases of the repository a job runs for.
 *
 * @param env - The workflow environment
 * @param request - The request function
 * @returns The releases, or the reason there are none when the environment lacks the token or repository
 */
export function githubReleases(env: GitHubEnvironment, request: FetchLike): Capability<Releases> {
  const { GITHUB_TOKEN: token, GITHUB_REPOSITORY: repository } = env
  if (token === undefined || repository === undefined) return absent('no GitHub token or repository')
  const base = `${apiUrlOf(env)}/repos/${repository}/releases`
  return present({
    find: async (tag: string) => {
      const url = `${base}/tags/${encodeURIComponent(tag)}`
      const response = await request(url, { headers: githubHeaders(token) })
      if (response.status === NOT_FOUND) return null
      if (!response.ok) throw answeredError('GET', url, response.status)
      return releaseOf(tag, await response.text())
    },
    create: async (release: NewRelease) => {
      const body = { tag_name: release.tag, name: release.title, body: release.notes, draft: false, prerelease: release.prerelease }
      const response = await request(base, { method: 'POST', headers: githubHeaders(token), body: stringify(body) })
      if (!response.ok) throw answeredError('POST', base, response.status)
      return releaseOf(release.tag, await response.text())
    },
    attach: null,
  })
}
