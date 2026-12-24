import type { ServiceClock } from './clock'
import type { ServiceResponse } from './contract'
import type { Exchange } from './exchange'
import type { HttpError } from './http-error'
import type { WriteLimits, WriterConnection, Writing } from './response-wait'
import { Readable } from 'node:stream'
import { createError, createRangeError, createTypeError } from '@hyperfrontend/immutable-api-utils/built-in-copy/error'
import { parseInt } from '@hyperfrontend/immutable-api-utils/built-in-copy/number'
import { keys } from '@hyperfrontend/immutable-api-utils/built-in-copy/object'
import { createPromise } from '@hyperfrontend/immutable-api-utils/built-in-copy/promise'
import { httpError, renderFailure } from './http-error'
import { endBodiless, endWith } from './linger'
import { guardStream, isStale, releaseBody, renderedFailure } from './response-check'
import { drained } from './response-wait'
import { streamIdle } from './stream-idle'

/** Why a stream body could not be written to its end. */
interface StreamFailure {
  /** What the stream failed with; only its name, and the code of an `HttpError` as the cause, reach an event. */
  readonly error: unknown
  /** The failure code: `stream-idle` when the source gave no byte in time, else `stream-failed`. */
  readonly code: 'stream-failed' | 'stream-idle'
}

export type { WriteLimits, WriterConnection } from './response-wait'

// note: The largest single write of a buffer body, so a wait for the client covers at most this many bytes.
const SLICE_BYTES = 65536

// note: The connection of a response written outside a registry: never closing for a drain, and nothing to mark or hold.
const DETACHED: Omit<WriterConnection, 'closing'> = {
  mark: () => undefined,
  hold: () => () => undefined,
}

/**
 * Finds the length a response declares.
 *
 * @param headers - The headers of the response.
 * @returns The value of the `Content-Length` header in whatever spelling it has, or `null`.
 */
function declaredLength(headers: Readonly<Record<string, string>>): string | null {
  const name = keys(headers).find((key) => key.toLowerCase() === 'content-length')
  return name === undefined ? null : (headers[name] as string)
}

/**
 * Writes the head: the headers as they are spelled, in their order, then the cookies, the length and, when the
 * connection will not be kept, `Connection: close`, which also marks the connection so that no request after it runs a step.
 * For a request still arriving, an unread body is discarded, and the response's end will be held back once its last byte is out, unless the
 * client waits for a `100 Continue` it was never sent: such a client may never send its body, and with none sent there is nothing to read.
 *
 * @param writing - The response on its way out.
 * @param response - The response whose status and headers are written.
 * @param length - The `Content-Length` to send, or `null` for none.
 */
function writeHead(writing: Writing, response: ServiceResponse, length: string | null): void {
  const { req, res } = writing.exchange
  const cookies: string[] = []
  for (const name of keys(response.headers)) {
    const lower = name.toLowerCase()
    if (lower === 'set-cookie') {
      cookies.push(response.headers[name] as string)
    } else if (lower !== 'content-length') {
      res.setHeader(name, response.headers[name] as string)
    }
  }
  cookies.push(...(response.cookies ?? []))
  if (cookies.length > 0) {
    res.setHeader('Set-Cookie', cookies)
  }
  if (length !== null) {
    res.setHeader('Content-Length', length)
  }
  // why: a connection whose request is still arriving cannot carry another exchange, and a draining service keeps none past its last exchange in flight
  if (writing.connection.closing() || !req.complete) {
    res.setHeader('Connection', 'close')
    writing.connection.mark()
  }
  if (!req.complete) {
    const { exchange } = writing
    exchange.reading.discard()
    writing.lingers = (writing.limits.lingerMs ?? 0) > 0 && (!exchange.expectsContinue || exchange.reading.continued)
  }
  res.writeHead(response.status)
  writing.headSent = true
  writing.exchange.noteStatus(response.status)
}

/**
 * Takes a stream's chunks and writes them, the head with the first one, pausing the stream while the response does not drain.
 * It stops at the stream's end, at its failure, and when the exchange has an outcome. The source's silence is bounded by the exchange's
 * stream bound: a period starts with the pump and again after each chunk the response took, stops while the writer waits for the client,
 * and is stopped wherever the pump lets go of the stream, a write that throws included.
 *
 * @param writing - The response on its way out.
 * @param response - The response, for the head.
 * @param body - The stream to write.
 * @param declared - The length the response declares, which the stream must then match exactly, or `null`.
 * @returns A promise for the stream's failure, or for `null` when the stream ended as declared or the exchange has an outcome. It rejects when a write throws.
 */
function pump(writing: Writing, response: ServiceResponse, body: Readable, declared: string | null): Promise<StreamFailure | null> {
  const { exchange } = writing
  const limit = declared === null ? null : parseInt(declared, 10)
  return createPromise<StreamFailure | null>((resolve, reject) => {
    let sent = 0
    const silence = streamIdle(exchange, writing.clock, () => settle({ error: createError('stream-idle'), code: 'stream-idle' }))
    const stop = (): void => {
      silence.stop()
      body.removeListener('data', onData)
      body.removeListener('end', onEnd)
      body.removeListener('error', fail)
      body.removeListener('close', onClose)
    }
    const settle = (failure: StreamFailure | null): void => {
      stop()
      forget()
      resolve(failure)
    }
    const fail = (error: unknown): void => settle({ error, code: 'stream-failed' })
    const onEnd = (): void =>
      limit !== null && sent !== limit ? fail(createRangeError('the stream ended short of its declared length')) : settle(null)
    const onClose = (): void => fail(createError('the stream closed before its end'))
    const write = (bytes: Uint8Array): boolean => {
      if (!writing.headSent) {
        writeHead(writing, response, declared)
      }
      sent += bytes.length
      return exchange.res.write(bytes)
    }
    const onData = (chunk: unknown): void => {
      const bytes = typeof chunk === 'string' ? Buffer.from(chunk, 'utf8') : chunk
      if (exchange.outcome !== null) {
        settle(null)
      } else if (!(bytes instanceof Uint8Array)) {
        fail(createTypeError('a stream chunk must be bytes or a string'))
      } else if (limit !== null && sent + bytes.length > limit) {
        fail(createRangeError('the stream passed its declared length'))
      } else if (bytes.length > 0) {
        try {
          if (write(bytes)) {
            silence.start()
            return
          }
        } catch (error) {
          stop()
          forget()
          reject(error)
          return
        }
        // why: while the client is the one waited on, the write timeout is the bound and the source is not silent
        silence.stop()
        body.pause()
        void drained(writing).then((open) => {
          if (!open) {
            settle(null)
            return
          }
          silence.start()
          body.resume()
        })
      }
    }
    body.on('data', onData)
    body.on('end', onEnd)
    body.on('error', fail)
    body.on('close', onClose)
    silence.start()
    // why: a stream its handler paused would otherwise never yield the chunk the head waits for
    body.resume()
    const forget = exchange.onEnd(() => {
      stop()
      resolve(null)
    })
  })
}

/**
 * Writes a response whose body is a stream. A request body still unread when the pump starts is discarded first, so the request completes
 * whenever the client finishes sending. A stream that fails before its first byte with an `HttpError` that can be written is answered
 * with that failure, annotated and not reported; with anything else, by the plain 500 and a `stream-failed` event. A source that gives no
 * byte for the stream bound is answered 503 `stream-idle` before its first byte. After the first byte any failure leaves the client a
 * transfer cut short: chunked framing without its last chunk, or fewer bytes than declared, though an HTTP/1.0 client reading to the close
 * cannot tell. The stream is destroyed in every case.
 *
 * @param writing - The response on its way out.
 * @param response - The response to write.
 * @param body - Its stream body.
 * @param declared - The length the response declares, or `null`.
 */
async function sendStream(writing: Writing, response: ServiceResponse, body: Readable, declared: string | null): Promise<void> {
  const { exchange } = writing
  // why: between the moment the pump lets go of a failed stream and its release, an error of the stream would have no listener
  guardStream(body)
  const stale = isStale(body)
  if (!stale) {
    // why: until a body nobody reads completes, an unfinished request cannot be told from one still arriving, and how much of it Node buffers depends on the release
    exchange.reading.discard()
  }
  // why: a stale stream never emits the chunk or the end a pump would wait for
  const failure: StreamFailure | null = stale
    ? { error: body.errored ?? createError('the stream body was already used'), code: 'stream-failed' }
    : await pump(writing, response, body, declared)
  if (exchange.outcome !== null) {
    releaseBody(body)
    return
  }
  if (failure === null) {
    if (!writing.headSent) {
      writeHead(writing, response, declared)
    }
    await endWith(writing, null)
    return
  }
  releaseBody(body)
  const idle = failure.code === 'stream-idle'
  if (writing.headSent) {
    exchange.failure(failure.code, failure.error)
    exchange.settleOutcome('write-failed')
    exchange.socket.destroy()
    return
  }
  const rendered = renderedFailure(idle ? httpError(503, 'stream-idle') : failure.error)
  if (rendered === null) {
    exchange.failure(failure.code, failure.error)
    exchange.context.annotate('failure', 'internal')
    await send(writing, renderFailure(httpError(500, 'internal')))
    return
  }
  // why: an HttpError is a failure someone chose and is not reported, while the idle cut is a fault whose one report is the same before the head and after it
  if (idle) {
    exchange.failure(failure.code, failure.error)
  }
  exchange.context.annotate('failure', idle ? 'stream-idle' : (failure.error as HttpError).code)
  await send(writing, rendered)
}

/**
 * Writes one response: its head, then its body in the way its kind asks for, then waits for it to be flushed.
 *
 * @param writing - The response on its way out.
 * @param response - The response to write, which has passed the response check.
 */
async function send(writing: Writing, response: ServiceResponse): Promise<void> {
  const { req, res } = writing.exchange
  const { status, body } = response
  const declared = declaredLength(response.headers)
  const head = req.method === 'HEAD'
  if (head || status === 204 || status === 304 || body === null) {
    releaseBody(body)
    const kept = head || status === 304 ? declared : '0'
    writeHead(writing, response, status === 204 ? null : Buffer.isBuffer(body) ? `${body.length}` : kept)
    await endBodiless(writing)
    return
  }
  if (body instanceof Readable) {
    await sendStream(writing, response, body, declared)
    return
  }
  writeHead(writing, response, `${body.length}`)
  let offset = 0
  while (body.length - offset > SLICE_BYTES) {
    const taken = res.write(body.subarray(offset, offset + SLICE_BYTES))
    offset += SLICE_BYTES
    if (!taken && !(await drained(writing))) {
      return
    }
  }
  await endWith(writing, body.subarray(offset))
}

/**
 * Answers for a response that could not be written: the plain 500 when no head went out, tried once, and otherwise,
 * or when that throws as well, a destroyed socket and the outcome `write-failed`.
 *
 * @param writing - The response that failed.
 */
async function lastResort(writing: Writing): Promise<void> {
  const { exchange } = writing
  if (!writing.headSent) {
    try {
      // why: what was set for the response that failed must not go out on the 500
      exchange.res.getHeaderNames().forEach((name) => exchange.res.removeHeader(name))
      exchange.context.annotate('failure', 'internal')
      await send(writing, renderFailure(httpError(500, 'internal')))
      return
    } catch {
      // why: a response that cannot carry even the plain 500 is given up on, and its connection with it
    }
  }
  exchange.settleOutcome('write-failed')
  exchange.socket.destroy()
}

/**
 * Writes the response of an exchange, once, and resolves when nothing more will be written: the response was flushed,
 * the client stopped taking bytes, the exchange ended, or the write failed. It never rejects.
 *
 * A response that arrives after the exchange got its outcome is released and nothing is written. A buffer goes out in slices;
 * a stream goes out chunk by chunk with its head held back until the first one; a `HEAD` request, a 204 and a 304 get no body bytes.
 * Every wait for the client is bounded by `writeIdleTimeoutMs`, a stream's source by the exchange's stream bound, and a stream that is not
 * written to its end is destroyed. A request body still unread when a stream starts to be written is discarded.
 *
 * When the head goes out while the request is still arriving, the head says `Connection: close` and every unread byte of the request is
 * dropped. Under a `lingerMs` above 0 the exchange then ends as `sent` once the answer's last byte is on the socket, and the response's own
 * end, after which Node closes the connection, waits until the request completes or `lingerMs` passes, so a client that reads while it
 * sends gets the whole answer, not a reset. A client that asked for `100 Continue` and was never sent one gets today's immediate end.
 *
 * @param exchange - The exchange the response answers.
 * @param response - What the outermost boundary resolved with, so a value that has passed the response check.
 * @param limits - The bound of each wait for the client, and how long an end is held back.
 * @param clock - The clock the waits and the hold are timed on.
 * @param closing - Whether the shutdown of the service closes the connection after this response, read when a head is written.
 * @param connection - What the registry is told of the connection: a head that closes it, and an end held back. A connection outside a registry when omitted.
 * @returns A promise that resolves when the write is over, whatever its outcome.
 *
 * @example Writing what the pipeline answered, at least one microtask after the request event
 * ```typescript
 * const exchange = createExchange(req, res, options, clock, emit, false)
 * const response = await settle(() => runPipeline(steps, exchange.request, exchange.context), exchange.context)
 * await writeResponse(exchange, response, { writeIdleTimeoutMs: 30000 }, clock, () => false)
 * exchange.outcome // 'sent' once the response was flushed
 * ```
 */
export async function writeResponse(
  exchange: Exchange,
  response: ServiceResponse,
  limits: WriteLimits,
  clock: ServiceClock,
  closing: () => boolean,
  connection: Omit<WriterConnection, 'closing'> = DETACHED
): Promise<void> {
  if (exchange.outcome !== null) {
    releaseBody(response)
    return
  }
  const writing: Writing = { exchange, limits, clock, connection: { ...connection, closing }, headSent: false, lingers: false }
  try {
    await send(writing, response)
  } catch (error) {
    releaseBody(response)
    // why: the first cause wins, so a throw that follows an outcome is neither reported nor answered
    if (exchange.outcome === null) {
      exchange.failure('write-failed', error)
      await lastResort(writing)
    }
  }
}
