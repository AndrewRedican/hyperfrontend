import type { IncomingMessage, ServerResponse } from 'node:http'
import type { ServiceResponse } from './contract'
import type { FailureEvent, RequestEvent, ServiceEvent } from './events'
import type { Exchange } from './exchange'
import { EventEmitter } from 'node:events'
import { PassThrough, Readable } from 'node:stream'
import { describe, expect, flushPromises, it } from '@hyperfrontend/testing'
import { SERVICE_BOUNDS } from './__test-utils__/service-bounds'
import { createExchange } from './exchange'
import { writeResponse } from './response-writer'
import { sendRouteBounds } from './route-bounds'

/** One timer of the fake clock. */
interface Timer {
  /** What the timer runs when a spec fires it. */
  readonly callback: () => void
  /** The delay it was started with. */
  readonly ms: number
  /** Whether it was cancelled. */
  cleared: boolean
}

/** The fake response: it records every call and answers a write as a spec tells it to. */
interface FakeResponse extends EventEmitter {
  /** The socket the response writes to. */
  socket: unknown
  /** Whether the response has been flushed. */
  writableFinished: boolean
  /** Every call in order: the method, then its arguments. */
  readonly calls: unknown[][]
  /** What the next calls of `write` return, or a function that throws; `true` once the list is empty. */
  readonly accepts: (boolean | (() => never))[]
}

/** One fake exchange and everything around it a spec drives or reads. */
interface Harness {
  /** The exchange the response is written for. */
  readonly exchange: Exchange
  /** The fake request, whose body a spec sends. */
  readonly req: PassThrough & { complete: boolean }
  /** The fake response. */
  readonly res: FakeResponse
  /** The fake socket, which counts the times it was destroyed. */
  readonly socket: EventEmitter & { destroyed: number }
  /** Every event the sink received. */
  readonly events: ServiceEvent[]
  /** Every timer the kernel started. */
  readonly timers: Timer[]
  /** Writes a response for the exchange. */
  write(response: Partial<ServiceResponse>): Promise<void>
  /** Flushes the fake response and closes it, as Node does after the last byte. */
  finish(): void
}

// note: The stream bound of these specs, apart from the write bound and the service default.
const IDLE = 5000
const WRITE = 30000

/**
 * Starts an exchange over fakes, with a stream bound of five seconds and a write bound of thirty.
 *
 * @param setup - The request method, and whether its body has arrived whole once the event returned.
 * @param setup.method - The request method; `GET` when omitted.
 * @param setup.complete - Whether the request is complete; `true` when omitted.
 * @param setup.failHead - Whether the first head the writer writes throws.
 * @returns The harness.
 */
const start = (setup: { method?: string; complete?: boolean; failHead?: boolean } = {}): Harness => {
  const socket = Object.assign(new EventEmitter(), {
    remoteAddress: '192.0.2.7',
    destroyed: 0,
    destroy: () => void (socket.destroyed += 1),
  })
  const req = Object.assign(new PassThrough(), {
    method: setup.method ?? 'GET',
    url: '/files/report',
    headers: {},
    complete: setup.complete ?? true,
    socket,
  })
  const calls: unknown[][] = []
  const accepts: (boolean | (() => never))[] = []
  const set = new Set<string>()
  const res: FakeResponse = Object.assign(new EventEmitter(), {
    socket: socket as unknown,
    writableFinished: false,
    headersSent: false,
    calls,
    accepts,
    setHeader: (name: string, value: unknown) => {
      calls.push(['setHeader', name, value])
      set.add(name)
    },
    getHeaderNames: () => [...set],
    removeHeader: (name: string) => void set.delete(name),
    writeHead: (status: number) => {
      if (setup.failHead === true && calls.every(([method]) => method !== 'writeHead')) {
        calls.push(['writeHead', 'threw'])
        throw new Error('invalid header')
      }
      calls.push(['writeHead', status])
    },
    write: (chunk: Uint8Array) => {
      calls.push(['write', chunk.length])
      const next = accepts.shift() ?? true
      return typeof next === 'function' ? next() : next
    },
    end: (...chunk: Uint8Array[]) => void calls.push(['end', ...chunk.map((bytes) => bytes.length)]),
  })
  const events: ServiceEvent[] = []
  const timers: Timer[] = []
  const clock = {
    now: () => 0,
    setTimeout: (callback: () => void, ms: number) => {
      const timer = { callback, ms, cleared: false }
      timers.push(timer)
      return timer
    },
    clearTimeout: (handle: unknown) => void ((handle as Timer).cleared = true),
  }
  const exchange = createExchange(
    req as unknown as IncomingMessage,
    res as unknown as ServerResponse,
    { bodyBytes: 65536, trustedProxyHops: 0, ...SERVICE_BOUNDS, streamIdleTimeoutMs: IDLE },
    clock,
    (event) => void events.push(event),
    false
  )
  return {
    exchange,
    req,
    res,
    socket,
    events,
    timers,
    write: (response) =>
      writeResponse(exchange, { status: 200, headers: {}, body: null, ...response }, { writeIdleTimeoutMs: WRITE }, clock, () => false),
    finish: () => {
      res.writableFinished = true
      res.emit('finish')
      res.emit('close')
    },
  }
}

/**
 * Lists the stream bound's timers that are still running.
 *
 * @param harness - The exchange over fakes, its timers among them.
 * @returns Their delays.
 */
const running = (harness: Harness): number[] =>
  harness.timers.filter((timer) => !timer.cleared && timer.ms !== WRITE).map((timer) => timer.ms)

/**
 * Fires the stream bound's timer that is running.
 *
 * @param harness - The exchange over fakes, its timers among them.
 */
const fire = (harness: Harness): void => {
  const timer = harness.timers.filter((candidate) => !candidate.cleared && candidate.ms !== WRITE).at(-1)
  if (timer === undefined) {
    throw new Error('no stream timer is running')
  }
  timer.cleared = true
  timer.callback()
}

/**
 * Picks the failure events out of what a sink received.
 *
 * @param events - Every event of a harness.
 * @returns The failure events.
 */
const failures = (events: readonly ServiceEvent[]): FailureEvent[] =>
  events.filter((event): event is FailureEvent => event.type === 'failure')

/**
 * Starts a stream response and lets the pump take it.
 *
 * @param harness - The exchange over fakes, its timers among them.
 * @returns The stream and the promise of the write.
 */
const streaming = async (harness: Harness): Promise<{ body: PassThrough; written: Promise<void> }> => {
  const body = new PassThrough()
  const written = harness.write({ body })
  await flushPromises()
  return { body, written }
}

describe('writeResponse stream idle timer', () => {
  it('starts one timer of the stream bound when the pump starts', async () => {
    const harness = start()
    await streaming(harness)
    expect(running(harness)).toEqual([IDLE])
  })

  it('discards an unread request body before the pump starts its timer', async () => {
    const harness = start({ complete: false })
    await streaming(harness)
    expect(harness.exchange.reading.waits).toBe(1)
  })

  it('starts the timer again with a chunk the response took', async () => {
    const harness = start()
    const { body } = await streaming(harness)
    body.write('hello')
    await flushPromises()
    expect({ started: harness.timers.filter((timer) => timer.ms === IDLE).length, running: running(harness) }).toEqual({
      started: 2,
      running: [IDLE],
    })
  })

  it('does not start it again for an empty chunk', async () => {
    const harness = start()
    const body = new Readable({ objectMode: true, read: () => undefined })
    void harness.write({ body })
    await flushPromises()
    body.push(Buffer.alloc(0))
    await flushPromises()
    expect(harness.timers.filter((timer) => timer.ms === IDLE)).toHaveLength(1)
  })

  it('stops while the writer waits for the client to take bytes', async () => {
    const harness = start()
    harness.res.accepts.push(false)
    const { body } = await streaming(harness)
    body.write('hello')
    await flushPromises()
    expect(running(harness)).toEqual([])
  })

  it('starts again when the client drained the response', async () => {
    const harness = start()
    harness.res.accepts.push(false)
    const { body } = await streaming(harness)
    body.write('hello')
    await flushPromises()
    harness.res.emit('drain')
    await flushPromises()
    expect(running(harness)).toEqual([IDLE])
  })

  it.each([
    ['the end of the stream', (body: PassThrough) => void body.end()],
    ['its failure', (body: PassThrough) => void body.destroy(new Error('the child failed'))],
    ['its close', (body: PassThrough) => void body.destroy()],
  ])('stops at %s', async (_event, stop) => {
    const harness = start()
    const { body } = await streaming(harness)
    stop(body)
    await flushPromises()
    expect(running(harness)).toEqual([])
  })

  it('stops at the end of the exchange', async () => {
    const harness = start()
    await streaming(harness)
    harness.res.emit('close')
    await flushPromises()
    expect(running(harness)).toEqual([])
  })

  it('stops when a write throws after the head', async () => {
    const harness = start()
    harness.res.accepts.push(() => {
      throw new Error('write after end')
    })
    const { body } = await streaming(harness)
    body.write('hello')
    await flushPromises()
    expect({ running: running(harness), outcome: harness.exchange.outcome }).toEqual({ running: [], outcome: 'write-failed' })
  })

  it('stops when the head of the first chunk throws, so nothing fires during the last-resort 500', async () => {
    const harness = start({ failHead: true })
    const { body } = await streaming(harness)
    body.write('hello')
    await flushPromises()
    expect({ running: running(harness), heads: harness.res.calls.filter(([method]) => method === 'writeHead') }).toEqual({
      running: [],
      heads: [
        ['writeHead', 'threw'],
        ['writeHead', 500],
      ],
    })
  })

  it('uses the route stream bound in place of the service one', async () => {
    const harness = start()
    sendRouteBounds(harness.exchange.context, { streamIdleTimeoutMs: 30001 })
    await streaming(harness)
    expect(running(harness)).toEqual([30001])
  })

  it.each([
    ['a buffer', { body: Buffer.from('ok') }, 'GET'],
    ['a HEAD request', { body: new PassThrough() }, 'HEAD'],
    ['a 204', { status: 204, body: new PassThrough() }, 'GET'],
    ['a 304', { status: 304, body: new PassThrough() }, 'GET'],
  ])('starts no timer for %s', async (_kind, response, method) => {
    const harness = start({ method })
    void harness.write(response)
    await flushPromises()
    expect(running(harness)).toEqual([])
  })

  it('starts no timer once the exchange has an outcome', async () => {
    const harness = start()
    harness.exchange.settleOutcome('client-closed')
    await streaming(harness)
    expect(harness.timers).toEqual([])
  })

  it('leaves no listener of its own on a stream it was cut for', async () => {
    const harness = start()
    const { body, written } = await streaming(harness)
    fire(harness)
    await flushPromises()
    harness.finish()
    await written
    expect(['data', 'end', 'error', 'close'].map((event) => body.listenerCount(event))).toEqual([0, 0, 1, 0])
  })
})

describe('writeResponse stream idle periods', () => {
  it('only starts again when the kernel waits on the client for the request body', async () => {
    const harness = start({ complete: false })
    void (harness.exchange.request?.body.bytes() as Promise<Buffer>)
    await streaming(harness)
    fire(harness)
    await flushPromises()
    expect({ running: running(harness), events: harness.events }).toEqual({ running: [IDLE], events: [] })
  })

  it('only starts again when a wait on the client began and ended during the period', async () => {
    const harness = start({ complete: false })
    const reader = harness.exchange.request?.body.stream(Number.POSITIVE_INFINITY) as Readable
    await streaming(harness)
    reader.read()
    reader.destroy()
    fire(harness)
    await flushPromises()
    expect({ running: running(harness), events: harness.events }).toEqual({ running: [IDLE], events: [] })
  })

  it('cuts after a period in which the reader of the service held the body back throughout', async () => {
    const harness = start({ complete: false })
    const reader = harness.exchange.request?.body.stream(Number.POSITIVE_INFINITY) as Readable
    reader.read()
    harness.req.write(Buffer.alloc(32768))
    harness.req.write(Buffer.alloc(32768))
    await flushPromises()
    await streaming(harness)
    fire(harness)
    await flushPromises()
    expect(failures(harness.events).map((event) => event.code)).toEqual(['stream-idle'])
  })

  it('starts again once, then cuts, for a source that stops as the request completes', async () => {
    const harness = start({ complete: false })
    void (harness.exchange.request?.body.bytes() as Promise<Buffer>)
    await streaming(harness)
    harness.req.complete = true
    harness.req.end()
    await flushPromises()
    fire(harness)
    const between = running(harness)
    fire(harness)
    await flushPromises()
    expect({ between, codes: failures(harness.events).map((event) => event.code) }).toEqual({ between: [IDLE], codes: ['stream-idle'] })
  })
})

describe('writeResponse stream idle cut', () => {
  /**
   * Starts a stream that never gives a byte and lets its bound pass.
   *
   * @returns The harness, the stream and the finished write.
   */
  const cutBeforeHead = async (): Promise<Harness & { body: PassThrough }> => {
    const harness = start()
    const body = new PassThrough()
    const written = harness.write({ body, headers: { 'Content-Length': '99', 'X-Dropped': '1' }, cookies: ['dropped=1'] })
    await flushPromises()
    fire(harness)
    await flushPromises()
    harness.finish()
    await written
    return { ...harness, body }
  }

  /**
   * Starts a stream that gives one chunk and then nothing, and lets its bound pass.
   *
   * @returns The harness and the stream.
   */
  const cutAfterHead = async (): Promise<Harness & { body: PassThrough }> => {
    const harness = start()
    const { body, written } = await streaming(harness)
    body.write('hello')
    await flushPromises()
    fire(harness)
    await written
    return { ...harness, body }
  }

  it('answers 503 before a head with the rendered failure and none of the dropped response', async () => {
    const { res } = await cutBeforeHead()
    expect(res.calls.filter(([method]) => method === 'setHeader' || method === 'writeHead')).toEqual([
      ['setHeader', 'Content-Type', 'text/plain; charset=utf-8'],
      ['setHeader', 'Cache-Control', 'no-store'],
      ['setHeader', 'Content-Length', '19'],
      ['writeHead', 503],
    ])
  })

  it('destroys the stream before a head', async () => {
    expect((await cutBeforeHead()).body.destroyed).toBe(true)
  })

  it('annotates the 503 with stream-idle and ends it as sent, with one failure event', async () => {
    const { events } = await cutBeforeHead()
    const request = events.find((event): event is RequestEvent => event.type === 'request')
    expect({ failures: failures(events), status: request?.status, outcome: request?.outcome, annotations: request?.annotations }).toEqual({
      failures: [{ type: 'failure', code: 'stream-idle', name: 'Error', method: 'GET', route: null, path: '/files/report' }],
      status: 503,
      outcome: 'sent',
      annotations: { failure: 'stream-idle' },
    })
  })

  it('keeps the socket and the signal before a head', async () => {
    const { socket, exchange } = await cutBeforeHead()
    expect({ destroyed: socket.destroyed, aborted: exchange.context.signal.aborted }).toEqual({ destroyed: 0, aborted: false })
  })

  it('destroys the stream and the socket after a head, writing no second head', async () => {
    const { body, socket, res } = await cutAfterHead()
    expect({ body: body.destroyed, socket: socket.destroyed, heads: res.calls.filter(([method]) => method === 'writeHead') }).toEqual({
      body: true,
      socket: 1,
      heads: [['writeHead', 200]],
    })
  })

  it('ends the exchange as write-failed after a head, with one failure event and the signal aborted', async () => {
    const { exchange, events } = await cutAfterHead()
    expect({
      outcome: exchange.outcome,
      aborted: exchange.context.signal.aborted,
      codes: failures(events).map((event) => event.code),
    }).toEqual({
      outcome: 'write-failed',
      aborted: true,
      codes: ['stream-idle'],
    })
  })
})
