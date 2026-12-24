import type { HttpError, ServiceRequest, ServiceResponse, Step, StepContext } from '@hyperfrontend/server'
import { PassThrough, Readable } from 'node:stream'
import { createPromise } from '@hyperfrontend/immutable-api-utils/built-in-copy/promise'
import { describe, expect, it } from '@hyperfrontend/testing'
import { egressBudget, isKeyedWrite } from './egress'

/** The time every spec's clock starts at: 2026-12-07 00:00:00 UTC, the start of a minute. */
const NOW = 1796601600000

/** A minute, in milliseconds. */
const MINUTE_MS = 60000

/** The budget of every spec: 100 bytes an hour. */
const BUDGET = 100

/** A request as much of it as the budget reads. */
interface Asked {
  /** The method; GET when omitted. */
  readonly method?: string
  /** The headers; none when omitted. */
  readonly headers?: Readonly<Record<string, string>>
}

/** A budget under a clock the spec moves, and what it reported. */
interface Held {
  /** The clock, in milliseconds since the epoch. */
  now: number
  /** The failure codes the budget reported. */
  readonly reports: string[]
  /** Sends one request through the budget to an upstream that answers with a body. */
  send(body: ServiceResponse['body'], asked?: Asked): Promise<ServiceResponse>
}

/**
 * Builds a budget of 100 bytes an hour in front of an upstream whose answer each request names.
 *
 * @returns The budget, its clock and its reports.
 */
function hold(): Held {
  let body: ServiceResponse['body'] = null
  const upstream: Step = () => ({ status: 200, headers: {}, body })
  const held: Held = {
    now: NOW,
    reports: [],
    send: (given, asked = {}) => {
      body = given
      const request = { method: asked.method ?? 'GET', headers: asked.headers ?? {} } as unknown as ServiceRequest
      const context = {
        client: { address: '203.0.113.7' },
        annotate: () => undefined,
        report: (code: string) => held.reports.push(code),
      } as unknown as StepContext
      return promiseOf(step(request, context, () => promiseOf({ status: 404, headers: {}, body: null })))
    },
  }
  const step = egressBudget({ upstream: 'statistics', bytesPerHour: BUDGET }, { now: () => held.now }, upstream)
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
    ['a POST with a token', 'POST', { authorization: 'Bearer t' }, true],
    ['a delivery the CI host signed', 'POST', { 'x-hub-signature-256': 'sha256=0' }, true],
    ['a GET with a token', 'GET', { authorization: 'Bearer t' }, false],
    ['a HEAD with the service key', 'HEAD', { 'x-api-key': 'k' }, false],
    ['a POST without a credential', 'POST', {}, false],
  ])('tells %s', (_name, method, headers, keyed) => {
    expect(isKeyedWrite({ method, headers } as unknown as ServiceRequest)).toBe(keyed)
  })
})

describe('egressBudget', () => {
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

  it('destroys the upstream stream when the kernel destroys the one it was given', async () => {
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
    expect(held.reports).toEqual(['egress-budget-statistics'])
  })

  it('reports again when the budget is spent after the upstream was under it', async () => {
    const held = hold()
    await held.send(Buffer.alloc(BUDGET))
    await refusal(held)
    held.now = NOW + 60 * MINUTE_MS
    await held.send(Buffer.alloc(BUDGET))
    await refusal(held)
    expect(held.reports).toEqual(['egress-budget-statistics', 'egress-budget-statistics'])
  })

  it('does not count a keyed write that passed as the upstream being under its budget', async () => {
    const held = hold()
    await held.send(Buffer.alloc(BUDGET))
    await refusal(held)
    await held.send(Buffer.alloc(1), { method: 'PUT', headers: { 'x-api-key': 'k' } })
    await refusal(held)
    expect(held.reports).toEqual(['egress-budget-statistics'])
  })
})
