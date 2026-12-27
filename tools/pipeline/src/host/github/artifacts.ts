/**
 * Reads a file out of an artifact a job of the run uploaded, through the REST interface: the
 * artifacts of the run are listed by name, the newest one that has not expired is downloaded, its
 * bytes are checked against the digest the host keeps for it, and the file is read out of the
 * archive. A job of the same run reads what another job left this way, once that job has ended,
 * and a job reads what an earlier run left by naming that run.
 *
 * @module host/github/artifacts
 */

import type { FetchInit, FetchResponse, GitHubEnvironment } from './api'
import { createHash } from 'node:crypto'
import { createError } from '@hyperfrontend/immutable-api-utils/built-in-copy/error'
import { parse } from '@hyperfrontend/immutable-api-utils/built-in-copy/json'
import { answeredError, apiUrlOf, githubHeaders } from './api'
import { archiveEntry } from './archive'

/** How many artifacts one page of the artifacts endpoint holds: a name is uploaded once per attempt, so one page holds them all. */
const PAGE_SIZE = 100

/** What the digest the host keeps for an artifact starts with. */
const DIGEST_PREFIX = 'sha256:'

/** A response whose body is read as bytes. */
export interface BinaryResponse extends FetchResponse {
  /** The body as bytes. */
  arrayBuffer(): Promise<ArrayBuffer>
}

/** Performs one request whose answer may be bytes; `fetch` unless a test supplies another. */
export type BinaryFetch = (url: string, init: FetchInit) => Promise<BinaryResponse>

/** One artifact of the artifacts endpoint, as far as it is read. */
interface ListedArtifact {
  /** The artifact's id, higher for a later upload. */
  readonly id: number
  /** Whether the host has thrown its bytes away. */
  readonly expired?: boolean
  /** `sha256:` and the digest of its archive, where the host keeps one. */
  readonly digest?: string | null
}

/** One page of the artifacts endpoint, as far as it is read. */
interface ArtifactsPage {
  /** The artifacts of the page. */
  readonly artifacts?: readonly ListedArtifact[]
}

/** Reads a file of an artifact of the run as text. */
export type ReadArtifactFile = (artifact: string, file: string) => Promise<string>

/**
 * The reader of a file inside an artifact of the run.
 *
 * @param env - The workflow environment
 * @param request - The request function
 * @param earlier - The id of an earlier run whose artifacts are read in place of this run's
 * @returns The reader, rejecting with what was missing or what the host answered; null when the environment lacks the token, repository or run id
 *
 * @example The results the Windows leg uploaded
 * ```typescript
 * const read = githubArtifactFile(process.env, fetch)
 * const results = await read?.('pipeline-results-windows', 'results-windows.json')
 * ```
 */
export function githubArtifactFile(env: GitHubEnvironment, request: BinaryFetch, earlier?: number): ReadArtifactFile | null {
  const { GITHUB_TOKEN: token, GITHUB_REPOSITORY: repository } = env
  const run = earlier ?? env.GITHUB_RUN_ID
  if (token === undefined || repository === undefined || run === undefined) return null
  const actions = `${apiUrlOf(env)}/repos/${repository}/actions`
  const answered = async (url: string): Promise<BinaryResponse> => {
    const response = await request(url, { headers: githubHeaders(token) })
    if (!response.ok) throw answeredError('GET', url, response.status)
    return response
  }
  return async (artifact, file) => {
    const listing = await answered(`${actions}/runs/${run}/artifacts?name=${encodeURIComponent(artifact)}&per_page=${PAGE_SIZE}`)
    const { artifacts = [] } = parse(await listing.text()) as ArtifactsPage
    // why: a job run again uploads the name again, and the newest upload is the one that job left last
    const [newest] = artifacts.filter((listed) => listed.expired !== true).sort((left, right) => right.id - left.id)
    if (newest === undefined) throw createError(`the run holds no artifact ${artifact}`)
    const bytes = Buffer.from(await (await answered(`${actions}/artifacts/${newest.id}/zip`)).arrayBuffer())
    const { digest = null } = newest
    if (digest !== null && digest.startsWith(DIGEST_PREFIX)) {
      const read = createHash('sha256').update(bytes).digest('hex')
      if (read !== digest.slice(DIGEST_PREFIX.length))
        throw createError(`${artifact} arrived with another digest than the host keeps for it`)
    }
    const entry = archiveEntry(bytes, file)
    if (entry === null) throw createError(`${artifact} holds no ${file}`)
    return entry.toString('utf8')
  }
}
