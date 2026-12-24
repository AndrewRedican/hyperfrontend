import type { IncomingHttpHeaders } from 'node:http'
import type { Step } from './contract'
import type { FailureEvent } from './events'
import { afterEach } from 'node:test'
import { describe, expect, it } from '@hyperfrontend/testing'
import { endAll, send, startGateway } from '../forward/__test-utils__/gateway'
import { jsonResponse } from './responses'

afterEach(endAll)

/** A hop function as a service is given one. */
type Hops = (headers: Readonly<IncomingHttpHeaders>) => number

/**
 * Builds a step that records every request it runs and answers with the client's address.
 *
 * @param seen - Where each request's path goes.
 * @returns The step.
 */
const recording =
  (seen: string[]): Step =>
  (request, context) => {
    seen.push(request.path)
    return jsonResponse(200, { address: context.client.address })
  }

/**
 * Lists the codes of the failure events a service reported.
 *
 * @param events - What its sink received.
 * @returns The codes, in order.
 */
const failureCodes = (events: readonly unknown[]): string[] =>
  events.flatMap((event) => ((event as FailureEvent).type === 'failure' ? [(event as FailureEvent).code] : []))

describe('a hop function that fails', () => {
  it.each([
    ['17', () => 17],
    ['-1', () => -1],
    ['1.5', () => 1.5],
    ['NaN', () => Number.NaN],
    [
      'a throw',
      () => {
        throw new Error('no header')
      },
    ],
    ['a promise', () => Promise.resolve(1) as unknown as number],
  ] as [string, Hops][])('answers 500 for %s', async (_label, hops) => {
    const gateway = await startGateway([recording([])], { trustedProxyHops: hops })
    expect((await send(gateway.port)).status).toBe(500)
  })

  it('runs no step', async () => {
    const seen: string[] = []
    const gateway = await startGateway([recording(seen)], { trustedProxyHops: () => 17 })
    await send(gateway.port)
    expect(seen).toEqual([])
  })

  it('annotates the request event with the failure', async () => {
    const gateway = await startGateway([recording([])], { trustedProxyHops: () => 17 })
    await send(gateway.port)
    expect(gateway.requests().map((event) => event.annotations['failure'])).toEqual(['trusted-hops-invalid'])
  })

  it('names what the function threw in its failure event', async () => {
    const gateway = await startGateway([recording([])], {
      trustedProxyHops: () => {
        throw new RangeError('no header')
      },
    })
    await send(gateway.port)
    expect(gateway.events.filter((event) => event.type === 'failure')).toEqual([
      expect.objectContaining({ code: 'trusted-hops-invalid', name: 'RangeError' }),
    ])
  })

  it('emits one failure event for two failing requests inside a minute', async () => {
    const gateway = await startGateway([recording([])], { trustedProxyHops: () => 17 })
    await send(gateway.port)
    gateway.clock.advance(59999)
    await send(gateway.port)
    expect(failureCodes(gateway.events)).toEqual(['trusted-hops-invalid'])
  })

  it('emits a second failure event once a minute has passed', async () => {
    const gateway = await startGateway([recording([])], { trustedProxyHops: () => 17 })
    await send(gateway.port)
    await send(gateway.port)
    gateway.clock.advance(60000)
    await send(gateway.port)
    expect(failureCodes(gateway.events)).toEqual(['trusted-hops-invalid', 'trusted-hops-invalid'])
  })

  it('is not counted for a request an earlier refusal answers', async () => {
    const gateway = await startGateway([recording([])], { trustedProxyHops: () => 17 })
    await send(gateway.port, { headers: { Authorization: ['Bearer one', 'Bearer two'] } })
    expect(gateway.requests().map((event) => [event.status, event.annotations['failure']])).toEqual([[400, 'repeated-credential']])
  })

  it('leaves no failure event for a request an earlier refusal answers', async () => {
    const gateway = await startGateway([recording([])], { trustedProxyHops: () => 17 })
    await send(gateway.port, { headers: { Authorization: ['Bearer one', 'Bearer two'] } })
    expect(failureCodes(gateway.events)).toEqual([])
  })
})

describe('a hop function that succeeds', () => {
  it('behaves as trustedProxyHops 0 when it returns 0 for a request without its header', async () => {
    const gateway = await startGateway([recording([])], {
      trustedProxyHops: (headers) => (headers['x-gateway-key'] === 'k' ? 1 : 0),
    })
    const reply = await send(gateway.port, { headers: { 'x-forwarded-for': '203.0.113.5' } })
    expect(JSON.parse(reply.body.toString())).toEqual({ address: '127.0.0.1' })
  })

  it('reads one hop for a request with its header', async () => {
    const gateway = await startGateway([recording([])], {
      trustedProxyHops: (headers) => (headers['x-gateway-key'] === 'k' ? 1 : 0),
    })
    const reply = await send(gateway.port, { headers: { 'x-forwarded-for': '198.51.100.1, 203.0.113.5', 'x-gateway-key': 'k' } })
    expect(JSON.parse(reply.body.toString())).toEqual({ address: '203.0.113.5' })
  })
})
