/**
 * An HTTP client for the identity suite that does what a browser does with cookies and nothing else: it keeps the
 * cookies an answer sets, sends them back, drops one an answer clears, and follows no redirect, so a suite sees every
 * hop of a sign-in and decides itself which one to take.
 *
 * @module hand-client
 */

import type { IncomingHttpHeaders } from 'node:http'
import { request } from 'node:http'

/** What one request came back with. */
export interface Answer {
  /** The response status. */
  readonly status: number | undefined
  /** The response headers. */
  readonly headers: IncomingHttpHeaders
  /** The body as text. */
  readonly body: string
}

/** A client that keeps cookies by hand. */
export interface HandClient {
  /** Reads the value held under a cookie's name, when one is held. */
  cookie(name: string): string | undefined
  /** Lists every cookie value an answer ever set, cleared ones included. */
  everHeld(): readonly string[]
  /** Sends one request to the origin with the cookies held, then keeps what the answer sets. */
  visit(method: string, target: string, headers?: Readonly<Record<string, string>>): Promise<Answer>
}

// note: 30s bounds one request: slack for a slow CI host, and inside the timeout of the format.
const ANSWER_MS = 30000

/**
 * Sends one request on a connection of its own and follows no redirect.
 *
 * @param url - The absolute address.
 * @param method - The request method.
 * @param headers - The request headers.
 * @returns The status, the headers and the body.
 */
export function sendOnce(url: string, method = 'GET', headers: Readonly<Record<string, string>> = {}): Promise<Answer> {
  return new Promise((resolve, reject) => {
    const outgoing = request(url, { method, agent: false, headers }, (response) => {
      const chunks: Buffer[] = []
      response.on('data', (chunk: Buffer) => chunks.push(chunk))
      response.on('end', () =>
        resolve({ status: response.statusCode, headers: response.headers, body: Buffer.concat(chunks).toString('utf8') })
      )
    })
    outgoing.setTimeout(ANSWER_MS, () => outgoing.destroy(new Error(`no answer in ${ANSWER_MS} ms`)))
    // why: the address may hold a code or a state, so a failure names the method and the error and never the address
    outgoing.on('error', (error) => reject(new Error(`a ${method} request failed: ${error.message}`)))
    outgoing.end()
  })
}

/**
 * Makes a client with an empty cookie jar for one origin.
 *
 * @param origin - The origin every request goes to, without a trailing slash.
 * @returns A client that holds no cookie yet.
 */
export function createHandClient(origin: string): HandClient {
  const jar = new Map<string, string>()
  const held: string[] = []
  const keep = (line: string): void => {
    const [pair, ...attributes] = line.split(';').map((part) => part.trim())
    const at = pair.indexOf('=')
    const name = pair.slice(0, at)
    const value = pair.slice(at + 1)
    if (attributes.includes('Max-Age=0') || value === '') {
      jar.delete(name)
      return
    }
    jar.set(name, value)
    held.push(value)
  }
  return {
    cookie: (name) => jar.get(name),
    everHeld: () => [...held],
    visit: async (method, target, headers = {}) => {
      const cookie = [...jar].map(([name, value]) => `${name}=${value}`).join('; ')
      const answer = await sendOnce(`${origin}${target}`, method, cookie === '' ? headers : { cookie, ...headers })
      ;(answer.headers['set-cookie'] ?? []).forEach(keep)
      return answer
    },
  }
}
