/* lint-disable workspace/lib-require-jsdoc-example */
import type { IncomingHttpHeaders, OutgoingHttpHeaders } from 'node:http'
import type { Socket } from 'node:net'
import type { HandClock } from '../../service/__test-utils__/hand-clock'
import type { Step } from '../../service/contract'
import type { RequestEvent, ServiceEvent } from '../../service/events'
import type { ServiceHandle, ServiceOptions } from '../../service/service'
import type { Upstream } from '../upstream-check'
import { createServer, request } from 'node:http'
import { connect } from 'node:net'
import { createPromise } from '@hyperfrontend/immutable-api-utils/built-in-copy/promise'
import { handClock } from '../../service/__test-utils__/hand-clock'
import { startService } from '../../service/service'
import { forward } from '../forward'

/** A kernel service on a loopback port, on a hand clock, and what its sink received. */
export interface Gateway {
  /** The handle `startService` resolved with. */
  readonly handle: ServiceHandle
  /** The port the operating system chose. */
  readonly port: number
  /** The clock every bound of the service runs on. */
  readonly clock: HandClock
  /** Every event the sink received. */
  readonly events: ServiceEvent[]
  /** The server side of every connection the service accepted, in order. */
  readonly sockets: Socket[]
  /** The request events alone. */
  requests(): RequestEvent[]
}

/** An answer a client received in full. */
export interface Reply {
  /** The status. */
  readonly status: number
  /** The headers, as Node's client joins them. */
  readonly headers: IncomingHttpHeaders
  /** The header list as received. */
  readonly rawHeaders: readonly string[]
  /** The body. */
  readonly body: Buffer
}

/** What one client request sends. */
export interface Sending {
  /** The method; `GET` when omitted. */
  readonly method?: string
  /** The target; `/` when omitted. */
  readonly path?: string
  /** The headers. */
  readonly headers?: OutgoingHttpHeaders
  /** The body, written in one piece; none when omitted. */
  readonly body?: Buffer
}

/** A raw client socket and what it received. */
export interface RawClient {
  /** The socket, connected. */
  readonly socket: Socket
  /** Everything received, as text, one character per byte. */
  text(): string
  /** Whether the socket has closed. */
  closed(): boolean
  /** The error the socket failed with, if any. */
  error(): Error | null
  /** Whether the peer ended its side. */
  ended(): boolean
}

// note: The drain grace of every service the specs start, advanced on the hand clock when a spec ends.
const GRACE_MS = 1000

const cleanups: (() => unknown)[] = []

/**
 * Ends everything the specs started, the last first: services are closed with their grace advanced, sockets and stand-ins destroyed.
 *
 * @returns A promise that resolves when all of it has ended.
 */
export async function endAll(): Promise<void> {
  while (cleanups.length > 0) {
    await (cleanups.pop() as () => unknown)()
  }
}

/**
 * Registers what ends a resource after the spec.
 *
 * @param cleanup - What ends it.
 */
export function track(cleanup: () => unknown): void {
  cleanups.push(cleanup)
}

/**
 * Starts a kernel service on a loopback port, on a hand clock, with a sink that records; it is closed after the spec.
 *
 * @param steps - The pipeline.
 * @param overrides - Options of the service.
 * @param clock - The clock; a new hand clock when omitted.
 * @returns The running service.
 */
export async function startGateway(
  steps: readonly Step[],
  overrides: Partial<ServiceOptions> = {},
  clock: HandClock = handClock()
): Promise<Gateway> {
  const events: ServiceEvent[] = []
  const sockets: Socket[] = []
  const handle = await startService(
    { steps, port: 0, host: '127.0.0.1', graceMs: GRACE_MS, ...overrides },
    {
      clock,
      report: (event) => void events.push(event),
      createServer: (options, handler) => createServer(options, handler).on('connection', (socket: Socket) => void sockets.push(socket)),
    }
  )
  track(async () => {
    const closing = handle.close()
    clock.advance(GRACE_MS)
    await closing
  })
  return {
    handle,
    port: handle.port,
    clock,
    events,
    sockets,
    requests: () => events.filter((event): event is RequestEvent => event.type === 'request'),
  }
}

/**
 * Sends one request on a connection of its own and reads its answer whole.
 *
 * @param port - The service's port.
 * @param sending - What to send.
 * @returns A promise for the answer; it rejects when the connection fails before the answer ended.
 */
export function send(port: number, sending: Sending = {}): Promise<Reply> {
  return createPromise((resolve, reject) => {
    const outgoing = request(
      { host: '127.0.0.1', port, method: sending.method ?? 'GET', path: sending.path ?? '/', headers: sending.headers, agent: false },
      (response) => {
        const chunks: Buffer[] = []
        response.on('data', (chunk: Buffer) => chunks.push(chunk))
        response.on('error', reject)
        response.on('end', () =>
          resolve({
            status: response.statusCode as number,
            headers: response.headers,
            rawHeaders: response.rawHeaders,
            body: Buffer.concat(chunks),
          })
        )
      }
    )
    outgoing.on('error', reject)
    track(() => outgoing.destroy())
    outgoing.end(sending.body)
  })
}

/**
 * Opens a raw client socket that gathers what it receives, and writes what it is given; it is destroyed after the spec.
 *
 * @param port - The service's port.
 * @param first - What to write once connected; nothing when omitted.
 * @returns A promise for the connected client.
 */
export function openRaw(port: number, first?: string | Buffer): Promise<RawClient> {
  return createPromise((resolve) => {
    const chunks: Buffer[] = []
    let isClosed = false
    let isEnded = false
    let failure: Error | null = null
    const socket = connect(port, '127.0.0.1', () => {
      if (first !== undefined) {
        socket.write(first)
      }
      resolve({
        socket,
        text: () => Buffer.concat(chunks).toString('latin1'),
        closed: () => isClosed,
        error: () => failure,
        ended: () => isEnded,
      })
    })
    socket.on('data', (chunk: Buffer) => chunks.push(chunk))
    socket.on('end', () => {
      isEnded = true
    })
    socket.on('error', (error: Error) => {
      failure = error
    })
    socket.on('close', () => {
      isClosed = true
    })
    track(() => socket.destroy())
  })
}

/**
 * Starts a gateway whose one step forwards to an upstream, both on one hand clock.
 *
 * @param origin - The upstream's origin.
 * @param upstream - Members of the upstream besides its origin and its name, `api`.
 * @param overrides - Options of the gateway's service.
 * @returns The running gateway.
 */
export function forwardTo(origin: string, upstream: Partial<Upstream> = {}, overrides: Partial<ServiceOptions> = {}): Promise<Gateway> {
  const clock = handClock()
  return startGateway([forward({ origin, name: 'api', ...upstream }, { clock })], overrides, clock)
}
