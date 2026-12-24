import type { StandIn } from './__test-utils__/upstream'
import { request } from 'node:http'
import { afterEach } from 'node:test'
import { describe, expect, it, waitUntil } from '@hyperfrontend/testing'
import { endAll, forwardTo, send, track } from './__test-utils__/gateway'
import { standIn } from './__test-utils__/upstream'

afterEach(endAll)

const BODY = Buffer.from('a body that some proxies would read as a second request')

/**
 * Reads one header of the request the stand-in received, from its raw list.
 *
 * @param upstream - The stand-in.
 * @param name - The header, lower-case.
 * @returns Every value it was sent with, in order.
 */
const rawValues = (upstream: StandIn, name: string): string[] => {
  const raw = upstream.requests[0]?.rawHeaders ?? []
  return raw.flatMap((entry, index) => (index % 2 === 0 && entry.toLowerCase() === name ? [raw[index + 1] as string] : []))
}

describe('forward framing', () => {
  it.each([['GET'], ['DELETE'], ['OPTIONS']])('sends a chunked %s as exactly one request carrying its body', async (method) => {
    const upstream = await standIn()
    const gateway = await forwardTo(upstream.origin, { idleCloseMs: 3000 })
    await send(gateway.port, { method, headers: { 'transfer-encoding': 'chunked' }, body: BODY })
    await send(gateway.port)
    expect(upstream.requests.map((received) => [received.method, received.bytes])).toEqual([
      [method, BODY.length],
      ['GET', 0],
    ])
  })

  it('sends a request with a length with that length', async () => {
    const upstream = await standIn()
    const gateway = await forwardTo(upstream.origin)
    await send(gateway.port, { method: 'POST', headers: { 'content-length': `${BODY.length}` }, body: BODY })
    expect({ length: rawValues(upstream, 'content-length'), coding: rawValues(upstream, 'transfer-encoding') }).toEqual({
      length: [`${BODY.length}`],
      coding: [],
    })
  })

  it('sends a chunked request chunked with no length', async () => {
    const upstream = await standIn()
    const gateway = await forwardTo(upstream.origin)
    await send(gateway.port, { method: 'POST', headers: { 'transfer-encoding': 'chunked' }, body: BODY })
    expect({ length: rawValues(upstream, 'content-length'), coding: rawValues(upstream, 'transfer-encoding') }).toEqual({
      length: [],
      coding: ['chunked'],
    })
  })

  it('sends a POST with no body with Content-Length 0', async () => {
    const upstream = await standIn()
    const gateway = await forwardTo(upstream.origin)
    await send(gateway.port, { method: 'POST' })
    expect(rawValues(upstream, 'content-length')).toEqual(['0'])
  })

  it('sends a GET with no body with no framing header', async () => {
    const upstream = await standIn()
    const gateway = await forwardTo(upstream.origin)
    await send(gateway.port)
    expect([...rawValues(upstream, 'content-length'), ...rawValues(upstream, 'transfer-encoding')]).toEqual([])
  })

  it('resets the upstream request when the client closes half way through a declared length, never completing it', async () => {
    const upstream = await standIn()
    const gateway = await forwardTo(upstream.origin)
    const outgoing = request({ host: '127.0.0.1', port: gateway.port, method: 'POST', headers: { 'content-length': '1000' }, agent: false })
    outgoing.on('error', () => undefined)
    track(() => outgoing.destroy())
    outgoing.write(Buffer.alloc(500))
    await waitUntil(() => upstream.requests[0]?.bytes === 500)
    outgoing.destroy()
    await waitUntil(() => upstream.requests[0]?.aborted)
    expect(upstream.requests[0]?.digest).toBeNull()
  })
})
