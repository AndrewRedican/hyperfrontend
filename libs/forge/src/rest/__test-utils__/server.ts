/* lint-disable workspace/lib-require-jsdoc-example */
import type { IncomingMessage, Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { createServer } from 'node:http'
import { afterEach } from 'node:test'
import { parse, stringify } from '@hyperfrontend/immutable-api-utils/built-in-copy/json'
import { fromEntries } from '@hyperfrontend/immutable-api-utils/built-in-copy/object'
import { createPromise, promiseAll } from '@hyperfrontend/immutable-api-utils/built-in-copy/promise'
import { createURL } from '@hyperfrontend/immutable-api-utils/built-in-copy/url'

/** A request as a stand-in received it. */
export interface ReceivedRequest {
  /** The HTTP method. */
  readonly method: string
  /** The path, percent-encoded as it was sent. */
  readonly urlPath: string
  /** The query, by name. */
  readonly query: Readonly<Record<string, string>>
  /** The `authorization` header, or the empty text. */
  readonly authorization: string
  /** The parsed body of a write sent as JSON, or null. */
  readonly body: Readonly<Record<string, string>> | null
  /** The `accept` header, or the empty text. */
  readonly accept: string
  /** The `content-type` header, or the empty text. */
  readonly contentType: string
  /** The `content-length` header, or the empty text where the body came in chunks. */
  readonly contentLength: string
  /** The body's bytes, whatever it holds. */
  readonly bytes: Buffer
}

/** What a stand-in answers with. A body that is a text is sent as it is, and anything else as JSON. */
export interface SentAnswer {
  /** The HTTP status. */
  readonly status: number
  /** The headers, by name. */
  readonly headers?: Readonly<Record<string, string>>
  /** The body; none when left out. */
  readonly body?: unknown
}

/** A server on loopback and what it received. */
export interface Loopback {
  /** Its web origin. */
  readonly origin: string
  /** Every request so far, in order. */
  readonly received: readonly ReceivedRequest[]
}

// note: Every server a test started, ended after it whatever the test did.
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
 * @param message - The request.
 * @returns What a handler and a test look at.
 */
async function receive(message: IncomingMessage): Promise<ReceivedRequest> {
  const chunks: Buffer[] = []
  for await (const chunk of message) {
    chunks.push(chunk as Buffer)
  }
  const { pathname, searchParams } = createURL(message.url ?? '/', 'http://loopback')
  const bytes = Buffer.concat(chunks)
  const contentType = message.headers['content-type'] ?? ''
  return {
    method: message.method ?? '',
    urlPath: pathname,
    query: fromEntries(searchParams),
    authorization: message.headers.authorization ?? '',
    body: bytes.length === 0 || !contentType.includes('json') ? null : (parse(bytes.toString('utf8')) as Record<string, string>),
    accept: message.headers.accept ?? '',
    contentType,
    contentLength: message.headers['content-length'] ?? '',
    bytes,
  }
}

/**
 * Starts a server on loopback that answers by a handler, and ends it after the test.
 *
 * @param handle - Answers one request.
 * @returns Its origin and what it received.
 */
export async function serveLoopback(handle: (request: ReceivedRequest, origin: string) => SentAnswer): Promise<Loopback> {
  const received: ReceivedRequest[] = []
  const server = createServer((message, response) => {
    void receive(message).then((request) => {
      received.push(request)
      const { status, headers = {}, body } = handle(request, `http://${message.headers.host}`)
      response.writeHead(status, headers)
      response.end(body === undefined || typeof body === 'string' ? body : stringify(body))
    })
  })
  started.push(server)
  await createPromise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  return { origin: `http://127.0.0.1:${(server.address() as AddressInfo).port}`, received }
}
