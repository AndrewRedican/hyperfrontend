import type { TransportInit } from '../statistics'
import { stringify } from '@hyperfrontend/immutable-api-utils/built-in-copy/json'
import { createPromise } from '@hyperfrontend/immutable-api-utils/built-in-copy/promise'

/** Where the fake GitHub answers, as the specs' settings name it. */
export const GITHUB_API = 'https://github.test'

/** One contributor of the contributors file. */
interface Contributor {
  /** The contributor's account. */
  readonly login: string
}

/** How the fake GitHub answers: as GitHub does, refusing every request for its rate, or not at all until the request is aborted. */
export type FakeGithubMode = 'answering' | 'rate-limited' | 'silent'

/** One request the fake GitHub was sent. */
export interface GithubRequest {
  /** The address. */
  readonly url: string
  /** The headers. */
  readonly headers: Readonly<Record<string, string>>
}

/** A GitHub that answers the repository and its contributors file from values a spec can change. */
export interface FakeGithub {
  /** Answers one request. */
  readonly fetch: (url: string, init: TransportInit) => Promise<Response>
  /** See {@link FakeGithubMode}. */
  mode: FakeGithubMode
  /** The repository's stars. */
  stars: number
  /** How many contributors its file lists. */
  contributors: number
  /** Every request, in order. */
  readonly requests: GithubRequest[]
}

/**
 * Builds a fake GitHub: the repository has stars and an MIT licence, and its contributors file lists contributors. Each answer carries an
 * entity tag made of its values, and a request that sends that tag back is answered 304.
 *
 * @returns A GitHub of twelve stars and four contributors, answering.
 *
 * @example
 * ```typescript
 * const github = createFakeGithub()
 * github.stars = 13
 * ```
 */
export function createFakeGithub(): FakeGithub {
  const github: FakeGithub = {
    mode: 'answering',
    stars: 12,
    contributors: 4,
    requests: [],
    fetch: async (url, init) => {
      github.requests.push({ url, headers: init.headers })
      if (github.mode === 'silent') {
        return createPromise<Response>((_resolve, reject) => {
          // why: a signal that has already aborted fires no event, and the real transport refuses such a request at once
          if (init.signal.aborted) reject(init.signal.reason)
          init.signal.addEventListener('abort', () => reject(init.signal.reason))
        })
      }
      if (github.mode === 'rate-limited') return new Response('{}', { status: 403, headers: { 'x-ratelimit-remaining': '0' } })
      const contents = url.endsWith('/.all-contributorsrc')
      const tag = contents ? `"c${github.contributors}"` : `"r${github.stars}"`
      if (init.headers['If-None-Match'] === tag) return new Response(null, { status: 304 })
      const listed: Contributor[] = []
      for (let index = 0; index < github.contributors; index += 1) listed.push({ login: `c${index}` })
      const body = contents ? { contributors: listed } : { stargazers_count: github.stars, license: { spdx_id: 'MIT' } }
      return new Response(stringify(body), { status: 200, headers: { 'content-type': 'application/json', etag: tag } })
    },
  }
  return github
}
