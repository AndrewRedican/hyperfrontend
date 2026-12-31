import type { IncomingMessage, Server, ServerResponse } from 'node:http'
import type { Duplex } from 'node:stream'
import { createReadStream, existsSync, readFileSync, statSync } from 'node:fs'
import { request } from 'node:http'
import { connect } from 'node:net'
import { join } from 'node:path'
import { pipeline } from 'node:stream'
import { createError } from '@hyperfrontend/immutable-api-utils/built-in-copy/error'
import { entries } from '@hyperfrontend/immutable-api-utils/built-in-copy/object'
import { createPromise } from '@hyperfrontend/immutable-api-utils/built-in-copy/promise'
import { createUint8Array } from '@hyperfrontend/immutable-api-utils/built-in-copy/typed-arrays'
import { logger } from '@hyperfrontend/logging'
import { edgeHeadersFor, parseEdgeRules } from '../src/lib/site-preview/edge-rules'
import { byteRange, contentTypeOf, exportAnswer } from '../src/lib/site-preview/export-files'
import { relayAddress } from '../src/lib/site-preview/relay-address'

/** The interface every port of a review listens on, so nothing beyond this machine reaches one. */
export const LOOPBACK = '127.0.0.1'

/** What an answer keeps on its way back. A demo's own headers say who may frame it, which is the deployed site alone, so they stay behind. */
const KEPT_HEADERS = ['content-type', 'cache-control', 'etag', 'last-modified', 'location', 'retry-after']

/** What a request passes on beyond its method: what it accepts, the type of what it sends, and its validator. */
const PASSED_HEADERS = ['accept', 'content-type', 'if-none-match']

/** The most a request may send a service on this machine; a review's submissions are a form's worth. */
const MAX_BODY_BYTES = 1024 * 1024

/**
 * End an answer that cannot be given whole, and only that answer. While nothing is sent the browser gets a 502 that says why; once
 * the answer has begun, its connection is cut, so the browser sees that it failed rather than taking the part it got for the whole.
 *
 * @param answer - The response being written
 * @param reason - What the 502 says while nothing is sent yet
 */
export function abandon(answer: ServerResponse, reason: string): void {
  if (answer.headersSent || answer.destroyed) answer.destroy()
  else answer.writeHead(502, { 'content-type': 'text/plain; charset=utf-8' }).end(reason)
}

/**
 * Say in the review's output why the answer for a path broke off after it began, where the cause is otherwise lost with the
 * connection. Only the first cause is said: what follows it is its consequence.
 *
 * @param path - The path asked for
 * @returns The reporter for that answer
 */
export function breakReporter(path: string): (error: Error) => void {
  let said = false
  return (error) => {
    if (said) return
    said = true
    logger.warn(`⚠️  ${path} broke off: ${error.message}`)
  }
}

/**
 * Stream a body into an answer so that a failure on either side ends both: an upstream that breaks off cuts the answer instead of
 * leaving the browser waiting, and a browser that leaves stops the upstream. A break the browser did not cause is reported.
 *
 * @param body - What the answer carries
 * @param answer - The response, its status and headers already written
 * @param report - Told of a break the browser did not cause
 */
export function streamInto(body: NodeJS.ReadableStream, answer: ServerResponse, report: (error: Error) => void): void {
  // why: an answer closing unfinished before its body fails means the browser left, whose stopping the body fails it too
  let bodyFailed = false
  let browserLeft = false
  body.once('error', () => {
    bodyFailed = true
  })
  answer.once('close', () => {
    browserLeft = !bodyFailed && !answer.writableFinished
  })
  pipeline(body, answer, (error) => {
    if (error && !browserLeft) report(error)
  })
}

/**
 * Read what a request sends, up to the most a review passes on.
 *
 * @param asked - The request
 * @returns Its body, or null when it sends more than that
 */
function bodyOf(asked: IncomingMessage): Promise<Uint8Array<ArrayBuffer> | null> {
  return createPromise((done, fail) => {
    const chunks: Buffer[] = []
    let size = 0
    asked.on('data', (chunk: Buffer) => {
      size += chunk.length
      if (size <= MAX_BODY_BYTES) chunks.push(chunk)
    })
    asked.on('end', () => done(size > MAX_BODY_BYTES ? null : createUint8Array(Buffer.concat(chunks))))
    asked.on('error', fail)
  })
}

/**
 * Answer a request with what an upstream answers for its path, passing on nothing the request brought but its method, the headers
 * named above and, to an upstream that takes writes, its body.
 *
 * @param upstream - The origin relayed, without a trailing slash
 * @param writable - Whether a request other than a read is passed on; only an upstream on this machine is
 * @param requestPath - The path and query asked for, below the relay's prefix
 * @param asked - The request
 * @param answer - The response to write
 * @returns Once the answer is written
 */
export async function relay(
  upstream: string,
  writable: boolean,
  requestPath: string,
  asked: IncomingMessage,
  answer: ServerResponse
): Promise<void> {
  const method = asked.method ?? 'GET'
  const reading = method === 'GET' || method === 'HEAD'
  if (!reading && !writable) {
    answer.writeHead(405, { allow: 'GET, HEAD' }).end()
    return
  }
  const target = relayAddress(upstream, requestPath)
  if (target === null) {
    answer.writeHead(400).end()
    return
  }
  const headers: Record<string, string> = {}
  for (const name of PASSED_HEADERS) {
    const value = asked.headers[name]
    if (typeof value === 'string') headers[name] = value
  }
  try {
    const body = reading ? undefined : await bodyOf(asked)
    if (body === null) {
      answer.writeHead(413).end()
      return
    }
    const upstreamAnswer = await fetch(target, { method, headers, body, redirect: 'manual' })
    const kept: Record<string, string> = {}
    for (const name of KEPT_HEADERS) {
      const value = upstreamAnswer.headers.get(name)
      if (value !== null) kept[name] = value
    }
    // why: the whole body is read before the status is written, so an upstream that breaks off still gets its 502
    const payload = Buffer.from(await upstreamAnswer.arrayBuffer())
    answer.writeHead(upstreamAnswer.status, kept).end(payload)
  } catch (error: unknown) {
    abandon(answer, `${upstream} did not answer: ${error instanceof Error ? error.message : String(error)}`)
  }
}

/**
 * Serve a static export as the deployed site's static host serves it: a page at both its addresses, the export's 404 page for
 * anything else, and every answer with the headers the export's `_headers` file gives its path.
 *
 * @param exportDir - The export's directory
 * @returns The request handler
 */
export function exportHandler(exportDir: string): (asked: IncomingMessage, answer: ServerResponse) => void {
  const headersFile = join(exportDir, '_headers')
  const rules = existsSync(headersFile) ? parseEdgeRules(readFileSync(headersFile, 'utf8')) : []
  const isFile = (file: string): boolean => {
    try {
      return statSync(join(exportDir, file)).isFile()
    } catch {
      return false
    }
  }
  return (asked, answer) => {
    if (asked.method !== 'GET' && asked.method !== 'HEAD') {
      answer.writeHead(405, { allow: 'GET, HEAD' }).end()
      return
    }
    const path = (asked.url ?? '/').split('?')[0] ?? '/'
    const { file, status } = exportAnswer(path, isFile)
    const headers: Record<string, string> = {}
    if (file !== null) headers['content-type'] = contentTypeOf(file)
    for (const [name, value] of entries(edgeHeadersFor(rules, path))) headers[name.toLowerCase()] = value
    if (file === null) {
      answer.writeHead(status, { ...headers, 'content-type': 'text/plain; charset=utf-8' }).end('Not found')
      return
    }
    const absolute = join(exportDir, file)
    const size = statSync(absolute).size
    const range = status === 200 && typeof asked.headers.range === 'string' ? byteRange(asked.headers.range, size) : null
    if (range === 'unsatisfiable') {
      answer.writeHead(416, { ...headers, 'content-range': `bytes */${size}` }).end()
      return
    }
    const { start, end } = range ?? { start: 0, end: size - 1 }
    answer.writeHead(range === null ? status : 206, {
      ...headers,
      'accept-ranges': 'bytes',
      'content-length': String(size === 0 ? 0 : end - start + 1),
      ...(range === null ? {} : { 'content-range': `bytes ${start}-${end}/${size}` }),
    })
    if (asked.method === 'HEAD' || size === 0) answer.end()
    else streamInto(createReadStream(absolute, { start, end }), answer, breakReporter(path))
  }
}

/**
 * Pass a request on to the dev server as it came, and stop asking it once the browser has gone.
 *
 * @param sitePort - The dev server's port
 * @returns The request handler
 */
export function toSite(sitePort: number): (asked: IncomingMessage, answer: ServerResponse) => void {
  return (asked, answer) => {
    const report = breakReporter(asked.url ?? '/')
    const forward = request({ host: LOOPBACK, port: sitePort, method: asked.method, path: asked.url, headers: asked.headers }, (served) => {
      answer.writeHead(served.statusCode ?? 502, served.headers)
      streamInto(served, answer, report)
    })
    forward.on('error', (error) => {
      if (answer.headersSent && !answer.destroyed) report(error)
      abandon(answer, 'The site is still starting. Reload in a moment.')
    })
    // why: once the dev server's answer has begun, the stream stops it when the browser leaves; before that, nothing else would
    answer.on('close', () => {
      if (!answer.headersSent) forward.destroy()
    })
    asked.pipe(forward)
  }
}

/**
 * Pass a WebSocket upgrade on to the dev server, whose live reload speaks over one.
 *
 * @param sitePort - The dev server's port
 * @returns The upgrade handler
 */
export function upgradeToSite(sitePort: number): (asked: IncomingMessage, socket: Duplex, head: Buffer) => void {
  return (asked, socket, head) => {
    const site = connect(sitePort, LOOPBACK, () => {
      const lines = [`${asked.method} ${asked.url} HTTP/1.1`]
      for (let index = 0; index < asked.rawHeaders.length; index += 2)
        lines.push(`${asked.rawHeaders[index]}: ${asked.rawHeaders[index + 1]}`)
      site.write(`${lines.join('\r\n')}\r\n\r\n`)
      site.write(head)
      socket.pipe(site).pipe(socket)
    })
    site.on('error', () => socket.destroy())
    socket.on('error', () => site.destroy())
  }
}

/**
 * Listen on a loopback port.
 *
 * @param server - The HTTP server to start
 * @param port - The loopback port it takes
 * @param what - What the port serves, for the message when it is taken
 * @returns Once it listens
 * @throws {Error} When the port cannot be taken, naming what it was for
 */
export function listen(server: Server, port: number, what: string): Promise<void> {
  return createPromise((done, fail) => {
    server.once('error', (error) => fail(createError(`Port ${port} (${what}) cannot be taken: ${error.message}`)))
    server.listen(port, LOOPBACK, () => done())
  })
}
