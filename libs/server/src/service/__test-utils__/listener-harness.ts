/* lint-disable workspace/lib-require-jsdoc-example */
import type { IncomingMessage, ServerResponse } from 'node:http'
import type { ServiceClock } from '../clock'
import type { ServiceResponse, Step } from '../contract'
import type { ServiceEvent } from '../events'
import type { ServiceListener } from '../listener'
import { EventEmitter } from 'node:events'
import { PassThrough } from 'node:stream'
import { assign } from '@hyperfrontend/immutable-api-utils/built-in-copy/object'
import { createServiceListener } from '../listener'
import { SERVICE_BOUNDS } from './service-bounds'

/** The bounds of a service a spec may set on a listener. */
export interface Bounds {
  /** The cap of a body read that gives none. */
  readonly bodyBytes?: number
  /** How many forwarding hops are believed. */
  readonly trustedProxyHops?: number
  /** The service's bound on a silence of the client while a body is read. */
  readonly readIdleTimeoutMs?: number
}

/** A fake that records the calls made on it. */
export interface Recording {
  /** Every call in order: the method, then its arguments. */
  readonly calls: unknown[][]
}

/** One timer of the fake clock. */
export interface Timer {
  /** What the timer runs when a spec fires it. */
  readonly callback: () => void
  /** The delay it was started with. */
  readonly ms: number
  /** Whether it was cancelled. */
  cleared: boolean
}

/** The fake socket: it records what the kernel does to it. */
export interface FakeSocket extends EventEmitter {
  /** The peer's address. */
  readonly remoteAddress: string
  /** Whether a bare answer could still be written. */
  writable: boolean
  /** How many bytes the peer has sent. */
  bytesRead: number
  /** Whether the socket was destroyed. */
  destroyed: boolean
  /** Every call in order: the method, then its arguments. */
  readonly calls: unknown[][]
}

/** The fake response: it records every call and answers a write as a spec tells it to. */
export interface FakeResponse extends EventEmitter {
  /** Whether the response has been flushed. */
  writableFinished: boolean
  /** Every call in order: the method, then its arguments. */
  readonly calls: unknown[][]
  /** What the next calls of `write` return; `true` once the list is empty. */
  readonly accepts: boolean[]
}

/** What one fake request is sent with. */
export interface Sending {
  /** The request method. */
  readonly method?: string
  /** The raw request target. */
  readonly url?: string
  /** The lower-cased request headers. */
  readonly headers?: Record<string, string>
  /** The header list as Node received it, names and values alternating; empty when omitted. */
  readonly rawHeaders?: readonly string[]
  /** Whether the request arrives through `checkContinue`. */
  readonly expectsContinue?: boolean
  /** Whether the request arrives through `checkExpectation`, with an `Expect` value Node.js does not know. */
  readonly unknownExpectation?: boolean
  /** Whether the request has been received completely once Node's event has returned; `true` when omitted. */
  readonly complete?: boolean
}

/** One fake request in flight. */
export interface Sent {
  /** The fake request. */
  readonly req: PassThrough
  /** The fake response. */
  readonly res: FakeResponse
  /** Flushes the fake response and closes it, as Node does after the last byte. */
  finish(): void
}

/** A listener over fakes and everything around it a spec drives or reads. */
export interface Harness {
  /** The listener under test. */
  readonly listener: ServiceListener
  /** The fake socket every request of this harness arrives on. */
  readonly socket: FakeSocket
  /** Every event the sink received. */
  readonly events: ServiceEvent[]
  /** Every timer the kernel started. */
  readonly timers: Timer[]
  /** Hands one fake request to the listener. */
  send(sending?: Sending): Sent
}

/**
 * Builds the answer of a step that answers at once.
 *
 * @returns A 200 with the two bytes `ok`.
 */
export const ok = (): ServiceResponse => ({ status: 200, headers: {}, body: Buffer.from('ok') })

/**
 * Builds a socket that records what is done to it.
 *
 * @returns An emitter with the members the kernel reads from a socket, every call landing in its `calls` list.
 */
const fakeSocket = (): FakeSocket => {
  const calls: unknown[][] = []
  const socket: FakeSocket = assign(new EventEmitter(), {
    remoteAddress: '192.0.2.7',
    writable: true,
    bytesRead: 12,
    destroyed: false,
    calls,
    write: (text: string) => void calls.push(['write', text]),
    destroySoon: () => void calls.push(['destroySoon']),
    destroy: () => {
      socket.destroyed = true
      calls.push(['destroy'])
    },
  })
  return socket
}

/**
 * Builds a clock that records timers and never fires one by itself.
 *
 * @param timers - Where every started timer is recorded.
 * @returns A time source that stands still at 0 and whose timers a spec fires by hand.
 */
const fakeClock = (timers: Timer[]): ServiceClock => ({
  now: () => 0,
  setTimeout: (callback: () => void, ms: number) => {
    const timer = { callback, ms, cleared: false }
    timers.push(timer)
    return timer
  },
  clearTimeout: (handle: unknown) => void ((handle as Timer).cleared = true),
})

/**
 * Builds a listener over the given steps, with a fake clock, a recording sink and one fake socket.
 *
 * @param steps - The pipeline the listener runs.
 * @param options - What differs from a body cap of 16 bytes, no trusted hop and a write bound of 1234 ms.
 * @returns The listener and its surroundings.
 */
export const start = (steps: readonly Step[], options: Bounds = {}): Harness => {
  const events: ServiceEvent[] = []
  const timers: Timer[] = []
  const socket = fakeSocket()
  const listener = createServiceListener(
    steps,
    { bodyBytes: 16, trustedProxyHops: 0, writeIdleTimeoutMs: 1234, ...SERVICE_BOUNDS, ...options },
    { clock: fakeClock(timers), report: (event) => void events.push(event) }
  )
  const send = (sending: Sending = {}): Sent => {
    const req = assign(new PassThrough(), {
      method: sending.method ?? 'GET',
      url: sending.url ?? '/',
      headers: sending.headers ?? {},
      rawHeaders: sending.rawHeaders ?? [],
      // note: inside Node's event a request never counts as complete, not even a bodiless one
      complete: false,
      socket,
    })
    req.end()
    const calls: unknown[][] = []
    const accepts: boolean[] = []
    const res: FakeResponse = assign(new EventEmitter(), {
      socket,
      writableFinished: false,
      headersSent: false,
      calls,
      accepts,
      setHeader: (name: string, value: unknown) => void calls.push(['setHeader', name, value]),
      writeHead: (status: number) => void calls.push(['writeHead', status]),
      writeContinue: () => void calls.push(['writeContinue']),
      write: (chunk: Uint8Array) => {
        calls.push(['write', chunk.length])
        return accepts.shift() ?? true
      },
      end: (...chunk: Uint8Array[]) => void calls.push(['end', ...chunk.map((bytes) => bytes.toString())]),
    })
    const handle =
      sending.unknownExpectation === true
        ? listener.checkExpectation
        : sending.expectsContinue === true
          ? listener.checkContinue
          : listener.request
    handle(req as unknown as IncomingMessage, res as unknown as ServerResponse)
    req.complete = sending.complete ?? true
    return {
      req,
      res,
      finish: () => {
        res.writableFinished = true
        res.emit('finish')
        res.emit('close')
      },
    }
  }
  return { listener, socket, events, timers, send }
}

/**
 * Picks the calls of one method out of a fake's record.
 *
 * @param fake - The fake response or socket.
 * @param method - The method to keep.
 * @returns The recorded calls of that method, in order.
 */
export const callsOf = (fake: Recording, method: string): unknown[][] => fake.calls.filter(([name]) => name === method)
