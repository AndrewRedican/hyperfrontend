/* lint-disable workspace/lib-require-jsdoc-example */
import type { IncomingMessage, OutgoingHttpHeaders, Server, ServerResponse } from 'node:http'
import type { AddressInfo, Socket } from 'node:net'
import { createHash } from 'node:crypto'
import { createServer } from 'node:http'
import { createPromise } from '@hyperfrontend/immutable-api-utils/built-in-copy/promise'
import { track } from './gateway'

/** One request the stand-in received, and what became of its body. */
export interface UpstreamRequest {
  /** The method as received. */
  readonly method: string
  /** The target as received. */
  readonly url: string
  /** The header list as Node received it, names and values alternating. */
  readonly rawHeaders: readonly string[]
  /** Node's request. */
  readonly req: IncomingMessage
  /** Node's response. */
  readonly res: ServerResponse
  /** How many body bytes were read so far. */
  bytes: number
  /** The SHA-256 of the body in hex once it ended, or `null`. */
  digest: string | null
  /** Whether the request ended short: its connection closed before its end. */
  aborted: boolean
}

/** What the stand-in does with one request. */
export type Answer = (request: UpstreamRequest) => void

/** How the stand-in treats `Expect: 100-continue` and a request's body. */
export interface StandInOptions {
  /** Whether it answers `100 Continue` before it runs the answer; `true` when omitted. */
  readonly continue?: boolean
  /** Whether it reads and records each body from the start; `true` when omitted. */
  readonly read?: boolean
}

/** A stand-in upstream on `127.0.0.1`, on Node's own server, so what it receives is Node's parse and not the kernel's. */
export interface StandIn {
  /** Its origin, `http://127.0.0.1:<port>`. */
  readonly origin: string
  /** Its port. */
  readonly port: number
  /** Every request received, in order. */
  readonly requests: UpstreamRequest[]
  /** Every connection accepted, in order. */
  readonly sockets: Socket[]
  /** Every connection that has closed, in the order they closed. */
  readonly closed: Socket[]
  /** Stops it, destroying every connection. */
  close(): Promise<void>
}

/**
 * Starts reading a request's body and recording its length and digest.
 *
 * @param request - The request received.
 */
export function drink(request: UpstreamRequest): void {
  const hash = createHash('sha256')
  request.req.on('data', (chunk: Buffer) => {
    request.bytes += chunk.length
    hash.update(chunk)
  })
  request.req.on('end', () => {
    request.digest = hash.digest('hex')
  })
}

/**
 * Builds an answer that waits for the whole body, then answers.
 *
 * @param status - The status code it answers with.
 * @param headers - The headers; none when omitted.
 * @param body - The body; none when omitted.
 * @returns The answer.
 */
export function reply(status: number, headers: OutgoingHttpHeaders = {}, body: Buffer | string = ''): Answer {
  return ({ req, res }) => {
    const answer = (): void => {
      res.writeHead(status, headers)
      res.end(body)
    }
    if (req.complete) {
      answer()
    } else {
      req.once('end', answer)
    }
  }
}

/**
 * Starts a stand-in upstream on a loopback port; it is closed after the spec.
 *
 * @param answer - What it does with each request; the default reads the body and answers 200 with `ok`.
 * @param options - How it treats `Expect` and bodies.
 * @returns The running stand-in.
 */
export function standIn(answer: Answer = reply(200, {}, 'ok'), options: StandInOptions = {}): Promise<StandIn> {
  const requests: UpstreamRequest[] = []
  const sockets: Socket[] = []
  const closed: Socket[] = []
  const handle = (req: IncomingMessage, res: ServerResponse): void => {
    const request: UpstreamRequest = {
      method: req.method as string,
      url: req.url as string,
      rawHeaders: req.rawHeaders,
      req,
      res,
      bytes: 0,
      digest: null,
      aborted: false,
    }
    requests.push(request)
    req.on('aborted', () => {
      request.aborted = true
    })
    req.on('error', () => undefined)
    res.on('error', () => undefined)
    if (options.read !== false) {
      drink(request)
    }
    answer(request)
  }
  const server: Server = createServer(handle)
  server.on('checkContinue', (req: IncomingMessage, res: ServerResponse) => {
    if (options.continue !== false) {
      res.writeContinue()
    }
    handle(req, res)
  })
  server.on('connection', (socket: Socket) => {
    sockets.push(socket)
    socket.on('close', () => closed.push(socket))
  })
  server.on('clientError', (_error: Error, socket: Socket) => socket.destroy())
  return createPromise((resolve) => {
    server.listen(0, '127.0.0.1', () => {
      const { port } = server.address() as AddressInfo
      const close = (): Promise<void> =>
        createPromise<void>((done) => {
          sockets.forEach((socket) => socket.destroy())
          server.close(() => done())
        })
      track(close)
      resolve({ origin: `http://127.0.0.1:${port}`, port, requests, sockets, closed, close })
    })
  })
}
