import type { Socket } from 'node:net'
import type { Gateway } from './__test-utils__/gateway'
import type { StandIn } from './__test-utils__/upstream'
import { createHash } from 'node:crypto'
import { request } from 'node:http'
import { afterEach } from 'node:test'
import { describe, expect, it, waitUntil } from '@hyperfrontend/testing'
import { handClock } from '../service/__test-utils__/hand-clock'
import { endAll, forwardTo, openRaw, send, startGateway, track } from './__test-utils__/gateway'
import { rawUpstream } from './__test-utils__/raw-upstream'
import { endlessTransport, stallingTransport } from './__test-utils__/scripted-transport'
import { reply, standIn } from './__test-utils__/upstream'
import { createForward } from './forward'

afterEach(endAll)

const KIB = 1024
const MIB = 1024 * KIB
const LARGE = Buffer.alloc(8 * MIB, 0x5a)
const ANSWER_TIMEOUT_MS = 1000

// note: The high-water marks of the chain between the two ends, 64 KiB each from Node.js 22: a source's readable, the PassThrough's two halves and the kernel's own write.
const RESPONSE_BUFFER_CEILING = 4 * 64 * KIB
const UPLOAD_BUFFER_CEILING = 4 * 64 * KIB

/**
 * Hashes bytes.
 *
 * @param bytes - What to hash.
 * @returns The SHA-256 in hex.
 */
const sha256 = (bytes: Buffer): string => createHash('sha256').update(bytes).digest('hex')

/**
 * Uploads through a gateway in 64 KiB chunks, advancing the gateway's clock by a quarter of the answer bound after the stand-in has read each chunk.
 *
 * @param gateway - The gateway uploaded through.
 * @param upstream - The stand-in, which reads steadily.
 * @returns The status the client got.
 */
const steadyUpload = async (gateway: Gateway, upstream: StandIn): Promise<number> => {
  const chunk = Buffer.alloc(64 * KIB, 1)
  let status = 0
  const outgoing = request(
    { host: '127.0.0.1', port: gateway.port, method: 'POST', headers: { 'content-length': `${8 * chunk.length}` }, agent: false },
    (response) => {
      status = response.statusCode as number
      response.resume()
    }
  )
  outgoing.on('error', () => undefined)
  track(() => outgoing.destroy())
  for (let sent = 1; sent <= 8; sent += 1) {
    outgoing.write(chunk)
    await waitUntil(() => upstream.requests[0]?.bytes === sent * chunk.length)
    gateway.clock.advance(ANSWER_TIMEOUT_MS / 4)
  }
  outgoing.end()
  await waitUntil(() => status !== 0)
  return status
}

describe('forward streams', () => {
  it('passes an upload with a length whole', async () => {
    const upstream = await standIn()
    const gateway = await forwardTo(upstream.origin, { maxBodyBytes: 16 * MIB })
    await send(gateway.port, { method: 'POST', headers: { 'content-length': `${LARGE.length}` }, body: LARGE })
    expect(upstream.requests[0]?.digest).toBe(sha256(LARGE))
  })

  it('passes a chunked upload whole', async () => {
    const upstream = await standIn()
    const gateway = await forwardTo(upstream.origin, { maxBodyBytes: 16 * MIB })
    await send(gateway.port, { method: 'POST', headers: { 'transfer-encoding': 'chunked' }, body: LARGE })
    expect(upstream.requests[0]?.digest).toBe(sha256(LARGE))
  })

  it('passes a download whole', async () => {
    const upstream = await standIn(reply(200, { 'content-type': 'application/octet-stream' }, LARGE))
    const gateway = await forwardTo(upstream.origin)
    expect(sha256((await send(gateway.port)).body)).toBe(sha256(LARGE))
  })

  it('never cuts an upload longer than the answer bound to an upstream that reads steadily', async () => {
    const upstream = await standIn()
    const gateway = await forwardTo(upstream.origin, { answerTimeoutMs: ANSWER_TIMEOUT_MS })
    expect(await steadyUpload(gateway, upstream)).toBe(200)
  })

  it('holds an endless answer back for a client that takes nothing', async () => {
    const { transport, made } = endlessTransport()
    const clock = handClock()
    const gateway = await startGateway([createForward({ origin: 'http://127.0.0.1:1', name: 'api' }, { clock }, transport)], {}, clock)
    const client = await openRaw(gateway.port, 'GET / HTTP/1.1\r\nHost: a.example\r\n\r\n')
    client.socket.pause()
    const answer = await waitUntil(() => made[0])
    // how: what the gateway handed its own socket is not the forwarder's buffering, so it is taken off what the source produced
    const held = (): number => answer.produced() - (gateway.sockets[0]?.bytesWritten ?? 0)
    // how: the chain stands still once the source is paused and the gateway's socket waits for a drain the client never gives
    await waitUntil(
      () => held() > RESPONSE_BUFFER_CEILING || (answer.stream.readableFlowing === false && gateway.sockets[0]?.writableNeedDrain)
    )
    expect(held()).toBeLessThanOrEqual(RESPONSE_BUFFER_CEILING)
  })

  it('stops reading an upload the upstream does not take', async () => {
    const { transport, made } = stallingTransport()
    const clock = handClock()
    const gateway = await startGateway(
      [createForward({ origin: 'http://127.0.0.1:1', name: 'api', maxBodyBytes: Infinity }, { clock }, transport)],
      {},
      clock
    )
    const client = await openRaw(gateway.port, 'POST / HTTP/1.1\r\nHost: a.example\r\nTransfer-Encoding: chunked\r\n\r\n')
    const chunk = Buffer.concat([Buffer.from(`${(64 * KIB).toString(16)}\r\n`), Buffer.alloc(64 * KIB, 1), Buffer.from('\r\n')])
    const pump = (): void => {
      if (client.socket.write(chunk)) {
        setImmediate(pump)
      }
    }
    client.socket.on('drain', pump)
    pump()
    const stalled = await waitUntil(() => made[0])
    const source = await stalled.source
    // how: the chain stands still once the claimed body is paused and the client's socket waits for a drain the gateway never gives
    await waitUntil(
      () => stalled.accepted() > UPLOAD_BUFFER_CEILING || (source.readableFlowing === false && client.socket.writableNeedDrain)
    )
    expect(stalled.accepted()).toBeLessThanOrEqual(UPLOAD_BUFFER_CEILING)
  })

  it("passes an upstream's refusal of a client that asked for 100 Continue", async () => {
    const upstream = await standIn(({ res }) => void res.writeHead(401).end(), { continue: false })
    const gateway = await forwardTo(upstream.origin)
    const client = await openRaw(gateway.port, 'POST / HTTP/1.1\r\nHost: a.example\r\nContent-Length: 100\r\nExpect: 100-continue\r\n\r\n')
    await waitUntil(() => client.text().includes('\r\n\r\n'))
    expect(client.text()).toMatch(/^HTTP\/1\.1 401 /)
  })

  it('never asks a client for its body when the upstream refuses first', async () => {
    const upstream = await standIn(({ res }) => void res.writeHead(401).end(), { continue: false })
    const gateway = await forwardTo(upstream.origin)
    const client = await openRaw(gateway.port, 'POST / HTTP/1.1\r\nHost: a.example\r\nContent-Length: 100\r\nExpect: 100-continue\r\n\r\n')
    await waitUntil(() => client.text().includes('\r\n\r\n'))
    expect({ asked: client.text().includes('100 Continue'), bytes: upstream.requests[0]?.bytes }).toEqual({ asked: false, bytes: 0 })
  })

  it('forwards no body byte to an upstream that refuses the forwarder Expect', async () => {
    const upstream = await standIn(({ res }) => void res.writeHead(401).end(), { continue: false })
    const gateway = await forwardTo(upstream.origin)
    const reply401 = await send(gateway.port, { method: 'POST', headers: { 'content-length': '4' }, body: Buffer.from('body') })
    expect({ status: reply401.status, bytes: upstream.requests[0]?.bytes }).toEqual({ status: 401, bytes: 0 })
  })

  it('sends every upload with Expect 100-continue', async () => {
    const upstream = await standIn()
    const gateway = await forwardTo(upstream.origin)
    await send(gateway.port, { method: 'POST', headers: { 'content-length': '4' }, body: Buffer.from('body') })
    expect(upstream.requests[0]?.req.headers.expect).toBe('100-continue')
  })

  it('takes a doubled 100 Continue in its stride', async () => {
    const upstream = await rawUpstream((socket: Socket) => {
      socket.write('HTTP/1.1 100 Continue\r\n\r\nHTTP/1.1 100 Continue\r\n\r\n')
      socket.on('data', (chunk: Buffer) => {
        if (chunk.toString('latin1').endsWith('body')) {
          socket.end('HTTP/1.1 200 OK\r\nContent-Length: 2\r\n\r\nok')
        }
      })
    })
    const gateway = await forwardTo(upstream.origin)
    const answered = await send(gateway.port, { method: 'POST', headers: { 'content-length': '4' }, body: Buffer.from('body') })
    expect(answered.status).toBe(200)
  })

  it('answers 413 for a declared length past the cap without connecting', async () => {
    const upstream = await standIn()
    const gateway = await forwardTo(upstream.origin, { maxBodyBytes: 3 })
    const refused = await send(gateway.port, { method: 'POST', headers: { 'content-length': '4' }, body: Buffer.from('body') })
    expect({ status: refused.status, connections: upstream.sockets.length }).toEqual({ status: 413, connections: 0 })
  })

  it('answers 413 for a chunked body past the cap', async () => {
    const upstream = await standIn()
    const gateway = await forwardTo(upstream.origin, { maxBodyBytes: 64 * KIB })
    const refused = await send(gateway.port, { method: 'POST', headers: { 'transfer-encoding': 'chunked' }, body: Buffer.alloc(MIB) })
    expect(refused.status).toBe(413)
  })

  it('resets the upstream request of a chunked body past the cap', async () => {
    const upstream = await standIn()
    const gateway = await forwardTo(upstream.origin, { maxBodyBytes: 64 * KIB })
    await send(gateway.port, { method: 'POST', headers: { 'transfer-encoding': 'chunked' }, body: Buffer.alloc(MIB) })
    await waitUntil(() => upstream.requests[0]?.aborted)
    expect(upstream.requests[0]?.digest).toBeNull()
  })

  it('answers 504 when an upstream ignores Expect and waits for the body', async () => {
    const upstream = await standIn(() => undefined, { continue: false })
    const gateway = await forwardTo(upstream.origin, { answerTimeoutMs: ANSWER_TIMEOUT_MS })
    const answer = send(gateway.port, { method: 'POST', headers: { 'content-length': '4' }, body: Buffer.from('body') })
    await waitUntil(() => upstream.requests.length === 1)
    gateway.clock.advance(ANSWER_TIMEOUT_MS)
    expect((await answer).status).toBe(504)
  })
})
