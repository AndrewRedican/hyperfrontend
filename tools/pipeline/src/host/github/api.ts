/**
 * What every request of the GitHub adapter shares: the environment a workflow job hands its steps,
 * the request function a test can replace, and the headers of a call of the REST interface.
 *
 * @module host/github/api
 */

import type { ForgeError } from '@hyperfrontend/forge'
import { forgeError, isForgeError } from '@hyperfrontend/forge'

/** The environment a workflow job hands its steps, as far as the adapter reads it. */
export interface GitHubEnvironment {
  /** `true` inside a workflow job. */
  readonly GITHUB_ACTIONS?: string
  /** The token. */
  readonly GITHUB_TOKEN?: string
  /** `owner/repo`. */
  readonly GITHUB_REPOSITORY?: string
  /** The API root. */
  readonly GITHUB_API_URL?: string
  /** The web root, `https://github.com` unless the server is GitHub Enterprise. */
  readonly GITHUB_SERVER_URL?: string
  /** The run id. */
  readonly GITHUB_RUN_ID?: string
  /** The id of the check run of the job, which is the id its page is addressed by; handed to a step by the workflow, never set by GitHub itself. */
  readonly HF_JOB_CHECK_RUN_ID?: string
  /** The number the run shows. */
  readonly GITHUB_RUN_NUMBER?: string
  /** Which attempt of the run this is, counted from 1. */
  readonly GITHUB_RUN_ATTEMPT?: string
  /** The event that started the run. */
  readonly GITHUB_EVENT_NAME?: string
  /** The file holding the event's payload. */
  readonly GITHUB_EVENT_PATH?: string
  /** The commit the run started for. */
  readonly GITHUB_SHA?: string
  /** The full ref the run started for. */
  readonly GITHUB_REF?: string
  /** Who started the run. */
  readonly GITHUB_ACTOR?: string
  /** Who started this attempt. */
  readonly GITHUB_TRIGGERING_ACTOR?: string
  /** The file values for later jobs are appended to. */
  readonly GITHUB_OUTPUT?: string
  /** The file the job's summary is appended to. */
  readonly GITHUB_STEP_SUMMARY?: string
  /** Where a job with the permission asks for an identity token. */
  readonly ACTIONS_ID_TOKEN_REQUEST_URL?: string
  /** The bearer of that request. */
  readonly ACTIONS_ID_TOKEN_REQUEST_TOKEN?: string
}

/** The smallest slice of a fetch response the adapter reads. */
export interface FetchResponse {
  /** Whether the status is 2xx. */
  readonly ok: boolean
  /** The status code. */
  readonly status: number
  /** The body as text. */
  text(): Promise<string>
}

/** What a request carries. */
export interface FetchInit {
  /** The method; GET when absent. */
  readonly method?: string
  /** The headers. */
  readonly headers: Readonly<Record<string, string>>
  /** The body: a text, or bytes as they are read, which go with their exact `content-length` and `duplex: 'half'`. */
  readonly body?: string | ReadableStream<Uint8Array>
  /** `half` for a body of bytes as they are read, which `fetch` asks for. */
  readonly duplex?: 'half'
}

/** Performs one request; `fetch` unless a test supplies another. */
export type FetchLike = (url: string, init: FetchInit) => Promise<FetchResponse>

/** The status of a call the host asks to be made again later. */
const TOO_MANY_REQUESTS = 429

/** The REST interface of the public host. */
const PUBLIC_API = 'https://api.github.com'

/** The web root of the public host. */
const PUBLIC_SERVER = 'https://github.com'

/**
 * The root of the REST interface the job talks to.
 *
 * @param env - The workflow environment
 * @returns The API root, the public one unless the server is GitHub Enterprise
 */
export function apiUrlOf(env: GitHubEnvironment): string {
  return env.GITHUB_API_URL ?? PUBLIC_API
}

/**
 * The web root of the server the run is on.
 *
 * @param env - The workflow environment
 * @returns The web root, the public one unless the server is GitHub Enterprise
 */
export function serverUrlOf(env: GitHubEnvironment): string {
  return env.GITHUB_SERVER_URL ?? PUBLIC_SERVER
}

/**
 * The headers of a call of the REST interface.
 *
 * @param token - The bearer the call is made with
 * @returns The accept, authorization, content-type and API-version headers
 */
export function githubHeaders(token: string): Record<string, string> {
  return {
    accept: 'application/vnd.github+json',
    authorization: `Bearer ${token}`,
    'content-type': 'application/json',
    'x-github-api-version': '2022-11-28',
  }
}

/**
 * The error a call that was answered with a failure rejects with: limited for 429, refused for any
 * other status below 500, which no retry changes, unavailable for one of 500 or above.
 *
 * @param method - The HTTP method
 * @param url - The address the call went to
 * @param status - The status the host answered
 * @returns The error, its message naming the call and the status
 */
export function answeredError(method: string, url: string, status: number): ForgeError {
  const kind = status === TOO_MANY_REQUESTS ? 'limited' : status < 500 ? 'refused' : 'unavailable'
  return forgeError(kind, `${method} ${url} answered ${status}`, { detail: String(status) })
}

/**
 * Any failure of a call as the error a contract rejects with: a forge error as it is, anything
 * else as unavailable with the same message.
 *
 * @param error - What the call threw
 * @returns A forge error of the same message
 */
export function asForgeError(error: unknown): ForgeError {
  if (isForgeError(error)) return error
  return forgeError('unavailable', error instanceof Error ? error.message : String(error))
}
