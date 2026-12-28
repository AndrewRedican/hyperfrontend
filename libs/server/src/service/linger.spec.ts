import type { Socket } from 'node:net'
import type { Gateway, RawClient } from '../forward/__test-utils__/gateway'
import type { Step } from './contract'
import { afterEach } from 'node:test'
import { createDeferred, describe, expect, it, waitFor, waitUntil } from '@hyperfrontend/testing'
import { endAll, openRaw, startGateway } from '../forward/__test-utils__/gateway'
import { httpError } from './http-error'

afterEach(endAll)

const KIB = 1024
const MIB = 1024 * KIB
const LINGER_MS = 5000
const UPLOAD = 8 * MIB

/** A client that uploads in the background. */
interface Uploading {
  /** The raw client. */
  readonly client: RawClient
  /** Writes the rest of the body, then resolves. */
  finish(): Promise<void>
  /** Writes the rest of the body but its last KiB, then resolves. */
  finishShort(): Promise<void>
  /** Stops writing after the chunk in flight. */
  stop(): void
}

/**
 * Builds a step that records what it ran and reads at most 64 KiB of the body, so a larger one is refused with 413 mid-upload.
 *
 * @param seen - Where each request's path goes.
 * @returns The step.
 */
const capped =
  (seen: string[] = []): Step =>
  async (request) => {
    seen.push(request.path)
    await request.body.bytes(64 * KIB)
    return { status: 200, headers: {}, body: null }
  }

/**
 * Writes one chunk and waits until the socket took it.
 *
 * @param socket - The client's socket.
 * @param chunk - What to write.
 * @returns A promise for `true` once written, `false` when the socket failed.
 */
const writeChunk = (socket: Socket, chunk: Buffer): Promise<boolean> => {
  const written = createDeferred<boolean>()
  socket.write(chunk, (error) => written.resolve(error === undefined || error === null))
  return written.promise
}

/**
 * Opens a client that sends a head declaring 8 MiB and starts writing the body in 64 KiB chunks, in the background, until stopped.
 *
 * @param port - The service's port.
 * @param extraHead - Further header lines, each ending in CRLF.
 * @returns The uploading client.
 */
const startUpload = async (port: number, extraHead = ''): Promise<Uploading> => {
  const client = await openRaw(port, `POST /upload HTTP/1.1\r\nHost: a.example\r\nContent-Length: ${UPLOAD}\r\n${extraHead}\r\n`)
  let sent = 0
  let stopped = false
  const chunk = Buffer.alloc(64 * KIB, 1)
  const writeUntil = async (limit: number): Promise<void> => {
    while (!stopped && sent < limit && !client.closed()) {
      sent += chunk.length
      if (!(await writeChunk(client.socket, chunk))) {
        return
      }
    }
  }
  void writeUntil(UPLOAD / 2)
  return {
    client,
    finish: () => {
      stopped = false
      return writeUntil(UPLOAD)
    },
    finishShort: async () => {
      stopped = false
      await writeUntil(UPLOAD - chunk.length)
      await writeChunk(client.socket, chunk.subarray(KIB))
    },
    stop: () => {
      stopped = true
    },
  }
}

/**
 * Waits until a client has received a whole 413 rendered by the kernel.
 *
 * @param client - The raw client.
 * @returns A promise that resolves once the answer's body has arrived.
 */
const answered = async (client: RawClient): Promise<void> => {
  await waitUntil(() => /^HTTP\/1\.1 413 [\s\S]*\r\n\r\nPayload Too Large$/.test(client.text()))
}

/**
 * Writes the body's last KiB and a request after it in one write, once the service has read everything before it, so both arrive in one read
 * and the request is parsed before the held end closes the connection.
 *
 * @param gateway - The service.
 * @param client - The uploading client, one KiB short of its body.
 * @returns A promise that resolves once the socket took the write.
 */
const pipelineAfterBody = async (gateway: Gateway, client: RawClient): Promise<void> => {
  await waitUntil(() => gateway.sockets[0]?.bytesRead === client.socket.bytesWritten)
  await writeChunk(client.socket, Buffer.concat([Buffer.alloc(KIB, 1), Buffer.from('GET /second HTTP/1.1\r\nHost: a.example\r\n\r\n')]))
}

describe('the lingering close', () => {
  it('gets a whole early answer to a client that keeps writing, with the clock standing still', async () => {
    const gateway = await startGateway([capped()])
    const { client, stop } = await startUpload(gateway.port)
    await answered(client)
    stop()
    expect(client.text()).toContain('Connection: close')
  })

  it('keeps the connection open after the answer while the client writes', async () => {
    const gateway = await startGateway([capped()])
    const { client, stop } = await startUpload(gateway.port)
    await answered(client)
    await writeChunk(client.socket, Buffer.alloc(KIB))
    stop()
    expect({ ended: client.ended(), holds: gateway.clock.pending().includes(LINGER_MS) }).toEqual({ ended: false, holds: true })
  })

  it('ends the connection with a FIN once the client finishes its upload', async () => {
    const gateway = await startGateway([capped()])
    const { client, finish } = await startUpload(gateway.port)
    await answered(client)
    await finish()
    await waitUntil(() => client.closed())
    expect({ ended: client.ended(), error: client.error() }).toEqual({ ended: true, error: null })
  })

  it('closes the connection when the linger passes with the client still writing', async () => {
    const gateway = await startGateway([capped()])
    const { client } = await startUpload(gateway.port)
    await answered(client)
    gateway.clock.advance(LINGER_MS)
    await waitUntil(() => client.closed())
    expect(client.closed()).toBe(true)
  })

  it('closes a client that falls silent during the hold at the linger', async () => {
    const gateway = await startGateway([capped()])
    const { client, stop } = await startUpload(gateway.port)
    await answered(client)
    stop()
    gateway.clock.advance(LINGER_MS)
    await waitUntil(() => client.closed())
    expect(client.closed()).toBe(true)
  })

  it('reports a client that fell silent during the hold as sent', async () => {
    const gateway = await startGateway([capped()])
    const { client, stop } = await startUpload(gateway.port)
    await answered(client)
    stop()
    gateway.clock.advance(LINGER_MS)
    await waitUntil(() => client.closed())
    expect(gateway.requests().map((event) => [event.status, event.outcome])).toEqual([[413, 'sent']])
  })

  it('ends the connection at once after the answer with a linger of 0', async () => {
    const gateway = await startGateway([capped()], { lingerMs: 0 })
    const { client } = await startUpload(gateway.port)
    await waitUntil(() => client.closed())
    expect(gateway.clock.pending()).not.toContain(LINGER_MS)
  })

  it('reports a client that reads its answer and closes during the hold as sent', async () => {
    const gateway = await startGateway([capped()])
    const { client, stop } = await startUpload(gateway.port)
    await answered(client)
    stop()
    client.socket.destroy()
    await waitFor(() => expect(gateway.requests().map((event) => event.outcome)).toEqual(['sent']))
  })

  it('emits the request event when the answer is out, before the hold ends', async () => {
    const gateway = await startGateway([capped()])
    const { client, stop } = await startUpload(gateway.port)
    await answered(client)
    stop()
    await waitFor(() => expect(gateway.requests().map((event) => [event.status, event.outcome])).toEqual([[413, 'sent']]))
  })

  it('takes the duration at the answer, whatever the hold adds', async () => {
    const gateway = await startGateway([capped()])
    const { client, finish } = await startUpload(gateway.port)
    await answered(client)
    gateway.clock.advance(LINGER_MS - 1)
    await finish()
    await waitUntil(() => client.closed())
    expect(gateway.requests().map((event) => event.durationMs)).toEqual([0])
  })

  it('makes a drain wait for a hold', async () => {
    const gateway = await startGateway([capped()])
    const { client, stop } = await startUpload(gateway.port)
    await answered(client)
    stop()
    void gateway.handle.close()
    // how: a drain that ignored the hold would destroy the server's socket at once, and the client's reset would follow; neither clock bound has passed
    await writeChunk(client.socket, Buffer.alloc(KIB))
    expect({ server: gateway.sockets[0]?.destroyed, client: client.closed() }).toEqual({ server: false, client: false })
  })

  it('cuts a hold at the grace of a drain', async () => {
    const gateway = await startGateway([capped()], { graceMs: 2000 })
    const { client, stop } = await startUpload(gateway.port)
    await answered(client)
    stop()
    const closing = gateway.handle.close()
    gateway.clock.advance(2000)
    await closing
    // why: the close settles on the server's socket, and the client's own close event is a later turn of the loop; a hold the grace did not cut would leave `closing` pending
    await waitUntil(() => client.closed())
    expect(client.closed()).toBe(true)
  })

  it('leaves the event sent with no failure line when the grace cuts a hold', async () => {
    const gateway = await startGateway([capped()], { graceMs: 2000 })
    const { client, stop } = await startUpload(gateway.port)
    await answered(client)
    stop()
    const closing = gateway.handle.close()
    gateway.clock.advance(2000)
    await closing
    expect(gateway.events.map((event) => [event.type, event.type === 'request' ? event.outcome : null])).toEqual([['request', 'sent']])
  })

  it('runs no step for a request pipelined after the body of an early answer', async () => {
    const seen: string[] = []
    const gateway = await startGateway([capped(seen)])
    const { client, finishShort } = await startUpload(gateway.port)
    await answered(client)
    await finishShort()
    await pipelineAfterBody(gateway, client)
    await waitUntil(() => gateway.requests().length === 2)
    expect(seen).toEqual(['/upload'])
  })

  it('marks a request dropped behind a closing answer with connection-closing', async () => {
    const gateway = await startGateway([capped()])
    const { client, finishShort } = await startUpload(gateway.port)
    await answered(client)
    await finishShort()
    await pipelineAfterBody(gateway, client)
    await waitUntil(() => gateway.requests().length === 2)
    expect(gateway.requests().map((event) => [event.path, event.status, event.outcome, event.annotations['failure']])).toEqual([
      ['/upload', 413, 'sent', 'body-too-large'],
      ['/second', 0, 'client-closed', 'connection-closing'],
    ])
  })

  it('ends at once for a client that asked for 100 Continue and was refused before one', async () => {
    const refuse: Step = () => {
      throw httpError(401, 'unauthenticated')
    }
    const gateway = await startGateway([refuse])
    const client = await openRaw(
      gateway.port,
      `POST /upload HTTP/1.1\r\nHost: a.example\r\nContent-Length: ${UPLOAD}\r\nExpect: 100-continue\r\n\r\n`
    )
    await waitUntil(() => client.closed())
    expect(gateway.clock.pending()).not.toContain(LINGER_MS)
  })

  it('gets an early answer without body bytes to the client at once', async () => {
    const early: Step = () => ({ status: 204, headers: {}, body: null })
    const gateway = await startGateway([early])
    const { client, stop } = await startUpload(gateway.port)
    await waitUntil(() => client.text().startsWith('HTTP/1.1 204 '))
    stop()
    expect(gateway.requests().map((event) => [event.status, event.outcome])).toEqual([[204, 'sent']])
  })
})
