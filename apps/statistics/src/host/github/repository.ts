import type { RepositoryFacts, RepositoryReading } from '../../repository/facts'
import type { Paced } from '../../upstream/paced'
import { isArray } from '@hyperfrontend/immutable-api-utils/built-in-copy/array'
import { isSafeInteger } from '@hyperfrontend/immutable-api-utils/built-in-copy/number'
import { NOTHING_READ } from '../../repository/facts'
import { jsonOf, UpstreamError } from '../../upstream/paced'

/** What the GitHub adapter reads with. */
export interface GithubRepositoryOptions {
  /** Where GitHub's REST API answers. */
  readonly api: string
  /** The repository's path on GitHub: its owner and its name. */
  readonly path: string
  /** Sends the turn's requests, one at a time. */
  readonly paced: Paced
  /** A token that reads public repositories, or null to ask on the shared allowance of the service's address. */
  readonly token: string | null
}

// note: a count GitHub wrote in another shape, kept as a value every count badge draws as invalid, as is a licence that is no text kept as empty text
const OUT_OF_SHAPE = -1

/** An answer of GitHub with a new document. */
type Changed = {
  /** The answer's kind. */
  readonly kind: 'changed'
  /** The document, parsed. */
  readonly body: unknown
  /** Its entity tag, or null where GitHub sent none. */
  readonly tag: string | null
}

/** An answer of GitHub that holds no document: nothing changed since the tag sent, or the request was refused for its rate. */
type Unchanged = {
  /** The answer's kind. */
  readonly kind: 'unchanged' | 'rate-limited'
}

/** One answer of GitHub to a conditional request. */
type Answer = Changed | Unchanged

/**
 * Asks GitHub for one document, with the tag of the previous answer.
 *
 * @param options - The API, the token and the sender.
 * @param path - The document's path below the API.
 * @param accept - The media type asked for.
 * @param tag - The tag of the previous answer, or null.
 * @returns The new document and its tag, or that nothing changed, or that GitHub refused the request for its rate.
 * @throws {UpstreamError} `unavailable` for any other status, `malformed` for a body that is no JSON.
 */
async function ask(options: GithubRepositoryOptions, path: string, accept: string, tag: string | null): Promise<Answer> {
  const response = await options.paced.request(`${options.api}${path}`, {
    Accept: accept,
    // why: GitHub refuses a request that names no client
    'User-Agent': 'hyperfrontend-statistics',
    'X-GitHub-Api-Version': '2022-11-28',
    ...(tag === null ? {} : { 'If-None-Match': tag }),
    ...(options.token === null ? {} : { Authorization: `Bearer ${options.token}` }),
  })
  if (response.status === 304) return { kind: 'unchanged' }
  // why: GitHub refuses a spent allowance with 403 and the remaining count at zero, or with 429
  if (response.status === 429 || (response.status === 403 && response.headers.get('x-ratelimit-remaining') === '0')) {
    return { kind: 'rate-limited' }
  }
  if (response.status !== 200) throw new UpstreamError('unavailable', `GitHub answered ${response.status} for ${path}`)
  return { kind: 'changed', body: await jsonOf(response, `GitHub's ${path}`), tag: response.headers.get('etag') }
}

/**
 * Reads a member of a JSON object.
 *
 * @param body - A parsed body.
 * @param member - The member's name.
 * @returns The member, or undefined where the body is no object.
 */
function memberOf(body: unknown, member: string): unknown {
  return typeof body === 'object' && body !== null ? (body as Readonly<Record<string, unknown>>)[member] : undefined
}

/**
 * The repository's facts as GitHub serves them: `stargazers_count` and `license.spdx_id` of the repository, and the length of the
 * `contributors` array of `.all-contributorsrc` on its default branch. Each request carries the tag of the previous answer, so with a
 * token an unchanged answer costs nothing of the allowance, and without one it costs one. A request GitHub refuses for its rate keeps the
 * values held.
 *
 * @param options - See {@link GithubRepositoryOptions}.
 * @returns The adapter.
 *
 * @example An hourly reading
 * ```typescript
 * declare const paced: Paced
 *
 * const facts = githubRepositoryFacts({ api: 'https://api.github.com', path: 'AndrewRedican/hyperfrontend', paced, token: null })
 * const { reading } = await facts.read(null)
 * reading.contributors // => 4
 * ```
 */
export function githubRepositoryFacts(options: GithubRepositoryOptions): RepositoryFacts {
  return {
    read: async (previous) => {
      const held = previous ?? NOTHING_READ
      const repository = await ask(options, `/repos/${options.path}`, 'application/vnd.github+json', held.tags.repository)
      if (repository.kind === 'rate-limited') return { reading: held, rateLimited: true }
      const contributors = await ask(
        options,
        `/repos/${options.path}/contents/.all-contributorsrc`,
        'application/vnd.github.raw',
        held.tags.contributors
      )
      let reading: RepositoryReading = held
      if (repository.kind === 'changed') {
        const stars = memberOf(repository.body, 'stargazers_count')
        const license = memberOf(memberOf(repository.body, 'license'), 'spdx_id')
        reading = {
          ...reading,
          stars: isSafeInteger(stars) ? (stars as number) : OUT_OF_SHAPE,
          license: typeof license === 'string' ? license : '',
          tags: { ...reading.tags, repository: repository.tag },
        }
      }
      if (contributors.kind === 'changed') {
        const listed = memberOf(contributors.body, 'contributors')
        reading = {
          ...reading,
          contributors: isArray(listed) ? listed.length : OUT_OF_SHAPE,
          tags: { ...reading.tags, contributors: contributors.tag },
        }
      }
      return { reading, rateLimited: contributors.kind === 'rate-limited' }
    },
  }
}
