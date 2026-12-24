import type { Step } from '../service/contract'
import { afterEach } from 'node:test'
import { describe, expect, it, waitUntil } from '@hyperfrontend/testing'
import { handClock } from '../service/__test-utils__/hand-clock'
import { sendRouteBounds } from '../service/route-bounds'
import { endAll, forwardTo, openRaw, startGateway } from './__test-utils__/gateway'
import { standIn } from './__test-utils__/upstream'
import { byHost } from './by-host'
import { forward } from './forward'

afterEach(endAll)

const SERVICE_READ_IDLE_MS = 7777
const UPLOAD_HEAD = 'POST / HTTP/1.1\r\nHost: a.example\r\nContent-Length: 100\r\n\r\n'

describe('forward bounds', () => {
  it("answers 408 at the upstream's request ceiling for a half-sent body", async () => {
    const upstream = await standIn()
    const gateway = await forwardTo(upstream.origin, { requestTimeoutMs: 2000 })
    const client = await openRaw(gateway.port, `${UPLOAD_HEAD}${'x'.repeat(50)}`)
    await waitUntil(() => upstream.requests[0]?.bytes === 50)
    gateway.clock.advance(2000)
    await waitUntil(() => client.text().includes('\r\n\r\n'))
    expect(client.text()).toMatch(/^HTTP\/1\.1 408 /)
  })

  it("answers 408 at the upstream's body idle bound for a silent upload", async () => {
    const upstream = await standIn()
    const gateway = await forwardTo(upstream.origin, { readIdleTimeoutMs: 3333 })
    const client = await openRaw(gateway.port, UPLOAD_HEAD)
    await waitUntil(() => gateway.clock.pending().includes(3333))
    gateway.clock.advance(3333)
    await waitUntil(() => client.text().includes('\r\n\r\n'))
    expect(client.text()).toMatch(/^HTTP\/1\.1 408 /)
  })

  it("cuts an answer that falls silent at the upstream's stream idle bound", async () => {
    const upstream = await standIn(({ res }) => {
      res.writeHead(200, { 'content-length': '100' })
      res.write('first')
    })
    const gateway = await forwardTo(upstream.origin, { streamIdleTimeoutMs: 4444 })
    const client = await openRaw(gateway.port, 'GET / HTTP/1.1\r\nHost: a.example\r\n\r\n')
    await waitUntil(() => client.text().endsWith('first') && gateway.clock.pending().includes(4444))
    gateway.clock.advance(4444)
    await waitUntil(() => client.closed())
    expect(gateway.requests().map((event) => event.outcome)).toEqual(['write-failed'])
  })

  it("leaves the service's body idle bound to an upstream that sets none", async () => {
    const upstream = await standIn()
    const gateway = await forwardTo(upstream.origin, {}, { readIdleTimeoutMs: SERVICE_READ_IDLE_MS })
    await openRaw(gateway.port, UPLOAD_HEAD)
    await waitUntil(() => upstream.requests.length === 1)
    expect(await waitUntil(() => gateway.clock.pending().includes(SERVICE_READ_IDLE_MS))).toBe(true)
  })

  it('replaces bounds a router sent before it, member by member', async () => {
    const upstream = await standIn()
    const clock = handClock()
    const routed: Step = (_request, context, next) => {
      sendRouteBounds(context, { readIdleTimeoutMs: 1111, requestTimeoutMs: 22222 })
      return next()
    }
    const gateway = await startGateway(
      [routed, forward({ origin: upstream.origin, name: 'api', readIdleTimeoutMs: 3333 }, { clock })],
      {},
      clock
    )
    await openRaw(gateway.port, UPLOAD_HEAD)
    await waitUntil(() => clock.pending().includes(3333))
    const pending = clock.pending()
    expect([pending.includes(3333), pending.includes(22222), pending.includes(1111)]).toEqual([true, true, false])
  })

  it('keeps its bounds from the next request on the same connection', async () => {
    const upstream = await standIn()
    const clock = handClock()
    const reading: Step = async (request) => {
      await request.body.bytes()
      return { status: 200, headers: {}, body: null }
    }
    const table = byHost({
      'a.example': forward({ origin: upstream.origin, name: 'api', readIdleTimeoutMs: 3333 }, { clock }),
      'b.example': reading,
    })
    const gateway = await startGateway([table], { readIdleTimeoutMs: SERVICE_READ_IDLE_MS }, clock)
    const client = await openRaw(gateway.port, 'GET / HTTP/1.1\r\nHost: a.example\r\n\r\n')
    await waitUntil(() => gateway.requests().length === 1)
    client.socket.write('POST / HTTP/1.1\r\nHost: b.example\r\nContent-Length: 100\r\n\r\n')
    await waitUntil(() => clock.pending().includes(SERVICE_READ_IDLE_MS))
    expect(clock.pending()).not.toContain(3333)
  })
})
