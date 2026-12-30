import type { IncomingMessage, ServerResponse } from 'node:http'
import type { Readable } from 'node:stream'
import type { BodyExchange, BodySource } from './body-readers'
import type { RequestBody } from './contract'
import { createTextDecoder } from '@hyperfrontend/immutable-api-utils/built-in-copy/encoding'
import { createError, createTypeError } from '@hyperfrontend/immutable-api-utils/built-in-copy/error'
import { parse } from '@hyperfrontend/immutable-api-utils/built-in-copy/json'
import { isSafeInteger, parseInt, POSITIVE_INFINITY } from '@hyperfrontend/immutable-api-utils/built-in-copy/number'
import { freeze } from '@hyperfrontend/immutable-api-utils/built-in-copy/object'
import { promiseReject } from '@hyperfrontend/immutable-api-utils/built-in-copy/promise'
import { cutStream, listen, readWhole, streamBody } from './body-readers'
import { BODY_UNREAD } from './body-state'
import { httpError } from './http-error'

/** The listener's own handle on a body, beside the frozen body steps receive. */
export interface BodyControl {
  /** Whether the listener waits on the client for the next byte now: the request is unfinished, the listener is taking the body and asked the client for it, and the exchange has no outcome. */
  readonly waiting: boolean
  /** How many waits on the client began, so a reader of two moments can tell whether one began between them. */
  readonly waits: number
  /** Whether a `100 Continue` was written for the request, which only a request that arrived with `Expect: 100-continue` is given. */
  readonly continued: boolean
  /** Takes a body nobody read: the request is resumed and each chunk dropped as it arrives, and a later read fails. It does nothing to a body a reader claimed. */
  discard(): void
  /**
   * Sets the one watcher of the body: it is called with `false` whenever `waiting` changes and with `true` for every chunk of at least one byte the listener takes.
   *
   * @param watcher - What to call; it must not throw.
   */
  watch(watcher: (chunk: boolean) => void): void
}

/** A body as the listener builds it: the frozen body steps receive, and the control the listener keeps. */
export interface RequestBodyParts {
  /** The body a request carries. */
  readonly body: RequestBody
  /** The listener's own handle on it. */
  readonly control: BodyControl
}

// note: A length as a request may declare it: decimal digits and nothing else.
const DECIMAL_DIGITS = /^[0-9]+$/

// note: What a read asked for after the discard fails with: a plain error, since no client caused it.
const DISCARDED = 'body: the body was discarded when the response began; claim it synchronously, before the handler returns.'

/**
 * Receives the rejection of a read nobody awaited and drops it.
 *
 * @returns Nothing; the handler exists only so that the rejection has one.
 */
const ignoreRejection = (): undefined => undefined

/**
 * Gives a promise a rejection handler of the package's own, so a read a handler started and dropped is never an unhandled rejection.
 *
 * @param promise - The promise a reader hands out.
 * @returns The same promise; whoever awaits it still receives the failure.
 */
function handled<Value>(promise: Promise<Value>): Promise<Value> {
  promise.then(undefined, ignoreRejection)
  return promise
}

/**
 * Reports whether a value can cap a buffered read.
 *
 * @param value - The limit a caller gave.
 * @returns `true` for a non-negative safe integer.
 */
function isByteLimit(value: unknown): value is number {
  return isSafeInteger(value) && (value as number) >= 0
}

/**
 * Builds the body of one request: nothing is read, and no `100 Continue` is sent, until a reader is called. A response queued behind
 * an earlier one on its connection sends the interim answer when it gets the socket, unless its head was written or its exchange ended first.
 * `bytes()` buffers under a cap and remembers its outcome, `json()` parses those bytes on each call, and `stream()` hands
 * the raw chunks out once, in place of the other two. Every failure a client caused is an `HttpError`, and every promise
 * handed out has a rejection handler of the package's own. Beside the body the listener keeps its control: whether it waits on the client
 * and how many such waits began, read by the request's idle bound and the stream's, and the discard of a body still unread when a stream
 * answers, after which a read fails with a plain error.
 *
 * @param req - Node's request.
 * @param res - Node's response, which answers `100 Continue`.
 * @param exchange - The exchange of the request: its end cuts a read short, and its outcome ends a wait on the client.
 * @param bodyBytes - The cap of `bytes()` and `json()` when a call gives none.
 * @returns The frozen body a request carries, and the listener's control of it.
 *
 * @example Reading a signed JSON body once for the check and again for the parse
 * ```typescript
 * const { body } = createRequestBody(req, res, exchange, 65536)
 * const raw = await body.bytes() // the one read, capped at 65536 bytes
 * const document = await body.json() // parsed from the same bytes
 * body.stream(Infinity) // throws: the body was already read
 * ```
 *
 * @example Discarding a body nobody read once a stream answers
 * ```typescript
 * const { body, control } = createRequestBody(req, res, exchange, 65536)
 * control.discard() // the request is resumed and its chunks dropped
 * await body.bytes() // rejects with a plain Error: the body was discarded when the response began
 * ```
 */
export function createRequestBody(req: IncomingMessage, res: ServerResponse, exchange: BodyExchange, bodyBytes: number): RequestBodyParts {
  const declared = req.headers['content-length']
  const length = typeof declared === 'string' && DECIMAL_DIGITS.test(declared) ? parseInt(declared, 10) : null
  let mode: 'unread' | 'buffered' | 'streamed' | 'discarded' = 'unread'
  let memo: Promise<Buffer> | null = null
  let taking = false
  let asked = !exchange.expectsContinue
  let continued = false
  let last = false
  let waits = 0
  let watcher: (chunk: boolean) => void = () => undefined

  // how: an exchange that ended has an outcome, so the outcome alone stands for both
  const waiting = (): boolean => taking && asked && !req.complete && exchange.outcome === null

  const update = (): void => {
    const now = waiting()
    if (now === last) {
      return
    }
    last = now
    if (now) {
      waits += 1
    }
    watcher(false)
  }

  const source: BodySource = {
    req,
    exchange,
    length,
    begin: () => {
      const answer = (): void => {
        // why: once a head is out, an interim response would land inside the final one
        if (!res.headersSent && !exchange.ended) {
          res.writeContinue()
          asked = true
          continued = true
          update()
        }
      }
      if (!exchange.expectsContinue) {
        return
      }
      // why: Node puts the head of a queued response in front of what that response buffered, so an interim line written before the socket would follow the final head
      if (res.socket === null) {
        res.once('socket', answer)
      } else {
        answer()
      }
    },
    take: (on: boolean) => {
      taking = on
      update()
    },
    took: (chunk: Buffer) => {
      if (chunk.length > 0) {
        watcher(true)
      }
    },
  }

  const startRead = (limit: number): Promise<Buffer> => {
    const encoding = req.headers['content-encoding']
    // why: decoding here would be a decompression bomb, so an encoded body is refused and stream() yields it as sent
    return encoding !== undefined && encoding.trim().toLowerCase() !== 'identity'
      ? promiseReject(httpError(415, 'unsupported-content-encoding'))
      : readWhole(source, limit)
  }

  const readBytes = async (limit: number = bodyBytes): Promise<Buffer> => {
    if (!isByteLimit(limit)) {
      throw createTypeError('body: the limit must be a non-negative safe integer.')
    }
    if (mode === 'streamed') {
      throw createError('body: the body was already streamed.')
    }
    if (mode === 'discarded') {
      throw createError(DISCARDED)
    }
    if (memo === null) {
      mode = 'buffered'
      memo = startRead(limit)
    }
    const buffer = await memo
    if (buffer.length > limit) {
      throw httpError(413, 'body-too-large')
    }
    return buffer
  }

  const readJson = async (limit: number | undefined): Promise<unknown> => {
    const mediaType = ((req.headers['content-type'] ?? '').split(';')[0] as string).trim().toLowerCase()
    if (mediaType !== 'application/json') {
      throw httpError(415, 'unsupported-media-type')
    }
    const bytes = await readBytes(limit)
    try {
      return parse(createTextDecoder('utf-8', { fatal: true }).decode(bytes))
    } catch {
      // why: the parser's message echoes the input, so it is dropped
      throw httpError(400, 'malformed-body')
    }
  }

  const body: RequestBody = freeze({
    length,
    // how: read by isBodyUnread, so a forward step can refuse before it dials; on no published interface
    [BODY_UNREAD]: (): boolean => mode === 'unread',
    bytes: (limitBytes?: number) => handled(readBytes(limitBytes)),
    json: (limitBytes?: number) => handled(readJson(limitBytes)),
    stream: (limitBytes: number): Readable => {
      if (limitBytes !== POSITIVE_INFINITY && !isByteLimit(limitBytes)) {
        throw createTypeError('body: the limit must be a non-negative safe integer or Infinity.')
      }
      if (mode === 'discarded') {
        return cutStream(createError(DISCARDED))
      }
      if (mode !== 'unread') {
        throw createError('body: the body was already read.')
      }
      mode = 'streamed'
      if (exchange.ended) {
        return cutStream(httpError(400, 'body-incomplete'))
      }
      if (length !== null && length > limitBytes) {
        throw httpError(413, 'body-too-large')
      }
      source.begin()
      return streamBody(source, limitBytes)
    },
  })

  const discard = (): void => {
    if (mode !== 'unread') {
      return
    }
    mode = 'discarded'
    // note: no `100 Continue` is written, so a client that waits for one is never asked for a body nobody wants
    const over = (): void => {
      stop()
      source.take(false)
    }
    const stop = listen(source, { data: source.took, end: over, gone: over })
    source.take(true)
    req.resume()
  }

  const control: BodyControl = freeze({
    discard,
    watch: (next: (chunk: boolean) => void): void => {
      watcher = next
    },
    get waiting(): boolean {
      return waiting()
    },
    get waits(): number {
      return waits
    },
    get continued(): boolean {
      return continued
    },
  })

  return freeze({ body, control })
}
