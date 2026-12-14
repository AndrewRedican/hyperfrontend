/**
 * The small servers the service suite puts around a Forge: a webhook receiver that fails its first delivery, a relay that
 * caps how fast a clone is read, and the client of the owner's API.
 *
 * @module stand-ins
 */

import type { Server as HttpServer } from 'node:http'
import type { AddressInfo, Server as NetServer, Socket } from 'node:net'
import { createServer as createHttpServer } from 'node:http'
import { connect, createServer as createNetServer } from 'node:net'

/** One delivery as the receiver took it in. */
export interface Delivery {
  /** The `X-Forge-Event` header. */
  readonly event: string | undefined
  /** The `X-Forge-Delivery` header: the delivery's id, the same on every attempt. */
  readonly delivery: string | undefined
  /** The `X-Forge-Signature-256` header. */
  readonly signature: string | undefined
  /** The body, exactly as it was sent. */
  readonly body: string
  /** The status the receiver answered with. */
  readonly answered: number
}

/** A webhook receiver on the loopback interface. */
export interface Receiver {
  /** The origin it listens on. */
  readonly origin: string
  /** Every delivery taken in, in order. */
  readonly deliveries: Delivery[]
  /** Stops listening and ends every connection. */
  close(): Promise<void>
}

/** A relay in front of a Forge. */
export interface Relay {
  /** The origin a client reaches the Forge through. */
  readonly origin: string
  /** How many bytes of answers it has passed to its clients so far. */
  readonly passed: () => number
  /** Stops listening and ends every connection. */
  close(): Promise<void>
}

/** An answer of the owner's API. */
export interface ApiAnswer {
  /** The status. */
  readonly status: number
  /** The body, parsed as JSON; `null` for a body that is none. */
  readonly body: Record<string, unknown> | null
}

/** Calls the owner's API of one Forge with one token. */
export type Api = (method: string, path: string, body?: unknown) => Promise<ApiAnswer>

/**
 * Closes a server with every connection it holds.
 *
 * @param server - The HTTP or TCP listener to close.
 * @param sockets - The connections of a server that does not keep count of its own.
 * @returns When it stopped listening.
 */
function closed(server: HttpServer | NetServer, sockets: ReadonlySet<Socket> = new Set()): Promise<void> {
  return new Promise((resolve) => {
    server.close(() => resolve())
    if ('closeAllConnections' in server) server.closeAllConnections()
    for (const socket of sockets) socket.destroy()
  })
}

/**
 * Starts a webhook receiver that answers 500 to its first delivery and 200 to every later one, and keeps each as it came.
 *
 * @returns The receiver, listening on a port the operating system chose.
 */
export async function receiver(): Promise<Receiver> {
  const deliveries: Delivery[] = []
  const header = (value: string | string[] | undefined): string | undefined => [value ?? []].flat()[0]
  const server = createHttpServer((incoming, response) => {
    const chunks: Buffer[] = []
    incoming.on('data', (chunk: Buffer) => chunks.push(chunk))
    incoming.on('end', () => {
      const answered = deliveries.length === 0 ? 500 : 200
      deliveries.push({
        event: header(incoming.headers['x-forge-event']),
        delivery: header(incoming.headers['x-forge-delivery']),
        signature: header(incoming.headers['x-forge-signature-256']),
        body: Buffer.concat(chunks).toString('utf8'),
        answered,
      })
      response.writeHead(answered).end()
    })
  })
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()))
  return { origin: `http://127.0.0.1:${(server.address() as AddressInfo).port}`, deliveries, close: () => closed(server) }
}

/**
 * Starts a relay that passes a client's bytes to a Forge as they come and the Forge's answer back at a capped rate: after
 * each piece it reads from the Forge it stops reading for as long as that piece is worth at the rate.
 *
 * @param port - The port the Forge listens on, on the loopback interface.
 * @param bytesPerSecond - The most the relay passes back in a second.
 * @returns The relay, listening on a port the operating system chose.
 */
export async function relay(port: number, bytesPerSecond: number): Promise<Relay> {
  const sockets = new Set<Socket>()
  let passed = 0
  const server = createNetServer((client) => {
    const upstream = connect(port, '127.0.0.1')
    for (const socket of [client, upstream]) {
      sockets.add(socket)
      socket.on('error', () => undefined)
      socket.once('close', () => sockets.delete(socket))
    }
    client.pipe(upstream)
    upstream.on('data', (chunk: Buffer) => {
      passed += chunk.length
      client.write(chunk)
      upstream.pause()
      setTimeout(() => upstream.resume(), (chunk.length / bytesPerSecond) * 1000).unref()
    })
    // why: a client that goes away must be seen by the Forge at once, which is what the suite measures
    client.once('close', () => upstream.destroy())
    upstream.once('close', () => client.destroy())
  })
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()))
  return {
    origin: `http://127.0.0.1:${(server.address() as AddressInfo).port}`,
    passed: () => passed,
    close: () => closed(server, sockets),
  }
}

/**
 * Builds the client of a Forge's owner API.
 *
 * @param origin - The Forge's origin.
 * @param token - An owner's token with the `admin` scope, sent as a Bearer credential.
 * @returns A function that sends one request and answers its status and its JSON body.
 */
export function ownerApi(origin: string, token: string): Api {
  return async (method, path, body) => {
    const response = await fetch(`${origin}/-/api/v0${path}`, {
      method,
      headers: { authorization: `Bearer ${token}`, ...(body === undefined ? {} : { 'content-type': 'application/json' }) },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    })
    const text = await response.text()
    return { status: response.status, body: text === '' ? null : (JSON.parse(text) as Record<string, unknown>) }
  }
}
