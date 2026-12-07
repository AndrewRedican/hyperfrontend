import type { IncomingMessage, ServerResponse } from 'node:http'
import type { HandClock } from './__test-utils__/hand-clock'
import type { RequestCut } from './connections'
import type { ServiceRequest } from './contract'
import type { Exchange } from './exchange'
import { EventEmitter } from 'node:events'
import { PassThrough } from 'node:stream'
import { describe, expect, flushPromises, it } from '@hyperfrontend/testing'
import { handClock } from './__test-utils__/hand-clock'
import { SERVICE_BOUNDS } from './__test-utils__/service-bounds'
import { watchBody } from './body-idle'
import { createExchange } from './exchange'
import { sendRouteBounds } from './route-bounds'

/** What differs from a plain request with a socket. */
interface Setup {
  /** Whether the request arrived through `checkContinue`. */
  readonly expectsContinue?: boolean
  /** Whether the response is queued behind an earlier one, with no socket yet. */
  readonly queued?: boolean
}

/** A watched exchange over fakes and what a spec drives or reads. */
interface Harness {
  /** The hand clock the bound runs on. */
  readonly clock: HandClock
  /** The fake request, which a spec writes chunks into. */
  readonly req: PassThrough & { complete: boolean }
  /** The fake response. */
  readonly res: EventEmitter & { socket: object | null; continued: number }
  /** The exchange under watch. */
  readonly exchange: Exchange
  /** Its request. */
  readonly request: ServiceRequest
  /** Every cut the watcher asked for. */
  readonly cuts: RequestCut[]
  /** Sends the last chunk, marks the request complete and ends it. */
  finish(): Promise<void>
}

// note: The service's bound in these specs, apart from every other delay a hand clock may hold.
const BOUND = 1000

/**
 * Starts an exchange over fakes, with a body idle bound of one second, watched on a hand clock.
 *
 * @param setup - What differs from a plain request with a socket.
 * @returns The harness.
 */
const start = (setup: Setup = {}): Harness => {
  const clock = handClock()
  const socket = new EventEmitter()
  const req = Object.assign(new PassThrough(), { method: 'POST', url: '/upload', headers: {}, complete: false, socket })
  const res = Object.assign(new EventEmitter(), {
    writableFinished: false,
    headersSent: false,
    socket: setup.queued === true ? null : (socket as object | null),
    continued: 0,
    writeContinue: () => void (res.continued += 1),
  })
  const exchange = createExchange(
    req as unknown as IncomingMessage,
    res as unknown as ServerResponse,
    { bodyBytes: 65536, trustedProxyHops: 0, ...SERVICE_BOUNDS, readIdleTimeoutMs: BOUND },
    clock,
    () => undefined,
    setup.expectsContinue === true
  )
  const cuts: RequestCut[] = []
  watchBody(exchange, clock, (code) => void cuts.push(code))
  return {
    clock,
    req,
    res,
    exchange,
    request: exchange.request as ServiceRequest,
    cuts,
    finish: async () => {
      req.complete = true
      req.end()
      await flushPromises()
    },
  }
}

/**
 * Writes one chunk of the body and lets it arrive.
 *
 * @param harness - The watched exchange.
 * @param bytes - How many bytes the chunk has.
 */
const send = async (harness: Harness, bytes = 1): Promise<void> => {
  harness.req.write(Buffer.alloc(bytes))
  await flushPromises()
}

describe('watchBody waits', () => {
  it('starts no timer before a read', () => {
    expect(start().clock.pending()).toEqual([])
  })

  it('starts one timer of the bound when a read begins to wait on the client', () => {
    const harness = start()
    void harness.request.body.bytes()
    expect(harness.clock.pending()).toEqual([BOUND])
  })

  it('starts it again with every chunk that has a byte', async () => {
    const harness = start()
    void harness.request.body.bytes()
    harness.clock.advance(600)
    await send(harness)
    harness.clock.advance(600)
    expect(harness.cuts).toEqual([])
  })

  it('does not start it again for an empty chunk', async () => {
    const harness = start()
    const stream = harness.request.body.stream(Number.POSITIVE_INFINITY)
    stream.read()
    harness.clock.advance(600)
    harness.req.emit('data', Buffer.alloc(0))
    harness.clock.advance(400)
    expect(harness.cuts).toEqual(['request-idle'])
  })

  it('starts none for a stream handed out and not read for longer than the bound', () => {
    const harness = start()
    harness.request.body.stream(Number.POSITIVE_INFINITY)
    harness.clock.advance(5 * BOUND)
    expect({ pending: harness.clock.pending(), cuts: harness.cuts }).toEqual({ pending: [], cuts: [] })
  })

  it('starts one from the first read of the stream its consumer makes', () => {
    const harness = start()
    const stream = harness.request.body.stream(Number.POSITIVE_INFINITY)
    stream.read()
    expect(harness.clock.pending()).toEqual([BOUND])
  })

  it('stops while the stream reader holds the body back', async () => {
    const harness = start()
    const stream = harness.request.body.stream(Number.POSITIVE_INFINITY)
    stream.read()
    await send(harness, 32768)
    await send(harness, 32768)
    expect(harness.clock.pending()).toEqual([])
  })

  it('starts again when the stream reader takes the body again', async () => {
    const harness = start()
    const stream = harness.request.body.stream(Number.POSITIVE_INFINITY)
    stream.read()
    await send(harness, 32768)
    await send(harness, 32768)
    stream.read()
    expect(harness.clock.pending()).toEqual([BOUND])
  })

  it('stops at the end of the request', async () => {
    const harness = start()
    void harness.request.body.bytes()
    await send(harness)
    await harness.finish()
    expect(harness.clock.pending()).toEqual([])
  })

  it('stops at a read refused past the cap', async () => {
    const harness = start()
    void harness.request.body.bytes(4)
    await send(harness, 5)
    expect(harness.clock.pending()).toEqual([])
  })

  it('stops at the end of the exchange, and leaves no timer behind', () => {
    const harness = start()
    void harness.request.body.bytes()
    harness.res.emit('close')
    expect(harness.clock.pending()).toEqual([])
  })

  it('starts none before the interim answer of a client that waits for 100 Continue', () => {
    const harness = start({ expectsContinue: true, queued: true })
    void harness.request.body.bytes()
    expect(harness.clock.pending()).toEqual([])
  })

  it('starts one once that interim answer is written', () => {
    const harness = start({ expectsContinue: true, queued: true })
    void harness.request.body.bytes()
    harness.res.socket = {}
    harness.res.emit('socket')
    expect({ continued: harness.res.continued, pending: harness.clock.pending() }).toEqual({ continued: 1, pending: [BOUND] })
  })

  it('starts none for the discard of a body whose client waits for 100 Continue, which is never asked for it', () => {
    const harness = start({ expectsContinue: true })
    harness.exchange.reading.discard()
    expect({ continued: harness.res.continued, pending: harness.clock.pending() }).toEqual({ continued: 0, pending: [] })
  })

  it('starts one for the discard of any other unfinished body', () => {
    const harness = start()
    harness.exchange.reading.discard()
    expect(harness.clock.pending()).toEqual([BOUND])
  })
})

describe('watchBody firing', () => {
  it('cuts a silence past the bound, once, under request-idle', () => {
    const harness = start()
    void harness.request.body.bytes()
    harness.clock.advance(3 * BOUND)
    expect(harness.cuts).toEqual(['request-idle'])
  })

  it('only starts again for a response queued behind an earlier one', () => {
    const harness = start({ queued: true })
    void harness.request.body.bytes()
    harness.clock.advance(BOUND)
    expect({ cuts: harness.cuts, pending: harness.clock.pending() }).toEqual({ cuts: [], pending: [BOUND] })
  })

  it('only starts again for a response that was queued when the period started and has its socket now', () => {
    const harness = start({ queued: true })
    void harness.request.body.bytes()
    harness.res.socket = {}
    harness.clock.advance(BOUND)
    expect({ cuts: harness.cuts, pending: harness.clock.pending() }).toEqual({ cuts: [], pending: [BOUND] })
  })

  it('cuts in the next period once the response held its socket throughout', () => {
    const harness = start({ queued: true })
    void harness.request.body.bytes()
    harness.res.socket = {}
    harness.clock.advance(2 * BOUND)
    expect(harness.cuts).toEqual(['request-idle'])
  })

  it('does nothing when the wait ended without a word, as an outcome settled elsewhere ends it', () => {
    const harness = start()
    void harness.request.body.bytes()
    harness.exchange.settleOutcome('write-stalled')
    harness.clock.advance(BOUND)
    expect({ cuts: harness.cuts, pending: harness.clock.pending() }).toEqual({ cuts: [], pending: [] })
  })
})

describe('watchBody replaced bound', () => {
  it.each([
    ['higher', 30000, 29600],
    ['lower', 500, 100],
  ])('sets the timer again for a %s bound, counted from the start of the silence', (_kind, bound, left) => {
    const harness = start()
    void harness.request.body.bytes()
    harness.clock.advance(400)
    sendRouteBounds(harness.exchange.context, { readIdleTimeoutMs: bound })
    expect(harness.clock.pending()).toEqual([left])
  })

  it('cuts inside the receiver when the silence has already passed the new bound', () => {
    const harness = start()
    void harness.request.body.bytes()
    harness.clock.advance(400)
    sendRouteBounds(harness.exchange.context, { readIdleTimeoutMs: 400 })
    expect(harness.cuts).toEqual(['request-idle'])
  })

  it('checks a queued response inside the receiver as the timer does, and starts again rather than cutting', () => {
    const harness = start({ queued: true })
    void harness.request.body.bytes()
    harness.clock.advance(400)
    sendRouteBounds(harness.exchange.context, { readIdleTimeoutMs: 300 })
    expect({ cuts: harness.cuts, pending: harness.clock.pending() }).toEqual({ cuts: [], pending: [300] })
  })

  it('uses a bound replaced while no silence runs for the next one', () => {
    const harness = start()
    sendRouteBounds(harness.exchange.context, { readIdleTimeoutMs: 30000 })
    void harness.request.body.bytes()
    expect(harness.clock.pending()).toEqual([30000])
  })

  it('ignores a replacement of another bound', () => {
    const harness = start()
    void harness.request.body.bytes()
    sendRouteBounds(harness.exchange.context, { requestTimeoutMs: 5 })
    expect(harness.clock.pending()).toEqual([BOUND])
  })
})
