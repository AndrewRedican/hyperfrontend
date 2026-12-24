import type { Readable } from 'node:stream'
import type { ServiceHandle, Step } from '@hyperfrontend/server'
import { jsonResponse, startService } from '@hyperfrontend/server'

/** A stand-in for a service behind the gateway, listening on the loopback interface. */
export interface StandIn {
  /** Where it answers. */
  readonly origin: string
  /** Stops it. */
  close(): Promise<void>
}

/** What a stand-in says it received: enough of the request to tell what the gateway made of it. */
export interface Received {
  /** The stand-in's name. */
  readonly upstream: string
  /** The method. */
  readonly method: string
  /** The target, path and query, as it arrived. */
  readonly target: string
  /** The `Host` it was sent with. */
  readonly host: string | null
  /** The `X-Forwarded-For` it was sent with. */
  readonly forwardedFor: string | null
  /** The gateway's key, as it arrived under the gateway's header. */
  readonly key: string | null
  /** How many body bytes arrived. */
  readonly bytes: number
}

/** The badge a stand-in draws, byte for byte, with the headers a service sends beside one. */
export const BADGE = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="80" height="20"><text>passing</text></svg>')

/**
 * Counts the bytes of a body as they arrive.
 *
 * @param body - The body's stream.
 * @returns How many bytes it held.
 */
async function countBytes(body: Readable): Promise<number> {
  let bytes = 0
  for await (const chunk of body) bytes += (chunk as Buffer).length
  return bytes
}

/**
 * Builds the one step of a stand-in: an early 401 for `/early` without reading the body, a 404 for `/.env` as a service's own tripwire answers
 * it, the badge for `/badge.svg`, and for anything else what it received, after reading the whole body.
 *
 * @param name - The stand-in's name, in every answer.
 * @returns The step.
 */
function answer(name: string): Step {
  return async (request) => {
    if (request.path === '/early') return { status: 401, headers: { 'Www-Authenticate': 'Bearer' }, body: null }
    if (request.path === '/.env') return { status: 404, headers: {}, body: null }
    if (request.path === '/badge.svg') {
      return {
        status: 200,
        headers: { 'Content-Type': 'image/svg+xml', 'Cache-Control': 'public, max-age=300', ETag: '"b1"' },
        body: BADGE,
      }
    }
    const received: Received = {
      upstream: name,
      method: request.method,
      target: request.url,
      host: request.headers.host ?? null,
      forwardedFor: (request.headers['x-forwarded-for'] as string | undefined) ?? null,
      key: (request.headers['x-gateway-key'] as string | undefined) ?? null,
      bytes: await countBytes(request.body.stream(Infinity)),
    }
    return jsonResponse(200, received)
  }
}

/**
 * Starts a stand-in for a service behind the gateway: a kernel service, as the real ones are, on a free port of the loopback interface.
 *
 * @param name - Its name, in every answer.
 * @returns Where it answers, and how it is stopped.
 */
export async function standIn(name: string): Promise<StandIn> {
  const handle: ServiceHandle = await startService({ port: 0, host: '127.0.0.1', steps: [answer(name)] })
  return { origin: `http://127.0.0.1:${handle.port}`, close: () => handle.close() }
}
