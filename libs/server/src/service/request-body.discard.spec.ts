import type { IncomingMessage, ServerResponse } from 'node:http'
import type { RequestBody } from './contract'
import type { BodyControl } from './request-body'
import { EventEmitter } from 'node:events'
import { PassThrough } from 'node:stream'
import { describe, expect, flushPromises, it } from '@hyperfrontend/testing'
import { createRequestBody } from './request-body'

/** A body over fakes and what a spec drives or reads. */
interface Harness {
  /** The body steps receive. */
  readonly body: RequestBody
  /** The kernel's control of it. */
  readonly control: BodyControl
  /** The fake request. */
  readonly req: PassThrough & { complete: boolean }
  /** The fake response, which counts interim answers. */
  readonly res: EventEmitter & { socket: object | null; continued: number; headersSent: boolean }
  /** Every change the watcher saw: `change` or `chunk`. */
  readonly seen: string[]
  /** Settles the fake exchange's outcome, as a cut does. */
  cut(): void
  /** Sends one chunk and lets it arrive. */
  send(bytes: number): Promise<void>
  /** Sends the end of the request and lets it arrive. */
  finish(): Promise<void>
}

const DISCARDED = 'body: the body was discarded when the response began; claim it synchronously, before the handler returns.'

/**
 * Builds a body over a fake request, response and exchange, with a watcher that records what it is told.
 *
 * @param setup - Whether the client waits for `100 Continue`, and whether the response is queued without a socket.
 * @param setup.expectsContinue - Whether the request arrived through `checkContinue`.
 * @param setup.queued - Whether the response has no socket yet.
 * @param setup.headers - The request headers.
 * @returns The harness.
 */
const build = (setup: { expectsContinue?: boolean; queued?: boolean; headers?: Record<string, string> } = {}): Harness => {
  const req = Object.assign(new PassThrough(), { headers: setup.headers ?? {}, complete: false })
  const res = Object.assign(new EventEmitter(), {
    headersSent: false,
    socket: setup.queued === true ? null : ({} as object | null),
    continued: 0,
    writeContinue: () => void (res.continued += 1),
  })
  const callbacks = new Set<() => void>()
  const state = { outcome: null as string | null, ended: false }
  const exchange = {
    expectsContinue: setup.expectsContinue ?? false,
    get ended(): boolean {
      return state.ended
    },
    get outcome(): string | null {
      return state.outcome
    },
    onEnd: (callback: () => void): (() => void) => {
      callbacks.add(callback)
      return () => void callbacks.delete(callback)
    },
  }
  const { body, control } = createRequestBody(req as unknown as IncomingMessage, res as unknown as ServerResponse, exchange as never, 16)
  const seen: string[] = []
  control.watch((chunk) => void seen.push(chunk ? 'chunk' : `change ${control.waiting}`))
  return {
    body,
    control,
    req,
    res,
    seen,
    cut: () => {
      state.outcome = 'request-timeout'
      state.ended = true
      callbacks.forEach((callback) => callback())
    },
    send: async (bytes) => {
      req.write(Buffer.alloc(bytes))
      await flushPromises()
    },
    finish: async () => {
      req.complete = true
      req.end()
      await flushPromises()
    },
  }
}

/**
 * Reads what a rejected promise failed with.
 *
 * @param promise - A read that should fail.
 * @returns The error's constructor name and message.
 */
const failure = async (promise: Promise<unknown>): Promise<unknown> => {
  try {
    await promise
  } catch (error) {
    return { name: (error as Error).name, message: (error as Error).message }
  }
  return 'resolved'
}

describe('createRequestBody discard', () => {
  it('resumes an unread body and drops its chunks as they arrive', async () => {
    const harness = build()
    harness.control.discard()
    await harness.send(64)
    expect(harness.req.readableLength).toBe(0)
  })

  it('lets an unread request complete once its client finishes sending', async () => {
    const harness = build()
    harness.control.discard()
    await harness.send(64)
    await harness.finish()
    expect(harness.req.readableEnded).toBe(true)
  })

  it('writes no 100 Continue for a body it discards', () => {
    const harness = build({ expectsContinue: true })
    harness.control.discard()
    expect(harness.res.continued).toBe(0)
  })

  it('counts the discard as a wait on the client while the request is unfinished', () => {
    const harness = build()
    harness.control.discard()
    expect({ waiting: harness.control.waiting, waits: harness.control.waits }).toEqual({ waiting: true, waits: 1 })
  })

  it('does not count a discard as a wait when the client waits for 100 Continue', () => {
    const harness = build({ expectsContinue: true })
    harness.control.discard()
    expect(harness.control.waiting).toBe(false)
  })

  it('tells the watcher of every chunk it drops', async () => {
    const harness = build()
    harness.control.discard()
    await harness.send(8)
    expect(harness.seen).toEqual(['change true', 'chunk'])
  })

  it('stops waiting at the end of the request', async () => {
    const harness = build()
    harness.control.discard()
    await harness.finish()
    expect(harness.seen).toEqual(['change true', 'change false'])
  })

  it('stops waiting at a cut', () => {
    const harness = build()
    harness.control.discard()
    harness.cut()
    expect(harness.seen).toEqual(['change true', 'change false'])
  })

  it.each([
    ['bytes()', (body: RequestBody) => void body.bytes()],
    ['json()', (body: RequestBody) => void body.json()],
    ['stream()', (body: RequestBody) => void body.stream(16)],
  ])('leaves a body claimed by %s alone', (_reader, claim) => {
    const harness = build({ headers: { 'content-type': 'application/json' } })
    claim(harness.body)
    const before = harness.control.waits
    harness.control.discard()
    expect(harness.control.waits).toBe(before)
  })

  it('makes bytes() reject afterwards with a plain error', async () => {
    const harness = build()
    harness.control.discard()
    expect(await failure(harness.body.bytes())).toEqual({ name: 'Error', message: DISCARDED })
  })

  it('makes json() reject afterwards with a plain error', async () => {
    const harness = build({ headers: { 'content-type': 'application/json' } })
    harness.control.discard()
    expect(await failure(harness.body.json())).toEqual({ name: 'Error', message: DISCARDED })
  })

  it('makes stream() hand out a destroyed stream afterwards, failed with a plain error the kernel listens for', () => {
    const harness = build()
    harness.control.discard()
    const stream = harness.body.stream(16)
    expect({ destroyed: stream.destroyed, message: (stream.errored as Error).message, listeners: stream.listenerCount('error') }).toEqual({
      destroyed: true,
      message: DISCARDED,
      listeners: 1,
    })
  })

  it('leaves no unhandled rejection for a late read nobody awaits', async () => {
    const harness = build()
    harness.control.discard()
    void harness.body.bytes()
    await flushPromises()
    expect(harness.control.waiting).toBe(true)
  })
})

describe('createRequestBody waits', () => {
  it('does not wait before a read', () => {
    expect(build().control.waiting).toBe(false)
  })

  it('waits on the client through a buffered read, and stops at the end of the request', async () => {
    const harness = build()
    void harness.body.bytes()
    await harness.send(4)
    await harness.finish()
    expect({ seen: harness.seen, waits: harness.control.waits }).toEqual({
      seen: ['change true', 'chunk', 'change false'],
      waits: 1,
    })
  })

  it('stops waiting at a read refused past the cap', async () => {
    const harness = build()
    void harness.body.bytes()
    await harness.send(17)
    expect(harness.seen).toEqual(['change true', 'chunk', 'change false'])
  })

  it('counts a new wait at each resume of a stream its reader held back', async () => {
    const harness = build()
    const stream = harness.body.stream(Number.POSITIVE_INFINITY)
    stream.read()
    await harness.send(32768)
    await harness.send(32768)
    const held = harness.control.waiting
    stream.read()
    expect({ held, waiting: harness.control.waiting, waits: harness.control.waits }).toEqual({ held: false, waiting: true, waits: 2 })
  })

  it('does not wait on a stream handed out and not yet read', () => {
    const harness = build()
    harness.body.stream(Number.POSITIVE_INFINITY)
    expect(harness.control.waiting).toBe(false)
  })

  it('stops waiting when the reader of a stream destroys it', () => {
    const harness = build()
    const stream = harness.body.stream(Number.POSITIVE_INFINITY)
    stream.read()
    stream.destroy()
    expect(harness.control.waiting).toBe(false)
  })

  it('begins waiting only once an interim answer written late for a queued response asked the client', () => {
    const harness = build({ expectsContinue: true, queued: true })
    void harness.body.bytes()
    const before = harness.control.waiting
    harness.res.socket = {}
    harness.res.emit('socket')
    expect({ before, after: harness.control.waiting }).toEqual({ before: false, after: true })
  })

  it('never begins waiting when the head went out before the socket came, since the client was never asked', () => {
    const harness = build({ expectsContinue: true, queued: true })
    void harness.body.bytes()
    harness.res.headersSent = true
    harness.res.emit('socket')
    expect(harness.control.waiting).toBe(false)
  })
})
