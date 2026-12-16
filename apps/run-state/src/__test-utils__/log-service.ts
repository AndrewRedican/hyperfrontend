import type { AddressInfo } from 'node:net'
import { once } from 'node:events'
import { createServer } from 'node:http'
import { parse } from '@hyperfrontend/immutable-api-utils/built-in-copy/json'

/** The service's key at the stand-in log service. */
export const LOGS_KEY = 'a-key-of-this-service-of-32-characters-0'

/** One line of a batch, as much of it as the stand-in reads. */
interface SentLine {
  /** The text. */
  readonly line: string
}

/** A batch, as much of it as the stand-in reads. */
interface Batch {
  /** The lines. */
  readonly lines: readonly SentLine[]
}

/** What a log service was sent. */
export interface Shipped {
  /** The key each call carried. */
  readonly keys: readonly (string | string[] | undefined)[]
  /** Every line, in the order it arrived. */
  readonly lines: readonly string[]
}

/**
 * Gives work the origin of a stand-in log service on the loopback interface, and answers what the stand-in was sent meanwhile.
 *
 * @param work - What runs while it listens, handed its origin.
 * @param status - What it answers every call with: 204 takes the lines, 401 refuses the key.
 * @returns The keys and the lines it was sent.
 */
export async function whileLogging(work: (origin: string) => Promise<unknown>, status = 204): Promise<Shipped> {
  const keys: (string | string[] | undefined)[] = []
  const lines: string[] = []
  const server = createServer(async (request, response) => {
    const chunks: Buffer[] = []
    for await (const chunk of request) chunks.push(chunk as Buffer)
    keys.push(request.headers['x-api-key'])
    lines.push(...(parse(Buffer.concat(chunks).toString()) as Batch).lines.map(({ line }) => line))
    response.writeHead(status).end()
  }).listen(0, '127.0.0.1')
  try {
    await once(server, 'listening')
    await work(`http://127.0.0.1:${(server.address() as AddressInfo).port}`)
  } finally {
    server.closeAllConnections()
    server.close()
  }
  return { keys, lines }
}
