/* lint-disable workspace/lib-require-jsdoc-example */
import type { HostFetch, HostRequestInit } from '../host-environment'
import type { RestAnswer } from './answer'
import type { RestUpload } from './upload'
import { stringify } from '@hyperfrontend/immutable-api-utils/built-in-copy/json'
import { createURL } from '@hyperfrontend/immutable-api-utils/built-in-copy/url'
import { forgeError } from '../error'
import { failureOf, readBody, TOO_LARGE } from './answer'
import { uploadOf } from './upload'

/** One call of a host's API, below the repository's own part of it. */
export interface RestRequest {
  /** The HTTP method. */
  readonly method: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE'
  /** The path below the repository's routes, with its query. */
  readonly path: string
  /** Whether the path hangs from the API's root in place of the repository's routes. */
  readonly fromRoot?: boolean
  /** What a write sends, as JSON. */
  readonly body?: Readonly<Record<string, unknown>>
  /** The refusals that say the thing asked for is not there. */
  readonly absent?: readonly number[]
  /** The media type asked for, in place of the one every call asks for. */
  readonly accept?: string
  /** A file sent as the body, below the root files are uploaded to, in place of a write's JSON. */
  readonly upload?: RestUpload
}

/** Makes one call. Resolves null for a status the request reads as not there, and rejects with a `ForgeError` for every other failure. */
export type HostRest = (request: RestRequest) => Promise<RestAnswer | null>

/** What every call of one repository's API shares. */
export interface RestOptions {
  /** The host's name, for a message. */
  readonly host: string
  /** The root of the API, without a trailing slash. */
  readonly root: string
  /** The root files are uploaded to, without a trailing slash; the API's root when left out. */
  readonly uploads?: string
  /** The path of the repository's routes below the root, with its leading slash. */
  readonly base: string
  /** The token, which no message may hold. */
  readonly token: string
  /** What the host's explanation of a wait reads like where nothing else tells it from a refusal, or null. */
  readonly limitPhrase: RegExp | null
  /** The headers that prove who calls and say what is accepted. */
  readonly headers: Readonly<Record<string, string>>
  /** Sends a request. */
  readonly fetch: HostFetch
  /** How long an upload may go without progress, in milliseconds; 30 seconds when left out. */
  readonly progressMs?: number
}

// note: How long one request may take, its body included.
const REQUEST_TIMEOUT_MS = 30_000

// note: How many redirects one call follows: a renamed repository is one.
const MAX_REDIRECTS = 3

// note: The redirects a read follows.
const READ_REDIRECTS: readonly number[] = [301, 302, 307, 308]

// note: The redirects that say to send the same method and body again, the only ones a write follows.
const WRITE_REDIRECTS: readonly number[] = [307, 308]

/**
 * Answers where a redirect sends a call, when it may be followed: to the origin that was asked, and no other, since the token goes along.
 *
 * @param answer - What the host answered, whatever its status.
 * @param address - The address that was asked.
 * @param method - The call's method.
 * @returns The next address, or null for an answer to be taken as it is.
 */
function redirectOf(answer: RestAnswer, address: string, method: string): string | null {
  const location = answer.headers.get('location')
  if (location === null || !(method === 'GET' ? READ_REDIRECTS : WRITE_REDIRECTS).includes(answer.status)) {
    return null
  }
  try {
    const next = createURL(location, address)
    return next.origin === createURL(address).origin ? next.href : null
  } catch {
    return null
  }
}

/**
 * Builds the calls of one repository's API.
 *
 * @param options - The host, the root, the repository's routes, the token and how a request is sent.
 * @returns The function that makes a call.
 */
export function hostRest(options: RestOptions): HostRest {
  const { host, root, uploads = root, base, token, limitPhrase, fetch, progressMs = REQUEST_TIMEOUT_MS } = options

  /**
   * Writes what one request hands `fetch`.
   *
   * @param request - The call.
   * @param signal - What aborts it.
   * @param stream - The file's bytes for an upload, or null for any other call.
   * @returns The request's method, headers and body.
   */
  function initOf(request: RestRequest, signal: AbortSignal, stream: ReadableStream<Uint8Array> | null): HostRequestInit {
    const { method, accept } = request
    const headers = accept === undefined ? options.headers : { ...options.headers, accept }
    if (stream !== null) {
      const { contentType, size } = request.upload as RestUpload
      const sized = { ...headers, 'content-type': contentType, 'content-length': `${size}` }
      return { method, headers: sized, body: stream, duplex: 'half', redirect: 'manual', signal }
    }
    const json = request.body
    return json === undefined
      ? { method, headers, redirect: 'manual', signal }
      : { method, headers: { ...headers, 'content-type': 'application/json' }, body: stringify(json), redirect: 'manual', signal }
  }

  /**
   * Sends one request and reads its answer.
   *
   * @param address - The whole address.
   * @param request - The call.
   * @param call - The call, for a message.
   * @returns The answer, whatever its status.
   */
  async function exchange(address: string, request: RestRequest, call: string): Promise<RestAnswer> {
    let answer: RestAnswer | null
    const sent = request.upload === undefined ? null : uploadOf(request.upload, progressMs)
    try {
      const signal = sent?.signal ?? AbortSignal.timeout(REQUEST_TIMEOUT_MS)
      const response = await fetch(address, initOf(request, signal, sent?.stream ?? null))
      const text = await readBody(response.body)
      answer = text === null ? null : { status: response.status, headers: response.headers, text }
    } catch {
      // why: a file whose content failed or lied about its size is the caller's failure, and is told as such rather than as the host's silence
      const failure = sent?.failure() ?? null
      if (failure !== null) throw failure
      // why: what a failed request says is not passed on, since the message for a header that cannot be sent quotes the header
      throw forgeError('unavailable', `${host} did not answer ${call}`, { detail: 'no-answer' })
    } finally {
      sent?.end()
    }
    if (answer === null) {
      throw forgeError('unavailable', `${host} answered ${call} with more than is read`, { detail: TOO_LARGE })
    }
    return answer
  }

  return async (request) => {
    const { method, path, fromRoot = false, absent = [] } = request
    const below = fromRoot ? '' : base
    const call = `${method} ${below}${path.split('?', 1)[0]}`
    let address = `${request.upload === undefined ? root : uploads}${below}${path}`
    let answer = await exchange(address, request, call)
    for (let hop = 0; hop < MAX_REDIRECTS; hop += 1) {
      const next = redirectOf(answer, address, method)
      if (next === null) {
        break
      }
      address = next
      answer = await exchange(address, request, call)
    }
    if (answer.status >= 200 && answer.status < 300) {
      return answer
    }
    const failure = failureOf(answer, { host, call, token, limitPhrase })
    // why: the kind is asked first, so a wait a host puts under such a status is never read as nothing there
    if (failure.kind === 'refused' && absent.includes(answer.status)) {
      return null
    }
    throw failure
  }
}
