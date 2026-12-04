import type { ClientRequest, IncomingMessage, RequestOptions } from 'node:http'
import type { ServiceClock } from '../service/clock'
import type { HttpAnswer, HttpFetch } from './types'
import { request as plainRequest } from 'node:http'
import { request as tlsRequest } from 'node:https'
import { createError } from '@hyperfrontend/immutable-api-utils/built-in-copy/error'
import { freeze } from '@hyperfrontend/immutable-api-utils/built-in-copy/object'
import { createPromise } from '@hyperfrontend/immutable-api-utils/built-in-copy/promise'
import { systemClock } from '../service/clock'
import { parseProviderUrl } from './issuer'

/** Starts one request, as `request` of `node:http` and of `node:https` do when they are given options and a listener. */
export type RequestFunction = (options: RequestOptions, onResponse: (response: IncomingMessage) => void) => ClientRequest

/** The injectable boundary of the tier's own HTTP client. */
export interface HttpFetchDeps {
  /** The clock the timeout of a call runs on; the system clock when omitted. */
  readonly clock?: ServiceClock
  /** Starts a request to an `http` URL; `request` of `node:http` when omitted. */
  readonly request?: RequestFunction
  /** Starts a request to an `https` URL; `request` of `node:https` when omitted. */
  readonly secureRequest?: RequestFunction
}

// note: The messages a call rejects with. Each is fixed text: none holds the URL, a header or anything of the answer.
const NOT_ALLOWED = 'identity http: the address is neither an https URL nor an http URL on a loopback host'
const ABORTED = 'identity http: the call was aborted'
const TIMED_OUT = 'identity http: the call timed out'
const TOO_LARGE = 'identity http: the answer is larger than the bound'
const FAILED = 'identity http: the call could not be completed'

// note: The brackets a URL writes around an IPv6 address, which a socket is not given.
const ADDRESS_BRACKETS = /^\[|\]$/g

/**
 * Builds the tier's own HTTP client: one call over `node:https`, or over `node:http` for an `http` URL on a loopback host.
 * It follows no redirect, so a 3xx is an answer like any other. It sends `Accept-Encoding: identity`, refuses an answer past `maxBytes`
 * by its declared length or by count, cuts the whole call after `timeoutMs` on the clock, and makes every call with `agent: false`:
 * a connection of its own, and the process-wide agents, which differ between Node.js versions, left alone.
 * The global `fetch` is never called, and no proxy variable is honoured: a deployment that reaches its provider through a proxy injects a function of its own.
 * A URL of another scheme, or an `http` URL off loopback, is refused before any socket is opened.
 *
 * @param deps - The clock the timeout runs on and the two request functions; the system clock and Node's own when omitted.
 * @returns The client. A call resolves with the status and the whole body, and rejects with an error of fixed text that holds no URL.
 *
 * @example Fetching a key set
 * ```typescript
 * const http = createHttpFetch()
 * const answer = await http({
 *   url: 'https://issuer.example/jwks',
 *   method: 'GET',
 *   headers: { Accept: 'application/json' },
 *   body: null,
 *   maxBytes: 262144,
 *   timeoutMs: 5000,
 *   signal: null,
 * })
 * answer.status // 200, or 302 for a redirect, which is not followed
 * ```
 *
 * @example Driving the timeout from a spec
 * ```typescript
 * const clock = handClock()
 * const pending = createHttpFetch({ clock })({ url, method: 'GET', headers: {}, body: null, maxBytes: 1024, timeoutMs: 5000, signal: null })
 * clock.advance(5000)
 * await pending // rejects: identity http: the call timed out
 * ```
 */
export function createHttpFetch(deps?: HttpFetchDeps): HttpFetch {
  const clock = deps?.clock ?? systemClock
  const plain = deps?.request ?? plainRequest
  const secure = deps?.secureRequest ?? tlsRequest
  return (call) =>
    createPromise<HttpAnswer>((resolve, reject) => {
      const url = parseProviderUrl(call.url)
      if (url === null) {
        return reject(createError(NOT_ALLOWED))
      }
      if (call.signal !== null && call.signal.aborted) {
        return reject(createError(ABORTED))
      }
      const chunks: Buffer[] = []
      let received = 0
      let settled = false
      const settle = (finish: () => void): void => {
        if (!settled) {
          settled = true
          clock.clearTimeout(timer)
          call.signal?.removeEventListener('abort', onAbort)
          finish()
        }
      }
      const fail = (message: string): void =>
        settle(() => {
          outgoing.destroy()
          reject(createError(message))
        })
      const onAbort = (): void => fail(ABORTED)
      const options: RequestOptions = {
        method: call.method,
        hostname: url.hostname.replace(ADDRESS_BRACKETS, ''),
        // how: an empty port is falsy, so the request function falls back to the port of its scheme
        port: url.port,
        path: `${url.pathname}${url.search}`,
        headers: { ...call.headers, 'Accept-Encoding': 'identity' },
        agent: false,
      }
      const outgoing = (url.protocol === 'https:' ? secure : plain)(options, (response) => {
        response.on('data', (chunk: Buffer) => {
          received += chunk.length
          return received > call.maxBytes ? fail(TOO_LARGE) : void chunks.push(chunk)
        })
        // why: a client response always has a status, though the type shared with a server's request says it may have none
        response.on('end', () => settle(() => resolve(freeze({ status: response.statusCode as number, body: Buffer.concat(chunks) }))))
        response.on('error', () => fail(FAILED))
        // why: a connection cut inside the body closes the response without ending it, and on some Node.js versions without an error
        response.on('close', () => fail(FAILED))
        if (Number(response.headers['content-length']) > call.maxBytes) {
          fail(TOO_LARGE)
        }
      })
      const timer = clock.setTimeout(() => fail(TIMED_OUT), call.timeoutMs)
      outgoing.on('error', () => fail(FAILED))
      call.signal?.addEventListener('abort', onAbort)
      outgoing.end(call.body === null ? undefined : call.body)
    })
}
