import type { AddressInfo, Socket } from 'node:net'
import type { Gateway, Reply } from './__test-utils__/gateway'
import type { Answer, StandIn } from './__test-utils__/upstream'
import { createServer } from 'node:net'
import { afterEach } from 'node:test'
import { createDeferred, describe, expect, it, waitUntil } from '@hyperfrontend/testing'
import { handClock } from '../service/__test-utils__/hand-clock'
import { endAll, forwardTo, openRaw, send, startGateway, track } from './__test-utils__/gateway'
import { rawUpstream } from './__test-utils__/raw-upstream'
import { failingTransport } from './__test-utils__/scripted-transport'
import { standIn } from './__test-utils__/upstream'
import { createForward, forward } from './forward'

afterEach(endAll)

const KIB = 1024
const MIB = 1024 * KIB
const ANSWER_TIMEOUT_MS = 1000
const UPLOAD = Buffer.alloc(8 * MIB, 3)

// note: An answer bound no kernel bound uses, so a pending timer of this delay can only be the forward's.
const UNUSED_ANSWER_TIMEOUT_MS = 4321

/** A gateway whose forward ran after its client had left, and what the forward would have reached. */
interface AfterLeaving {
  /** The gateway. */
  readonly gateway: Gateway
  /** The delays of the timers pending on the gateway's clock just after the forward step was called. */
  readonly pendingAtCall: readonly number[]
  /** The upstream the forward points at. */
  readonly upstream: StandIn
}

// note: An upstream that refuses mid-body as kernel 0.8.0 did: an answer that closes, then the socket destroyed at once with the body still arriving.
const closeLikeKernel08: Answer = ({ req, res }) => {
  let seen = 0
  req.on('data', (chunk: Buffer) => {
    seen += chunk.length
    if (seen >= 64 * KIB && !res.headersSent) {
      res.writeHead(413, { connection: 'close', 'content-length': '17' })
      res.end('Payload Too Large', () => req.socket.destroy())
    }
  })
}

/**
 * Sends one request and reads the status, or 0 when the connection failed first.
 *
 * @param gateway - The gateway the request is sent to.
 * @param sending - What to send.
 * @returns The status, or 0.
 */
const statusOf = (gateway: Gateway, sending: Parameters<typeof send>[1] = {}): Promise<number> =>
  send(gateway.port, sending).then(
    (answer: Reply) => answer.status,
    () => 0
  )

/**
 * Waits for the gateway's one request event and reads its annotations.
 *
 * @param gateway - The gateway whose request is awaited.
 * @returns What the steps annotated on that request.
 */
const annotationsOf = async (gateway: Gateway): Promise<Readonly<Record<string, unknown>>> =>
  (await waitUntil(() => gateway.requests()[0])).annotations

/**
 * Starts a raw upstream that answers with the given bytes and closes, and a gateway in front of it.
 *
 * @param head - What the upstream writes.
 * @returns The gateway.
 */
const behindRaw = async (head: string | Buffer): Promise<Gateway> => {
  const upstream = await rawUpstream((socket: Socket) => socket.end(head))
  return forwardTo(upstream.origin)
}

/**
 * Starts a kernel service of this release that reads at most 64 KiB of a body, and a gateway in front of it.
 *
 * @returns The gateway and the upstream service.
 */
const behindKernel = async (): Promise<readonly [Gateway, Gateway]> => {
  const upstream = await startGateway([
    async (request) => {
      await request.body.bytes(64 * KIB)
      return { status: 200, headers: {}, body: null }
    },
  ])
  return [await forwardTo(`http://127.0.0.1:${upstream.port}`, { maxBodyBytes: 16 * MIB }), upstream]
}

/**
 * Starts a plain TCP server that answers whatever it is sent with an HTTP head and closes, so a TLS handshake with it fails after the
 * connection was made; it is closed after the spec.
 *
 * @returns A promise for its `https` origin.
 */
const notTls = (): Promise<string> => {
  const server = createServer((socket) => {
    socket.on('error', () => undefined)
    socket.once('data', () => socket.end('HTTP/1.1 400 Bad Request\r\n\r\n'))
  })
  track(() => new Promise<void>((done) => server.close(() => done())))
  return new Promise((resolve) => {
    server.listen(0, '127.0.0.1', () => resolve(`https://127.0.0.1:${(server.address() as AddressInfo).port}`))
  })
}

/**
 * Starts a gateway whose first step waits until its client has left before it calls the forward, and runs one `DELETE` through it.
 *
 * @returns A promise that resolves once the forward has settled.
 */
const forwardAfterLeaving = async (): Promise<AfterLeaving> => {
  const upstream = await standIn()
  const clock = handClock()
  const started = createDeferred<void>()
  const gate = createDeferred<void>()
  const settled = createDeferred<void>()
  let pendingAtCall: readonly number[] = []
  const gateway = await startGateway(
    [
      async (_request, _context, next) => {
        started.resolve()
        await gate.promise
        const answer = next()
        pendingAtCall = clock.pending()
        try {
          return await answer
        } finally {
          settled.resolve()
        }
      },
      forward({ origin: upstream.origin, name: 'api', answerTimeoutMs: UNUSED_ANSWER_TIMEOUT_MS }, { clock }),
    ],
    {},
    clock
  )
  const client = await openRaw(gateway.port, 'DELETE /thing HTTP/1.1\r\nHost: a.example\r\n\r\n')
  await started.promise
  client.socket.destroy()
  await waitUntil(() => gateway.requests()[0])
  gate.resolve()
  await settled.promise
  return { gateway, pendingAtCall, upstream }
}

/** A gateway whose forward ran after an earlier step read the body, and what came of one upload through it. */
interface AfterRead {
  /** The gateway. */
  readonly gateway: Gateway
  /** The upstream the forward points at. */
  readonly upstream: StandIn
  /** What the client received. */
  readonly answer: Reply
  /** The delays of the timers pending on the gateway's clock just after the forward step was called. */
  readonly pendingAtCall: readonly number[]
}

/**
 * Starts a gateway whose first step reads the body before it calls the forward, in front of a stand-in, and sends it one upload.
 *
 * @param upstream - The stand-in the forward points at.
 * @returns A promise for the gateway, the stand-in, the client's answer and the timers pending at the forward's call.
 */
const forwardAfterRead = async (upstream: StandIn): Promise<AfterRead> => {
  const clock = handClock()
  let pendingAtCall: readonly number[] = []
  const gateway = await startGateway(
    [
      async (request, _context, next) => {
        await request.body.bytes()
        const answer = next()
        pendingAtCall = clock.pending()
        return answer
      },
      forward({ origin: upstream.origin, name: 'api', answerTimeoutMs: UNUSED_ANSWER_TIMEOUT_MS }, { clock }),
    ],
    {},
    clock
  )
  const answer = await send(gateway.port, { method: 'POST', body: Buffer.from('hello') })
  return { gateway, upstream, answer, pendingAtCall }
}

// note: An upstream that refuses at once, before any 100 Continue, whatever the request.
const refuseAtOnce: Answer = ({ res }) => void res.writeHead(401, { 'content-length': '0' }).end()

describe('forward failures', () => {
  it('answers 500 body-already-read after a step that read the body', async () => {
    const { gateway, answer } = await forwardAfterRead(await standIn())
    expect({ status: answer.status, failure: (await annotationsOf(gateway))['failure'] }).toEqual({
      status: 500,
      failure: 'body-already-read',
    })
  })

  it('dials nothing for a body an earlier step read', async () => {
    const { upstream } = await forwardAfterRead(await standIn())
    expect(upstream.sockets.length).toBe(0)
  })

  it('answers 500 for a body an earlier step read even when the upstream would refuse first', async () => {
    const { answer } = await forwardAfterRead(await standIn(refuseAtOnce, { continue: false }))
    expect(answer.status).toBe(500)
  })

  it('holds no answer timer for a body an earlier step read', async () => {
    const { pendingAtCall } = await forwardAfterRead(await standIn())
    expect(pendingAtCall).not.toContain(UNUSED_ANSWER_TIMEOUT_MS)
  })

  it('answers 500 body-already-read for a body a step read while the forward waited for the upstream', async () => {
    const upstream = await standIn()
    const clock = handClock()
    const gateway = await startGateway(
      [
        async (request, _context, next) => {
          const answer = next()
          await request.body.bytes()
          return answer
        },
        forward({ origin: upstream.origin, name: 'api' }, { clock }),
      ],
      {},
      clock
    )
    await send(gateway.port, { method: 'POST', body: Buffer.from('hello') })
    expect((await annotationsOf(gateway))['failure']).toBe('body-already-read')
  })

  it('dials nothing for a client that left before the step ran', async () => {
    const { upstream } = await forwardAfterLeaving()
    expect(upstream.sockets.length).toBe(0)
  })

  it('holds no answer timer for a client that left before the step ran', async () => {
    const { pendingAtCall } = await forwardAfterLeaving()
    expect(pendingAtCall).not.toContain(UNUSED_ANSWER_TIMEOUT_MS)
  })

  it('leaves the event of a client that left before the step ran client-closed', async () => {
    const { gateway } = await forwardAfterLeaving()
    expect(gateway.requests().map((event) => event.outcome)).toEqual(['client-closed'])
  })

  it('answers 502 unreachable for a TLS handshake that fails after the connection was made', async () => {
    const gateway = await forwardTo(await notTls())
    await statusOf(gateway)
    expect((await annotationsOf(gateway))['failure']).toBe('upstream-unreachable')
  })

  it('answers 502 unreachable for a closed port, with the network error', async () => {
    const upstream = await standIn()
    await upstream.close()
    const gateway = await forwardTo(upstream.origin)
    await statusOf(gateway)
    expect(await annotationsOf(gateway)).toEqual(
      expect.objectContaining({ failure: 'upstream-unreachable', 'upstream-error': 'ECONNREFUSED' })
    )
  })

  it('names an upstream error without a code unknown', async () => {
    const clock = handClock()
    const gateway = await startGateway(
      [createForward({ origin: 'http://127.0.0.1:1', name: 'api' }, { clock }, failingTransport())],
      {},
      clock
    )
    await statusOf(gateway)
    expect((await annotationsOf(gateway))['upstream-error']).toBe('unknown')
  })

  it('answers 504 when an upstream holds the request past the answer bound', async () => {
    const upstream = await standIn(() => undefined)
    const gateway = await forwardTo(upstream.origin, { answerTimeoutMs: ANSWER_TIMEOUT_MS })
    const answer = statusOf(gateway)
    await waitUntil(() => upstream.requests.length === 1)
    gateway.clock.advance(ANSWER_TIMEOUT_MS)
    expect(await answer).toBe(504)
  })

  it('closes the connection of an upstream that held the request past the answer bound', async () => {
    const upstream = await standIn(() => undefined)
    const gateway = await forwardTo(upstream.origin, { answerTimeoutMs: ANSWER_TIMEOUT_MS })
    void statusOf(gateway)
    await waitUntil(() => upstream.requests.length === 1)
    gateway.clock.advance(ANSWER_TIMEOUT_MS)
    await waitUntil(() => upstream.closed.length === 1)
    expect(upstream.closed.length).toBe(1)
  })

  it('leaves no answer timer behind an answer that came in time', async () => {
    const upstream = await standIn()
    const gateway = await forwardTo(upstream.origin, { answerTimeoutMs: 4321 })
    await send(gateway.port)
    expect(gateway.clock.pending()).not.toContain(4321)
  })

  it('answers 502 closed for an upstream that destroys its socket after the request head', async () => {
    const upstream = await rawUpstream((socket: Socket) => socket.destroy())
    const gateway = await forwardTo(upstream.origin)
    await statusOf(gateway)
    expect((await annotationsOf(gateway))['failure']).toBe('upstream-closed')
  })

  it('answers 502 closed for an upstream that sends a head and dies before a body byte', async () => {
    const upstream = await rawUpstream((socket: Socket) => {
      socket.write('HTTP/1.1 200 OK\r\nContent-Length: 10\r\n\r\n', () => socket.destroy())
    })
    const gateway = await forwardTo(upstream.origin)
    expect(await statusOf(gateway)).toBe(502)
  })

  it('cuts the client of an upstream that dies mid-body', async () => {
    const gateway = await behindRaw(
      Buffer.concat([Buffer.from(`HTTP/1.1 200 OK\r\nContent-Length: ${MIB}\r\n\r\n`), Buffer.alloc(64 * KIB)])
    )
    expect(await statusOf(gateway)).toBe(0)
  })

  it('reports an upstream that dies mid-body as a cut write', async () => {
    const gateway = await behindRaw(
      Buffer.concat([Buffer.from(`HTTP/1.1 200 OK\r\nContent-Length: ${MIB}\r\n\r\n`), Buffer.alloc(64 * KIB)])
    )
    await statusOf(gateway)
    const event = await waitUntil(() => gateway.requests()[0])
    expect([event.outcome, event.annotations['upstream-end']]).toEqual(['write-failed', 'cut'])
  })

  it('passes a refusal an upstream makes before it claims the body', async () => {
    const upstream = await standIn(({ res }) => void res.writeHead(413, { 'content-length': '0' }).end(), { continue: false })
    const gateway = await forwardTo(upstream.origin, { idleCloseMs: 3000 })
    expect(await statusOf(gateway, { method: 'POST', headers: { 'content-length': '4' }, body: Buffer.from('body') })).toBe(413)
  })

  it('destroys the upstream request of a refusal before the claim, never pooling it', async () => {
    const upstream = await standIn(({ res }) => void res.writeHead(413, { 'content-length': '0' }).end(), { continue: false })
    const gateway = await forwardTo(upstream.origin, { idleCloseMs: 3000 })
    await statusOf(gateway, { method: 'POST', headers: { 'content-length': '4' }, body: Buffer.from('body') })
    await waitUntil(() => upstream.closed.length === 1)
    expect(gateway.clock.pending()).not.toContain(3000)
  })

  it('passes a mid-body refusal of an upstream that resets, or answers 502', async () => {
    const upstream = await standIn(closeLikeKernel08)
    const gateway = await forwardTo(upstream.origin, { maxBodyBytes: 16 * MIB })
    const status = await statusOf(gateway, { method: 'POST', headers: { 'transfer-encoding': 'chunked' }, body: UPLOAD })
    const annotations = await annotationsOf(gateway)
    expect(
      (status === 413 && annotations['upstream-early'] === true) || (status === 502 && typeof annotations['upstream-error'] === 'string')
    ).toBe(true)
  })

  it('passes a mid-body refusal of a kernel upstream of this release', async () => {
    const [gateway] = await behindKernel()
    expect(await statusOf(gateway, { method: 'POST', headers: { 'transfer-encoding': 'chunked' }, body: UPLOAD })).toBe(413)
  })

  it('closes the client connection after a mid-body refusal', async () => {
    const [gateway] = await behindKernel()
    const answer = await send(gateway.port, { method: 'POST', headers: { 'transfer-encoding': 'chunked' }, body: UPLOAD })
    expect(answer.headers.connection).toBe('close')
  })

  it('destroys the upstream request once a mid-body refusal has ended', async () => {
    const [gateway, upstream] = await behindKernel()
    await statusOf(gateway, { method: 'POST', headers: { 'transfer-encoding': 'chunked' }, body: UPLOAD })
    await waitUntil(() => upstream.sockets[0]?.destroyed)
    expect(upstream.sockets[0]?.destroyed).toBe(true)
  })

  it('annotates a mid-body refusal as early', async () => {
    const [gateway] = await behindKernel()
    await statusOf(gateway, { method: 'POST', headers: { 'transfer-encoding': 'chunked' }, body: UPLOAD })
    expect((await annotationsOf(gateway))['upstream-early']).toBe(true)
  })

  it('answers a 101 with 502 invalid without waiting for the answer bound', async () => {
    const gateway = await behindRaw('HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: upgrade\r\n\r\n')
    await statusOf(gateway)
    expect((await annotationsOf(gateway))['failure']).toBe('upstream-invalid')
  })

  it.each([
    ['both framings', 'HTTP/1.1 200 OK\r\nContent-Length: 2\r\nTransfer-Encoding: chunked\r\n\r\n2\r\nok\r\n0\r\n\r\n'],
    ['a status of 099', 'HTTP/1.1 099 Odd\r\nContent-Length: 0\r\n\r\n'],
    ['a status of 999', 'HTTP/1.1 999 Odd\r\nContent-Length: 0\r\n\r\n'],
    ['a control character in a value', 'HTTP/1.1 200 OK\r\nX-Note: a\x01b\r\nContent-Length: 0\r\n\r\n'],
    ['a head of 20 KiB', `HTTP/1.1 200 OK\r\nX-Note: ${'a'.repeat(20 * KIB)}\r\nContent-Length: 0\r\n\r\n`],
    ['a 101 without Upgrade', 'HTTP/1.1 101 Switching Protocols\r\nContent-Length: 0\r\n\r\n'],
  ])('answers %s with 502 invalid', async (_label, head) => {
    const gateway = await behindRaw(head)
    await statusOf(gateway)
    expect((await annotationsOf(gateway))['failure']).toBe('upstream-invalid')
  })

  it('closes the upstream connection of a client that leaves mid-download', async () => {
    const upstream = await standIn(({ res }) => {
      res.writeHead(200, { 'content-length': `${MIB}` })
      res.write(Buffer.alloc(64 * KIB))
    })
    const gateway = await forwardTo(upstream.origin)
    const leaving = send(gateway.port).catch(() => undefined)
    await waitUntil(() => gateway.requests().length === 0 && gateway.sockets.length === 1 && upstream.requests.length === 1)
    gateway.sockets[0]?.destroy()
    await leaving
    await waitUntil(() => upstream.closed.length === 1)
    expect(upstream.closed.length).toBe(1)
  })

  it('completes a forward in flight inside the grace of a drain', async () => {
    let release = (): void => undefined
    const upstream = await standIn(({ res }) => {
      release = () => void res.writeHead(200, { 'content-length': '2' }).end('ok')
    })
    const gateway = await forwardTo(upstream.origin)
    const answer = statusOf(gateway)
    await waitUntil(() => upstream.requests.length === 1)
    const closing = gateway.handle.close()
    release()
    await closing
    expect(await answer).toBe(200)
  })
})
