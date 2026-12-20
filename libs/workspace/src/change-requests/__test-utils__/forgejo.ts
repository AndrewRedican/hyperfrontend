/* lint-disable workspace/lib-require-jsdoc-example */
/**
 * A stand-in for a Forgejo instance on loopback: the pull requests of `acme/app`, listed and
 * opened through the routes Forgejo's adapter calls, and every request it received. A case may
 * answer any request itself, to fail one.
 *
 * @module change-requests/__test-utils__/forgejo
 */

import type { IncomingMessage, Server, ServerResponse } from 'node:http'
import type { AddressInfo } from 'node:net'
import { createServer } from 'node:http'
import { afterEach } from 'node:test'
import { parse, stringify } from '@hyperfrontend/immutable-api-utils/built-in-copy/json'
import { fromEntries } from '@hyperfrontend/immutable-api-utils/built-in-copy/object'
import { createPromise, promiseAll } from '@hyperfrontend/immutable-api-utils/built-in-copy/promise'
import { createURL } from '@hyperfrontend/immutable-api-utils/built-in-copy/url'

/** A request as the stand-in received it. */
export interface Received {
  /** The HTTP method. */
  readonly method: string
  /** The path, without its query. */
  readonly urlPath: string
  /** The query, by name. */
  readonly query: Readonly<Record<string, string>>
  /** The `authorization` header, or the empty text. */
  readonly authorization: string
  /** The parsed body of a write, or null. */
  readonly body: unknown
}

/** What a case answers a request with, instead of the stand-in. */
export interface Answer {
  /** The HTTP status. */
  readonly status: number
  /** The body, sent as JSON. */
  readonly body: unknown
}

/** A stand-in that is listening. */
export interface Forgejo {
  /** Its web origin. */
  readonly origin: string
  /** Every request so far, in order. */
  readonly received: readonly Received[]
}

/** One pull request, as the stand-in holds it. */
interface Pull {
  /** Its number. */
  readonly number: number
  /** The branch proposed. */
  readonly head: string
  /** The branch proposed to. */
  readonly base: string
  /** Its title. */
  readonly title: string
}

/** The path of the repository's pull requests. */
const PULLS = '/api/v1/repos/acme/app/pulls'

/** Every server a test started, ended after it whatever the test did. */
const started: Server[] = []

afterEach(async () => {
  await promiseAll(
    started.splice(0).map((server) =>
      createPromise<void>((resolve) => {
        server.close(() => resolve())
        server.closeAllConnections()
      })
    )
  )
})

/**
 * Reads a request to its end.
 *
 * @param message - The request
 * @returns What a case looks at
 */
async function receive(message: IncomingMessage): Promise<Received> {
  const chunks: Buffer[] = []
  for await (const chunk of message) chunks.push(chunk as Buffer)
  const { pathname, searchParams } = createURL(message.url as string, 'http://loopback')
  const text = Buffer.concat(chunks).toString('utf8')
  return {
    method: message.method as string,
    urlPath: pathname,
    query: fromEntries(searchParams),
    authorization: message.headers.authorization ?? '',
    body: text === '' ? null : parse(text),
  }
}

/**
 * Starts a stand-in on loopback, which ends after the test.
 *
 * @param open - The pull requests it already holds
 * @param answer - Answers a request in the stand-in's place, or leaves it to the stand-in with undefined
 * @returns The stand-in, once it listens
 */
export async function startForgejo(
  open: readonly Omit<Pull, 'number'>[] = [],
  answer: (request: Received) => Answer | undefined = () => undefined
): Promise<Forgejo> {
  const received: Received[] = []
  const pulls: Pull[] = open.map((pull, index) => ({ ...pull, number: index + 1 }))
  let origin = ''
  const rowOf = (pull: Pull): unknown => ({
    number: pull.number,
    html_url: `${origin}/acme/app/pulls/${pull.number}`,
    title: pull.title,
    state: 'open',
    merged: false,
    head: { ref: pull.head, label: pull.head, sha: '0'.repeat(40), repo: { id: 1 } },
    base: { ref: pull.base, repo: { id: 1 } },
    labels: [],
  })
  const respond = (request: Received): Answer => {
    const given = answer(request)
    if (given !== undefined) return given
    if (request.urlPath !== PULLS) return { status: 404, body: { message: 'Not Found' } }
    if (request.method === 'GET') {
      const { head, base } = request.query
      return { status: 200, body: pulls.filter((pull) => pull.head === head && (base === undefined || pull.base === base)).map(rowOf) }
    }
    const { head, base, title } = request.body as Record<string, string>
    const pull = { number: pulls.length + 1, head: head as string, base: base as string, title: title as string }
    pulls.push(pull)
    return { status: 201, body: rowOf(pull) }
  }
  const server = createServer((message: IncomingMessage, response: ServerResponse) => {
    void receive(message).then((request) => {
      received.push(request)
      const { status, body } = respond(request)
      response.writeHead(status, { 'content-type': 'application/json' }).end(stringify(body))
    })
  })
  started.push(server)
  await createPromise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()))
  origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
  return { origin, received }
}
