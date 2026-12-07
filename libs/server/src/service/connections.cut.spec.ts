import type { IncomingMessage, ServerResponse } from 'node:http'
import type { Socket } from 'node:net'
import type { ServiceEvent } from './events'
import type { Exchange } from './exchange'
import { EventEmitter } from 'node:events'
import { PassThrough } from 'node:stream'
import { describe, expect, it } from '@hyperfrontend/testing'
import { SERVICE_BOUNDS } from './__test-utils__/service-bounds'
import { createConnections } from './connections'
import { createExchange } from './exchange'

/** The fake socket: it records what the registry does to it. */
interface FakeSocket extends EventEmitter {
  /** Whether the socket can still be written to. */
  writable: boolean
  /** How many bytes the client has sent. */
  bytesRead: number
  /** Whether the socket was destroyed. */
  destroyed: boolean
  /** What was done to the socket, in order: `write` and `destroy`. */
  readonly log: string[]
  /** Every text written to the socket. */
  readonly written: string[]
}

/** A registry over fakes, and what a spec reads from it. */
interface Harness {
  /** The registry under test. */
  readonly connections: ReturnType<typeof createConnections>
  /** Every event the sink received. */
  readonly events: ServiceEvent[]
  /** Opens a fake socket and announces it to the registry. */
  open(): FakeSocket
  /** Starts an exchange on a socket, enters it in the registry unless told not to, and names its route when one is given. */
  enter(socket: FakeSocket, route?: string, tracked?: boolean): Exchange
}

/**
 * Builds a socket that records what is done to it.
 *
 * @returns A writable socket that has read twelve bytes.
 */
const fakeSocket = (): FakeSocket => {
  const log: string[] = []
  const written: string[] = []
  const socket: FakeSocket = Object.assign(new EventEmitter(), {
    remoteAddress: '192.0.2.7',
    writable: true,
    bytesRead: 12,
    destroyed: false,
    log,
    written,
    write: (text: string) => {
      log.push('write')
      written.push(text)
      return true
    },
    destroy: () => {
      log.push('destroy')
      socket.destroyed = true
      socket.writable = false
    },
    destroySoon: () => void log.push('destroySoon'),
  })
  return socket
}

/**
 * Builds a registry with a clock that never fires and a recording sink.
 *
 * @returns The registry and its surroundings.
 */
const build = (): Harness => {
  const events: ServiceEvent[] = []
  const clock = { now: () => 0, setTimeout: () => 0, clearTimeout: () => undefined }
  const emit = (event: ServiceEvent): void => void events.push(event)
  const connections = createConnections(clock, emit)
  return {
    connections,
    events,
    open: () => {
      const socket = fakeSocket()
      connections.connection(socket as unknown as Socket)
      return socket
    },
    enter: (socket, route, tracked = true) => {
      const req = Object.assign(new PassThrough(), { method: 'POST', url: '/upload', headers: {}, complete: false, socket })
      const res = Object.assign(new EventEmitter(), { writableFinished: false })
      const exchange = createExchange(
        req as unknown as IncomingMessage,
        res as unknown as ServerResponse,
        { bodyBytes: 65536, trustedProxyHops: 0, ...SERVICE_BOUNDS },
        clock,
        emit,
        false
      )
      if (tracked) {
        connections.enter(socket as unknown as Socket, exchange)
      }
      if (route !== undefined) {
        exchange.context.annotate('route', route)
      }
      return exchange
    },
  }
}

const TIMEOUT = 'HTTP/1.1 408 Request Timeout\r\nConnection: close\r\nContent-Length: 0\r\n\r\n'

describe('createConnections requestTimeout', () => {
  it('writes the bare 408 on a connection with no head out, then destroys the socket', () => {
    const harness = build()
    const socket = harness.open()
    harness.connections.requestTimeout(socket as unknown as Socket, harness.enter(socket), 'request-timeout')
    expect({ log: socket.log, written: socket.written }).toEqual({ log: ['write', 'destroy'], written: [TIMEOUT] })
  })

  it('destroys a connection with a head out on it without writing a line', () => {
    const harness = build()
    const socket = harness.open()
    harness.enter(socket).noteStatus(200)
    harness.connections.requestTimeout(socket as unknown as Socket, harness.enter(socket), 'request-timeout')
    expect(socket.log).toEqual(['destroy'])
  })

  it('destroys a socket that is not writable without writing a line', () => {
    const harness = build()
    const socket = harness.open()
    socket.writable = false
    harness.connections.requestTimeout(socket as unknown as Socket, harness.enter(socket), 'request-timeout')
    expect(socket.log).toEqual(['destroy'])
  })

  it('gives every exchange on the connection the outcome request-timeout, keeping the first cause of one that had an outcome', () => {
    const harness = build()
    const socket = harness.open()
    const earlier = harness.enter(socket)
    const settled = harness.enter(socket)
    settled.settleOutcome('client-closed')
    const late = harness.enter(socket)
    harness.connections.requestTimeout(socket as unknown as Socket, late, 'request-timeout')
    expect([earlier.outcome, settled.outcome, late.outcome]).toEqual(['request-timeout', 'client-closed', 'request-timeout'])
  })

  it('notes the status 408 on the exchanges it answered', () => {
    const harness = build()
    const socket = harness.open()
    const exchange = harness.enter(socket)
    harness.connections.requestTimeout(socket as unknown as Socket, exchange, 'request-timeout')
    expect(exchange.status).toBe(408)
  })

  it('notes no status when it could not answer', () => {
    const harness = build()
    const socket = harness.open()
    socket.writable = false
    const exchange = harness.enter(socket)
    harness.connections.requestTimeout(socket as unknown as Socket, exchange, 'request-timeout')
    expect(exchange.status).toBe(0)
  })

  it('emits one failure event with the method and the route of the exchange that ran out', () => {
    const harness = build()
    const socket = harness.open()
    harness.connections.requestTimeout(socket as unknown as Socket, harness.enter(socket, 'archives.upload'), 'request-timeout')
    expect(harness.events.filter((event) => event.type === 'failure')).toEqual([
      { type: 'failure', code: 'request-timeout', name: 'Error', method: 'POST', route: 'archives.upload', path: null },
    ])
  })

  it('reports a body that fell silent under the code request-idle, by its path when no route claimed it', () => {
    const harness = build()
    const socket = harness.open()
    harness.connections.requestTimeout(socket as unknown as Socket, harness.enter(socket), 'request-idle')
    expect(harness.events.filter((event) => event.type === 'failure')).toEqual([
      { type: 'failure', code: 'request-idle', name: 'Error', method: 'POST', route: null, path: '/upload' },
    ])
  })

  it('cuts an exchange that is not tracked on its socket all the same', () => {
    const harness = build()
    const socket = harness.open()
    const exchange = harness.enter(socket, undefined, false)
    harness.connections.requestTimeout(socket as unknown as Socket, exchange, 'request-timeout')
    expect({ outcome: exchange.outcome, written: socket.written }).toEqual({ outcome: 'request-timeout', written: [TIMEOUT] })
  })

  it('reports nothing more for a Node timeout on the connection after the cut', () => {
    const harness = build()
    const socket = harness.open()
    harness.connections.requestTimeout(socket as unknown as Socket, harness.enter(socket), 'request-timeout')
    harness.connections.clientError(Object.assign(new Error('timeout'), { code: 'ERR_HTTP_REQUEST_TIMEOUT' }), socket as unknown as Socket)
    expect(harness.events.filter((event) => event.type === 'failure')).toHaveLength(1)
  })

  it('destroys and reports nothing when Node reported a fault on the connection first', () => {
    const harness = build()
    const socket = harness.open()
    const exchange = harness.enter(socket)
    socket.writable = false
    harness.connections.clientError(Object.assign(new Error('parse'), { code: 'HPE_INVALID_CHUNK_SIZE' }), socket as unknown as Socket)
    const before = harness.events.length
    socket.log.length = 0
    harness.connections.requestTimeout(socket as unknown as Socket, harness.enter(socket), 'request-timeout')
    expect({ log: socket.log, more: harness.events.length - before, outcome: exchange.outcome }).toEqual({
      log: ['destroy'],
      more: 0,
      outcome: 'client-closed',
    })
  })

  it('reports nothing more for a ceiling cut after a body idle cut', () => {
    const harness = build()
    const socket = harness.open()
    harness.connections.requestTimeout(socket as unknown as Socket, harness.enter(socket), 'request-idle')
    harness.connections.requestTimeout(socket as unknown as Socket, harness.enter(socket), 'request-timeout')
    expect(harness.events.filter((event) => event.type === 'failure').map((event) => event.type === 'failure' && event.code)).toEqual([
      'request-idle',
    ])
  })

  it('does nothing to an exchange that already has an outcome', () => {
    const harness = build()
    const socket = harness.open()
    const exchange = harness.enter(socket)
    exchange.settleOutcome('write-stalled')
    harness.connections.requestTimeout(socket as unknown as Socket, exchange, 'request-timeout')
    expect({ log: socket.log, events: harness.events }).toEqual({ log: [], events: [] })
  })
})
