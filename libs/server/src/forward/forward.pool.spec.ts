import type { Socket } from 'node:net'
import { afterEach } from 'node:test'
import { describe, expect, it, waitUntil } from '@hyperfrontend/testing'
import { endAll, forwardTo, send } from './__test-utils__/gateway'
import { rawUpstream } from './__test-utils__/raw-upstream'
import { reply, standIn } from './__test-utils__/upstream'

afterEach(endAll)

const IDLE_CLOSE_MS = 3000

describe('forward pool', () => {
  it('opens a connection per request without an idle close', async () => {
    const upstream = await standIn()
    const gateway = await forwardTo(upstream.origin)
    await send(gateway.port)
    await send(gateway.port)
    expect(upstream.sockets.length).toBe(2)
  })

  it('shares one connection between two requests in a row with an idle close', async () => {
    const upstream = await standIn()
    const gateway = await forwardTo(upstream.origin, { idleCloseMs: IDLE_CLOSE_MS })
    await send(gateway.port)
    await waitUntil(() => gateway.clock.pending().includes(IDLE_CLOSE_MS))
    await send(gateway.port)
    expect(upstream.sockets.length).toBe(1)
  })

  it('closes a pooled connection once it has idled for the idle close', async () => {
    const upstream = await standIn()
    const gateway = await forwardTo(upstream.origin, { idleCloseMs: IDLE_CLOSE_MS })
    await send(gateway.port)
    await waitUntil(() => gateway.clock.pending().includes(IDLE_CLOSE_MS))
    gateway.clock.advance(IDLE_CLOSE_MS)
    await waitUntil(() => upstream.closed.length === 1)
    expect(upstream.closed.length).toBe(1)
  })

  it("closes a pooled connection at the upstream's shorter keep-alive hint", async () => {
    const upstream = await standIn(reply(200, { 'keep-alive': 'timeout=2' }, 'ok'))
    const gateway = await forwardTo(upstream.origin, { idleCloseMs: IDLE_CLOSE_MS })
    await send(gateway.port)
    await waitUntil(() => gateway.clock.pending().includes(1000))
    gateway.clock.advance(1000)
    await waitUntil(() => upstream.closed.length === 1)
    expect(upstream.closed.length).toBe(1)
  })

  it('pools nothing under a keep-alive hint of one second', async () => {
    const upstream = await standIn(reply(200, { 'keep-alive': 'timeout=1' }, 'ok'))
    const gateway = await forwardTo(upstream.origin, { idleCloseMs: IDLE_CLOSE_MS })
    await send(gateway.port)
    await waitUntil(() => upstream.closed.length === 1)
    await send(gateway.port)
    expect(upstream.sockets.length).toBe(2)
  })

  it('opens a new connection after an early answer', async () => {
    const upstream = await standIn(
      ({ req, res }) => {
        if (req.method === 'POST') {
          res.writeHead(413, { 'content-length': '0' }).end()
        } else {
          res.writeHead(200, { 'content-length': '0' }).end()
        }
      },
      { continue: false }
    )
    const gateway = await forwardTo(upstream.origin, { idleCloseMs: IDLE_CLOSE_MS })
    await send(gateway.port, { method: 'POST', headers: { 'content-length': '4' }, body: Buffer.from('body') })
    await send(gateway.port)
    expect(upstream.sockets.length).toBe(2)
  })

  it('sends the request after a HEAD with a forged second answer on a new connection', async () => {
    const upstream = await rawUpstream((socket: Socket) =>
      socket.write('HTTP/1.1 200 OK\r\nContent-Length: 0\r\n\r\nHTTP/1.1 200 OK\r\nContent-Length: 0\r\n\r\n')
    )
    const gateway = await forwardTo(upstream.origin, { idleCloseMs: IDLE_CLOSE_MS })
    await send(gateway.port, { method: 'HEAD' })
    await send(gateway.port)
    expect(upstream.received.length).toBe(2)
  })

  it('clears the idle close of a pooled connection the upstream closed', async () => {
    const upstream = await standIn()
    const gateway = await forwardTo(upstream.origin, { idleCloseMs: IDLE_CLOSE_MS })
    await send(gateway.port)
    await waitUntil(() => gateway.clock.pending().includes(IDLE_CLOSE_MS))
    upstream.sockets[0]?.destroy()
    await waitUntil(() => !gateway.clock.pending().includes(IDLE_CLOSE_MS))
    expect(gateway.clock.pending()).not.toContain(IDLE_CLOSE_MS)
  })
})
