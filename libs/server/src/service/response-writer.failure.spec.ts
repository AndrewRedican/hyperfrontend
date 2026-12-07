import type { IncomingMessage, ServerResponse } from 'node:http'
import type { FailureEvent, RequestEvent, ServiceEvent } from './events'
import type { Exchange } from './exchange'
import { EventEmitter } from 'node:events'
import { PassThrough } from 'node:stream'
import { describe, expect, flushPromises, it } from '@hyperfrontend/testing'
import { SERVICE_BOUNDS } from './__test-utils__/service-bounds'
import { createExchange } from './exchange'
import { httpError } from './http-error'
import { writeResponse } from './response-writer'

/** A stream response written over fakes, and what a spec reads from it. */
interface Written {
  /** The exchange. */
  readonly exchange: Exchange
  /** Every call on the fake response: the method, then its arguments. */
  readonly calls: unknown[][]
  /** How many times the socket was destroyed. */
  readonly destroyed: () => number
  /** Every event the sink received. */
  readonly events: ServiceEvent[]
}

const BRAND = Symbol.for('@hyperfrontend/server/http-error')

/**
 * Writes a stream response whose stream fails with a value, before or after its first byte, and waits until the writer is done.
 *
 * @param error - What the stream fails with.
 * @param when - `early` to fail before any byte, `late` after one chunk, `stale` to hand the writer a stream already failed.
 * @returns What the writer did.
 */
const write = async (error: unknown, when: 'early' | 'late' | 'stale'): Promise<Written> => {
  let destroyed = 0
  const socket = Object.assign(new EventEmitter(), { remoteAddress: '192.0.2.7', destroy: () => void (destroyed += 1) })
  const req = Object.assign(new PassThrough(), { method: 'POST', url: '/upload', headers: {}, complete: true, socket })
  const calls: unknown[][] = []
  const res = Object.assign(new EventEmitter(), {
    socket,
    writableFinished: false,
    setHeader: (name: string, value: unknown) => void calls.push(['setHeader', name, value]),
    writeHead: (status: number) => void calls.push(['writeHead', status]),
    write: () => (calls.push(['write']), true),
    end: () => {
      calls.push(['end'])
      res.writableFinished = true
      queueMicrotask(() => void res.emit('finish'))
    },
  })
  const events: ServiceEvent[] = []
  const clock = { now: () => 0, setTimeout: () => undefined, clearTimeout: () => undefined }
  const exchange = createExchange(
    req as unknown as IncomingMessage,
    res as unknown as ServerResponse,
    { bodyBytes: 65536, trustedProxyHops: 0, ...SERVICE_BOUNDS },
    clock,
    (event) => void events.push(event),
    false
  )
  const body = new PassThrough()
  body.on('error', () => undefined)
  if (when === 'stale') {
    body.destroy(error as Error)
  }
  const written = writeResponse(
    exchange,
    { status: 200, headers: { 'X-Dropped': '1' }, body },
    { writeIdleTimeoutMs: 30000 },
    clock,
    () => false
  )
  await flushPromises()
  if (when === 'late') {
    body.write('hello')
    await flushPromises()
  }
  if (when !== 'stale') {
    body.destroy(error as Error)
  }
  await written
  res.emit('close')
  return { exchange, calls, destroyed: () => destroyed, events }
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
 * Finds the request event.
 *
 * @param events - Every event of a harness.
 * @returns The status, outcome and annotations of the one request event.
 */
const outcomeOf = (events: readonly ServiceEvent[]): unknown => {
  const request = events.find((event): event is RequestEvent => event.type === 'request')
  return { status: request?.status, outcome: request?.outcome, annotations: request?.annotations }
}

describe('writeResponse a stream that fails with an HttpError', () => {
  it.each([['early'], ['stale']] as const)('answers its status and its headers over the defaults, %s', async (when) => {
    const { calls } = await write(httpError(413, 'body-too-large', { 'cache-control': 'no-cache', 'Retry-After': '5' }), when)
    expect(calls.filter(([method]) => method === 'setHeader' || method === 'writeHead')).toEqual([
      ['setHeader', 'Content-Type', 'text/plain; charset=utf-8'],
      ['setHeader', 'cache-control', 'no-cache'],
      ['setHeader', 'Retry-After', '5'],
      ['setHeader', 'Content-Length', '17'],
      ['writeHead', 413],
    ])
  })

  it.each([['early'], ['stale']] as const)('annotates it with its code, reports nothing and ends as sent, %s', async (when) => {
    const { events } = await write(httpError(413, 'body-too-large'), when)
    expect({ failures: failures(events), request: outcomeOf(events) }).toEqual({
      failures: [],
      request: { status: 413, outcome: 'sent', annotations: { failure: 'body-too-large' } },
    })
  })

  it('keeps the socket', async () => {
    expect((await write(httpError(413, 'body-too-large'), 'early')).destroyed()).toBe(0)
  })

  it('answers the plain 500 and reports stream-failed for one that cannot be rendered', async () => {
    const forged = Object.assign(new Error('forged'), { [BRAND]: true, status: 413, code: 'body-too-large', headers: { 'X-Count': 5 } })
    const { events } = await write(forged, 'early')
    expect({ codes: failures(events).map((event) => event.code), request: outcomeOf(events) }).toEqual({
      codes: ['stream-failed'],
      request: { status: 500, outcome: 'sent', annotations: { failure: 'internal' } },
    })
  })

  it('answers the plain 500 and reports stream-failed for an Error whose cause is an HttpError', async () => {
    const { events } = await write(new Error('the pipe failed', { cause: httpError(413, 'body-too-large') }), 'early')
    expect({ failures: failures(events), status: outcomeOf(events) }).toEqual({
      failures: [{ type: 'failure', code: 'stream-failed', name: 'Error', method: 'POST', route: null, path: '/upload' }],
      status: { status: 500, outcome: 'sent', annotations: { failure: 'internal' } },
    })
  })

  it('reports stream-failed with the code as its cause once the head is out, and cuts the transfer', async () => {
    const { events, destroyed } = await write(httpError(413, 'body-too-large'), 'late')
    expect({ failures: failures(events), destroyed: destroyed(), outcome: outcomeOf(events) }).toEqual({
      failures: [
        {
          type: 'failure',
          code: 'stream-failed',
          name: 'HttpError',
          method: 'POST',
          route: null,
          path: '/upload',
          cause: 'body-too-large',
        },
      ],
      destroyed: 1,
      outcome: { status: 200, outcome: 'write-failed', annotations: {} },
    })
  })
})
