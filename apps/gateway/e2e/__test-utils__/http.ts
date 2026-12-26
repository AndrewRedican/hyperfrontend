import type { IncomingHttpHeaders } from 'node:http'
import { request } from 'node:http'
import { createPromise } from '@hyperfrontend/immutable-api-utils/built-in-copy/promise'
import { createURL } from '@hyperfrontend/immutable-api-utils/built-in-copy/url'

/** A request the suite sends. */
export interface Sent {
  /** The method; GET when omitted. */
  readonly method?: string
  /** The `Host` it names; the origin's when omitted. */
  readonly host?: string
  /** The body; none when omitted. */
  readonly body?: Buffer
  /** The `X-Forwarded-For` it carries, as a proxy in front would write it; none when omitted. */
  readonly forwardedFor?: string
  /** The `X-Api-Key` it carries, as a writer with the service's key sends it; none when omitted. */
  readonly apiKey?: string
  /** The `X-Gateway-Key` it carries, as the gateway itself sends it to a service; none when omitted. */
  readonly gatewayKey?: string
}

/** What came back. */
export interface Answer {
  /** The status. */
  readonly status: number
  /** The headers. */
  readonly headers: IncomingHttpHeaders
  /** The body as it arrived. */
  readonly body: Buffer
}

/**
 * Sends one request over plain HTTP on a connection of its own, naming whatever host it is told to, which `fetch` would not.
 *
 * @param origin - Where the request goes.
 * @param target - The path and query.
 * @param sent - The method, the host, the body, the forwarded entries and the keys.
 * @returns What came back.
 */
export function send(origin: string, target: string, sent: Sent = {}): Promise<Answer> {
  const { hostname, port } = createURL(origin)
  return createPromise<Answer>((resolve, reject) => {
    const outgoing = request(
      {
        host: hostname,
        port,
        path: target,
        method: sent.method ?? 'GET',
        agent: false,
        headers: {
          host: sent.host ?? `${hostname}:${port}`,
          ...(sent.body === undefined ? {} : { 'content-length': `${sent.body.length}` }),
          ...(sent.forwardedFor === undefined ? {} : { 'x-forwarded-for': sent.forwardedFor }),
          ...(sent.apiKey === undefined ? {} : { 'x-api-key': sent.apiKey }),
          ...(sent.gatewayKey === undefined ? {} : { 'x-gateway-key': sent.gatewayKey }),
        },
      },
      (response) => {
        const chunks: Buffer[] = []
        response.on('data', (chunk: Buffer) => chunks.push(chunk))
        response.on('end', () => resolve({ status: response.statusCode as number, headers: response.headers, body: Buffer.concat(chunks) }))
        response.on('error', reject)
      }
    )
    outgoing.on('error', reject)
    outgoing.end(sent.body)
  })
}
