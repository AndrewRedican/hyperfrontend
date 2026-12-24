/* lint-disable workspace/lib-require-jsdoc-example */
import type { AddressInfo, Socket } from 'node:net'
import { createServer } from 'node:net'
import { createPromise } from '@hyperfrontend/immutable-api-utils/built-in-copy/promise'
import { track } from './gateway'

/** A stand-in upstream on `node:net` that writes scripted bytes, for heads Node's server would never write. */
export interface RawUpstream {
  /** Its origin, `http://127.0.0.1:<port>`. */
  readonly origin: string
  /** Everything each connection received, as text, one character per byte. */
  readonly received: string[]
  /** Stops it, destroying every connection. */
  close(): Promise<void>
}

/**
 * Starts a raw upstream that answers each connection once its first request head has arrived; it is closed after the spec.
 *
 * @param answer - What it does with the socket once the head is in; it writes the answer and may end or destroy the socket.
 * @returns The running stand-in.
 */
export function rawUpstream(answer: (socket: Socket) => void): Promise<RawUpstream> {
  const received: string[] = []
  const sockets: Socket[] = []
  const server = createServer((socket) => {
    const index = received.push('') - 1
    sockets.push(socket)
    let answered = false
    socket.on('error', () => undefined)
    socket.on('data', (chunk: Buffer) => {
      received[index] += chunk.toString('latin1')
      if (!answered && (received[index] as string).includes('\r\n\r\n')) {
        answered = true
        answer(socket)
      }
    })
  })
  return createPromise((resolve) => {
    server.listen(0, '127.0.0.1', () => {
      const { port } = server.address() as AddressInfo
      const close = (): Promise<void> =>
        createPromise<void>((done) => {
          sockets.forEach((socket) => socket.destroy())
          server.close(() => done())
        })
      track(close)
      resolve({ origin: `http://127.0.0.1:${port}`, received, close })
    })
  })
}
