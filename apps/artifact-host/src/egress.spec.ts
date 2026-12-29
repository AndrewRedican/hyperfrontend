import type { HttpError, ServiceRequest, ServiceResponse, Step, StepContext } from '@hyperfrontend/server'
import type { KeyValueStore } from '@hyperfrontend/server/store'
import type { Egress } from './egress'
import { PassThrough, Readable } from 'node:stream'
import { createPromise } from '@hyperfrontend/immutable-api-utils/built-in-copy/promise'
import { memoryKeyValueStore } from '@hyperfrontend/server/store'
import { describe, expect, it } from '@hyperfrontend/testing'
import { createEgress, isKeyedWrite } from './egress'

/** The time every spec's clock starts at: 2026-12-07 00:00:00 UTC, the start of a minute. */
const NOW = 1796601600000

/** A minute, in milliseconds. */
const MINUTE_MS = 60000

/** A day, in milliseconds. */
const DAY_MS = 86400000

/** The service's budget of every spec, 100 bytes an hour, and an address's where a spec does not leave it out of reach: 50 bytes a day. */
const BUDGET = 100
const ADDRESS_BUDGET = 50

/** The key the window is kept under. */
const WINDOW_KEY = 'egress/window'

/** A request as much of it as the budget reads. */
interface Asked {
  /** The method; GET when omitted. */
  readonly method?: string
  /** The headers; none when omitted. */
  readonly headers?: Readonly<Record<string, string>>
  /** The client's address; one every spec shares when omitted. */
  readonly address?: string
}

/** The two budgets under a clock the spec moves, and what they reported. */
interface Held {
  /** The clock, in milliseconds since the epoch. */
  now: number
  /** The failure codes the service's budget reported. */
  readonly reports: string[]
  /** The store the counts are kept in. */
  readonly store: KeyValueStore
  /** The budgets. */
  readonly egress: Egress
  /** Sends one request through both budgets to routes that answer with a body. */
  send(body: ServiceResponse['body'], asked?: Asked): Promise<ServiceResponse>
  /** Reads the window the store holds, or `null`. */
  window(): Promise<string | null>
}

/**
 * Builds a budget of 100 bytes an hour, and one of bytes a day to an address, in front of routes whose answer each request names.
 *
 * @param addressBytesPerDay - An address's budget; out of every spec's reach when omitted.
 * @param store - The store the counts are kept in; one in memory when omitted.
 * @returns The budgets, their clock and their reports.
 */
function hold(addressBytesPerDay = 1000000, store: KeyValueStore = memoryKeyValueStore({}, { now: () => NOW })): Held {
  let body: ServiceResponse['body'] = null
  const routes: Step = () => ({ status: 200, headers: {}, body })
  const held: Held = {
    now: NOW,
    reports: [],
    store,
    egress: createEgress({ bytesPerHour: BUDGET, addressBytesPerDay }, { store, now: () => held.now, report: () => undefined }),
    // why: an address past its budget is refused by a throw, which an asynchronous function hands on as a rejection
    send: async (given, asked = {}) => {
      body = given
      const request = { method: asked.method ?? 'GET', headers: asked.headers ?? {} } as unknown as ServiceRequest
      const context = {
        client: { address: asked.address ?? '203.0.113.7' },
        annotate: () => undefined,
        report: (code: string) => held.reports.push(code),
      } as unknown as StepContext
      return held.egress.perAddress(request, context, () =>
        promiseOf(step(request, context, () => promiseOf({ status: 404, headers: {}, body: null })))
      )
    },
    window: async () => {
      const entry = await store.get('artifact-host', WINDOW_KEY)
      return entry === null ? null : Buffer.from(entry.value).toString('utf8')
    },
  }
  const step = held.egress.budget(routes)
  return held
}

/**
 * Turns what a step answers into a promise.
 *
 * @param result - A response, now or later.
 * @returns A promise for it.
 */
async function promiseOf(result: ServiceResponse | Promise<ServiceResponse>): Promise<ServiceResponse> {
  return result
}

/**
 * Reads a stream body to its end, as the kernel would write it to the client.
 *
 * @param body - The answer's body.
 * @returns How many bytes it held.
 */
async function drain(body: ServiceResponse['body']): Promise<number> {
  let bytes = 0
  for await (const chunk of body as Readable) bytes += (chunk as Buffer).length
  return bytes
}

/**
 * Sends a request and catches its refusal.
 *
 * @param held - The budget.
 * @param asked - The method and the headers.
 * @returns The refusal, or `null` when the request was answered.
 */
async function refusal(held: Held, asked?: Asked): Promise<HttpError | null> {
  return held.send(Buffer.alloc(1), asked).then(
    () => null,
    (error: unknown) => error as HttpError
  )
}

describe('isKeyedWrite', () => {
  it.each([
    ['a PUT with the service key', 'PUT', { 'x-api-key': 'k' }, true],
    ['a PUT with a token', 'PUT', { authorization: 'Bearer t' }, true],
    ['a GET with a token', 'GET', { authorization: 'Bearer t' }, false],
    ['a HEAD with the service key', 'HEAD', { 'x-api-key': 'k' }, false],
    ['a PUT without a credential', 'PUT', {}, false],
  ])('tells %s', (_name, method, headers, keyed) => {
    expect(isKeyedWrite({ method, headers } as unknown as ServiceRequest)).toBe(keyed)
  })
})

describe("the service's budget", () => {
  it('passes an answer on while the hour holds less than the budget', async () => {
    const held = hold()
    await held.send(Buffer.alloc(BUDGET - 1))
    expect((await held.send(Buffer.alloc(1))).status).toBe(200)
  })

  it('refuses with 503 once the hour holds the budget', async () => {
    const held = hold()
    await held.send(Buffer.alloc(BUDGET))
    expect(await refusal(held)).toMatchObject({ status: 503, code: 'egress-budget' })
  })

  it('says to retry once the minute whose leaving brings the count under the budget has left the window', async () => {
    const held = hold()
    await held.send(Buffer.alloc(60))
    held.now = NOW + 10 * MINUTE_MS
    await held.send(Buffer.alloc(60))
    held.now = NOW + 20 * MINUTE_MS
    expect((await refusal(held))?.headers).toEqual({ 'Retry-After': '2400' })
  })

  it('rounds the wait up to a whole second', async () => {
    const held = hold()
    await held.send(Buffer.alloc(BUDGET))
    held.now = NOW + 1500
    expect((await refusal(held))?.headers).toEqual({ 'Retry-After': '3599' })
  })

  it('lets a request through once the bytes have left the window', async () => {
    const held = hold()
    await held.send(Buffer.alloc(BUDGET))
    held.now = NOW + 60 * MINUTE_MS
    expect((await held.send(Buffer.alloc(1))).status).toBe(200)
  })

  it("still counts the bytes of the window's last minute", async () => {
    const held = hold()
    await held.send(Buffer.alloc(BUDGET))
    held.now = NOW + 60 * MINUTE_MS - 1
    expect((await refusal(held))?.status).toBe(503)
  })

  it('hands a streamed body on whole', async () => {
    const held = hold()
    const answer = await held.send(Readable.from([Buffer.alloc(30), Buffer.alloc(40)]))
    expect(await drain(answer.body)).toBe(70)
  })

  it('counts a streamed body as it passes', async () => {
    const held = hold()
    await drain((await held.send(Readable.from([Buffer.alloc(60), Buffer.alloc(40)]))).body)
    expect((await refusal(held))?.status).toBe(503)
  })

  it('counts nothing for an answer without a body', async () => {
    const held = hold()
    await held.send(Buffer.alloc(BUDGET - 1))
    await held.send(null)
    expect((await held.send(Buffer.alloc(1))).status).toBe(200)
  })

  it('destroys the stream behind the answer when the kernel destroys the one it was given', async () => {
    const held = hold()
    const source = new PassThrough()
    const answer = await held.send(source)
    // why: the transform's pipeline destroys the source with a premature close, which `once` would take for a failure
    const closed = createPromise<void>((resolve) => source.on('close', resolve))
    ;(answer.body as Readable).destroy()
    await closed
    expect(source.destroyed).toBe(true)
  })

  it('lets a keyed write through when the budget is spent', async () => {
    const held = hold()
    await held.send(Buffer.alloc(BUDGET))
    expect((await held.send(Buffer.alloc(1), { method: 'PUT', headers: { 'x-api-key': 'k' } })).status).toBe(200)
  })

  it('counts the answer of a keyed write', async () => {
    const held = hold()
    await held.send(Buffer.alloc(BUDGET), { method: 'PUT', headers: { 'x-api-key': 'k' } })
    expect((await refusal(held))?.status).toBe(503)
  })

  it('refuses a read with a token when the budget is spent', async () => {
    const held = hold()
    await held.send(Buffer.alloc(BUDGET))
    expect((await refusal(held, { headers: { authorization: 'Bearer t' } }))?.status).toBe(503)
  })

  it('reports the budget spent once, however many requests it refuses', async () => {
    const held = hold()
    await held.send(Buffer.alloc(BUDGET))
    await refusal(held)
    await refusal(held)
    expect(held.reports).toEqual(['egress-budget'])
  })

  it('reports again when the budget is spent after the service was under it', async () => {
    const held = hold()
    await held.send(Buffer.alloc(BUDGET))
    await refusal(held)
    held.now = NOW + 60 * MINUTE_MS
    await held.send(Buffer.alloc(BUDGET))
    await refusal(held)
    expect(held.reports).toEqual(['egress-budget', 'egress-budget'])
  })

  it('does not count a keyed write that passed as the service being under its budget', async () => {
    const held = hold()
    await held.send(Buffer.alloc(BUDGET))
    await refusal(held)
    await held.send(Buffer.alloc(1), { method: 'PUT', headers: { 'x-api-key': 'k' } })
    await refusal(held)
    expect(held.reports).toEqual(['egress-budget'])
  })
})

describe("an address's budget", () => {
  it('passes an answer on while the day holds less than the budget', async () => {
    const held = hold(ADDRESS_BUDGET)
    await held.send(Buffer.alloc(ADDRESS_BUDGET - 1))
    expect((await held.send(Buffer.alloc(1))).status).toBe(200)
  })

  it('refuses the address with 429 once its day holds the budget', async () => {
    const held = hold(ADDRESS_BUDGET)
    await held.send(Buffer.alloc(ADDRESS_BUDGET))
    expect(await refusal(held)).toMatchObject({ status: 429, code: 'bandwidth-exhausted' })
  })

  it('says to retry when the UTC day ends, rounded up to a whole second', async () => {
    const held = hold(ADDRESS_BUDGET)
    await held.send(Buffer.alloc(ADDRESS_BUDGET))
    held.now = NOW + 1500
    expect((await refusal(held))?.headers).toEqual({ 'Retry-After': '86399' })
  })

  it('still answers another address', async () => {
    const held = hold(ADDRESS_BUDGET)
    await held.send(Buffer.alloc(ADDRESS_BUDGET))
    expect((await held.send(Buffer.alloc(1), { address: '203.0.113.8' })).status).toBe(200)
  })

  it('answers the address again the next day', async () => {
    const held = hold(ADDRESS_BUDGET)
    await held.send(Buffer.alloc(ADDRESS_BUDGET))
    held.now = NOW + DAY_MS
    expect((await held.send(Buffer.alloc(1))).status).toBe(200)
  })

  it('lets a keyed write of the address through', async () => {
    const held = hold(ADDRESS_BUDGET)
    await held.send(Buffer.alloc(ADDRESS_BUDGET))
    expect((await held.send(Buffer.alloc(1), { method: 'PUT', headers: { authorization: 'Bearer t' } })).status).toBe(200)
  })

  it('counts a streamed body against the address as it passes', async () => {
    const held = hold(ADDRESS_BUDGET)
    await drain((await held.send(Readable.from([Buffer.alloc(30), Buffer.alloc(20)]))).body)
    expect((await refusal(held))?.status).toBe(429)
  })

  it('refuses the address ahead of the service, so the service reports nothing', async () => {
    const held = hold(BUDGET)
    await held.send(Buffer.alloc(BUDGET))
    await refusal(held)
    expect(held.reports).toEqual([])
  })
})

describe('the counts of the budgets', () => {
  it('are written by a request that arrives a second after the last write', async () => {
    const held = hold()
    await held.send(Buffer.alloc(60))
    held.now = NOW + 1000
    await held.send(null)
    expect(await held.window()).toBe(`${NOW / MINUTE_MS}:60`)
  })

  it('are not written by a request that arrives within the second', async () => {
    const held = hold()
    await held.send(Buffer.alloc(60))
    held.now = NOW + 999
    await held.send(null)
    expect(await held.window()).toBeNull()
  })

  it('are written as the service stops', async () => {
    const held = hold()
    await held.send(Buffer.alloc(60))
    await held.egress.flush()
    expect(await held.window()).toBe(`${NOW / MINUTE_MS}:60`)
  })

  it('are read before the service listens, so a restart forgives nothing', async () => {
    const before = hold()
    await before.send(Buffer.alloc(BUDGET))
    await before.egress.flush()
    const after = hold(undefined, before.store)
    await after.egress.load()
    expect((await refusal(after))?.status).toBe(503)
  })
})
