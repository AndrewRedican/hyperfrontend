/**
 * The run sink on GitHub: each item a check run on its commit. An item shown for the first time is
 * created, in progress or already completed; shown again with its handle, the check run is rewritten
 * or completed. Its text carries the run's live state as JSON, which a page reads without a token.
 *
 * @module host/github/check-runs
 */

import type { Capability } from '@hyperfrontend/forge'
import type { LiveItem, LiveSink } from '../../pipeline/checks'
import type { FetchLike, GitHubEnvironment } from './api'
import { absent, present } from '@hyperfrontend/forge'
import { createDate } from '@hyperfrontend/immutable-api-utils/built-in-copy/date'
import { createTextEncoder } from '@hyperfrontend/immutable-api-utils/built-in-copy/encoding'
import { parse, stringify } from '@hyperfrontend/immutable-api-utils/built-in-copy/json'
import { createUint8Array } from '@hyperfrontend/immutable-api-utils/built-in-copy/typed-arrays'
import { pause } from '../../pipeline/siblings'
import { answeredError, apiUrlOf, asForgeError, githubHeaders } from './api'

/** The most UTF-8 bytes a check run's summary or text may hold. */
export const CHECK_TEXT_LIMIT = 65535

/** How many times a request that may be sent twice is sent before it is given up. */
export const CHECK_ATTEMPTS = 3

/** What a check run shows. */
interface CheckOutput {
  /** The heading. */
  readonly title: string
  /** The Markdown under it. */
  readonly summary: string
  /** The live state, as JSON. */
  readonly text?: string
}

/** The id a created check run answers with. */
interface Created {
  /** The id. */
  readonly id?: unknown
}

/**
 * Text cut to the check-run limit, with a line saying so when it was. GitHub counts the limit
 * in UTF-8 bytes, so the cut never splits a character and the note's own bytes are reserved.
 *
 * @param text - Any text
 * @param limit - The most UTF-8 bytes allowed
 * @returns The text, or its head and a note
 */
export function clip(text: string, limit: number = CHECK_TEXT_LIMIT): string {
  const encoder = createTextEncoder()
  if (encoder.encode(text).length <= limit) return text
  const note = '\n\n… truncated; the pipeline-plan artifact holds the whole plan.'
  const { read } = encoder.encodeInto(text, createUint8Array(limit - encoder.encode(note).length))
  return `${text.slice(0, read)}${note}`
}

/**
 * The workflow run and attempt a check run is written by, as its `external_id`.
 *
 * @param env - The workflow environment
 * @returns `<run id>/<attempt>`, or null when the environment names no run
 */
export function externalIdOf(env: GitHubEnvironment): string | null {
  const { GITHUB_RUN_ID: run } = env
  if (run === undefined || run === '') return null
  return `${run}/${env.GITHUB_RUN_ATTEMPT ?? '1'}`
}

/**
 * What a check run shows for an item.
 *
 * @param item - The item shown
 * @returns The title, the summary clipped to the limit, and the text when the item has one
 */
function outputOf(item: LiveItem): CheckOutput {
  const shown = { title: item.title, summary: clip(item.body) }
  return item.text === undefined ? shown : { ...shown, text: item.text }
}

/**
 * The check runs of a repository as a run sink.
 *
 * @param env - The workflow environment
 * @param request - The request function
 * @param wait - Waits before a retry
 * @returns The sink, or the reason there is none when the environment lacks the token or repository
 */
export function githubCheckRuns(
  env: GitHubEnvironment,
  request: FetchLike,
  wait: (ms: number) => Promise<void> = pause
): Capability<LiveSink> {
  const { GITHUB_TOKEN: token, GITHUB_REPOSITORY: repository } = env
  if (token === undefined || repository === undefined) return absent('no GitHub token or repository')
  const base = `${apiUrlOf(env)}/repos/${repository}/check-runs`
  // why: a check run is filed under the commit, in a suite every run and attempt on that commit shares, so only this says which run and attempt wrote it
  const origin = externalIdOf(env)
  const owned = origin === null ? {} : { external_id: origin }
  // why: a create sent twice can leave a second check run in progress that nothing completes, so an open create is sent once; a completed create and the idempotent PATCH are retried
  const send = async (url: string, method: string, body: unknown, retry: boolean, attempt = 1): Promise<string> => {
    try {
      const response = await request(url, { method, headers: githubHeaders(token), body: stringify(body) })
      if (response.ok) return await response.text()
      throw answeredError(method, url, response.status)
    } catch (error) {
      const failure = asForgeError(error)
      if (failure.kind === 'refused' || attempt >= (retry ? CHECK_ATTEMPTS : 1)) throw failure
    }
    await wait(attempt * 1000)
    return send(url, method, body, retry, attempt + 1)
  }
  const idOf = (text: string): string => {
    try {
      const { id } = parse(text) as Created
      return typeof id === 'number' || typeof id === 'string' ? String(id) : ''
    } catch {
      return ''
    }
  }
  return present({
    textLimit: CHECK_TEXT_LIMIT,
    show: async (item) => {
      const now = createDate().toISOString()
      if (item.handle !== undefined) {
        const url = `${base}/${item.handle}`
        const body =
          item.state === 'running'
            ? { status: 'in_progress', output: outputOf(item) }
            : { status: 'completed', conclusion: item.state, completed_at: now, output: outputOf(item) }
        await send(url, 'PATCH', body, true)
        return item.handle
      }
      if (item.state === 'running')
        return idOf(
          await send(base, 'POST', { name: item.name, head_sha: item.commit, ...owned, status: 'in_progress', started_at: now }, false)
        )
      const body = {
        name: item.name,
        head_sha: item.commit,
        ...owned,
        status: 'completed',
        conclusion: item.state,
        started_at: now,
        completed_at: now,
        output: outputOf(item),
      }
      return idOf(await send(base, 'POST', body, true))
    },
  })
}
