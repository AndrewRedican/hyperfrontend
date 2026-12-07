import type { ClientRequest, IncomingMessage } from 'node:http'
import { request } from 'node:http'
import { createPromise } from '@hyperfrontend/immutable-api-utils/built-in-copy/promise'
import { createURL } from '@hyperfrontend/immutable-api-utils/built-in-copy/url'

/** What an upload sent by hand was answered. */
export interface RawAnswer {
  /** The status. */
  readonly status: number
  /** The body, as text. */
  readonly body: string
  /** The headers. */
  readonly headers: IncomingMessage['headers']
}

/** An upload a spec sends by hand: its head at once, its body as the spec writes it. */
export interface RawUpload {
  /** The request, for writing the body, ending it or cutting it. */
  readonly request: ClientRequest
  /** The answer, once it arrives; a reset of the connection resolves with status 0. */
  readonly answer: Promise<RawAnswer>
}

/**
 * Sends the head of an upload at once and leaves its body to the spec, so it can hold, cut or never send one.
 *
 * @param origin - The service's address.
 * @param path - The path of the publish.
 * @param headers - The request's headers, the length or the chunked framing among them.
 * @returns The request and its answer.
 */
export function rawUpload(origin: string, path: string, headers: Readonly<Record<string, string>>): RawUpload {
  const url = createURL(origin)
  const sent = request({ host: url.hostname, port: url.port, method: 'PUT', path, headers })
  const answer = createPromise<RawAnswer>((resolve) => {
    sent.on('response', (response) => {
      const chunks: Buffer[] = []
      response.on('data', (chunk: Buffer) => chunks.push(chunk))
      response.on('end', () =>
        resolve({ status: response.statusCode ?? 0, body: Buffer.concat(chunks).toString('utf8'), headers: response.headers })
      )
    })
    sent.on('error', () => resolve({ status: 0, body: '', headers: {} }))
  })
  sent.flushHeaders()
  return { request: sent, answer }
}
