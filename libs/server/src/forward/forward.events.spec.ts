import type { Gateway } from './__test-utils__/gateway'
import type { UpstreamRequest } from './__test-utils__/upstream'
import { afterEach } from 'node:test'
import { describe, expect, it, waitUntil } from '@hyperfrontend/testing'
import { endAll, forwardTo, send } from './__test-utils__/gateway'
import { reply, standIn } from './__test-utils__/upstream'

afterEach(endAll)

const ANSWER_TIMEOUT_MS = 1000

/**
 * Waits for the gateway's one request event and reads its annotations.
 *
 * @param gateway - The gateway whose request is awaited.
 * @returns What the steps annotated on that request.
 */
const annotationsOf = async (gateway: Gateway): Promise<Readonly<Record<string, unknown>>> =>
  (await waitUntil(() => gateway.requests()[0])).annotations

describe('forward events', () => {
  it('annotates the upstream by its name', async () => {
    const upstream = await standIn()
    const gateway = await forwardTo(upstream.origin)
    await send(gateway.port)
    expect((await annotationsOf(gateway))['upstream']).toBe('api')
  })

  it("annotates the upstream's status", async () => {
    const upstream = await standIn(reply(418))
    const gateway = await forwardTo(upstream.origin)
    await send(gateway.port)
    expect((await annotationsOf(gateway))['upstream-status']).toBe(418)
  })

  it('annotates the time from the request to the upstream answer on the clock', async () => {
    const held: UpstreamRequest[] = []
    const upstream = await standIn((request) => void held.push(request))
    const gateway = await forwardTo(upstream.origin)
    const answered = send(gateway.port)
    const request = await waitUntil(() => held[0])
    gateway.clock.advance(7)
    request.res.writeHead(200).end()
    await answered
    expect((await annotationsOf(gateway))['upstream-ms']).toBe(7)
  })

  it('reports an answer timeout with its failure and no upstream status', async () => {
    const upstream = await standIn(() => undefined)
    const gateway = await forwardTo(upstream.origin, { answerTimeoutMs: ANSWER_TIMEOUT_MS })
    const answered = send(gateway.port)
    await waitUntil(() => upstream.requests[0])
    gateway.clock.advance(ANSWER_TIMEOUT_MS)
    await answered
    const annotations = await annotationsOf(gateway)
    expect({ failure: annotations['failure'], status: annotations['upstream-status'] }).toEqual({
      failure: 'upstream-timeout',
      status: undefined,
    })
  })
})
