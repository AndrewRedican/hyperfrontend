import type { AddressInfo } from 'node:net'
import { createServer } from 'node:http'
import { parse } from '@hyperfrontend/immutable-api-utils/built-in-copy/json'
import { createPromise } from '@hyperfrontend/immutable-api-utils/built-in-copy/promise'

/** A stand-in for the log store on the loopback interface, which takes every batch and keeps what it was sent. */
export interface LogStore {
  /** The origin it listens on. */
  readonly origin: string
  /** Every line taken in, in order. */
  readonly lines: string[]
  /** The method, the path and the key of every call. */
  readonly calls: string[]
  /** Stops listening and ends every connection. */
  close(): Promise<void>
}

/** A batch, as far as the stand-in reads it. */
interface Batch {
  /** The lines. */
  readonly lines: readonly BatchLine[]
}

/** A line of a batch. */
interface BatchLine {
  /** The text. */
  readonly line: string
}

/**
 * Starts a stand-in log store on a port the operating system picks.
 *
 * @returns The store, listening.
 */
export async function logStore(): Promise<LogStore> {
  const lines: string[] = []
  const calls: string[] = []
  const server = createServer((incoming, response) => {
    const chunks: Buffer[] = []
    incoming.on('data', (chunk: Buffer) => chunks.push(chunk))
    incoming.on('end', () => {
      calls.push(`${incoming.method} ${incoming.url} ${String(incoming.headers['x-api-key'])}`)
      lines.push(...(parse(Buffer.concat(chunks).toString('utf8')) as Batch).lines.map(({ line }) => line))
      response.writeHead(204).end()
    })
  })
  await createPromise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  return {
    origin: `http://127.0.0.1:${(server.address() as AddressInfo).port}`,
    lines,
    calls,
    close: () =>
      createPromise<void>((resolve) => {
        server.close(() => resolve())
        server.closeAllConnections()
      }),
  }
}
