import type { IncomingMessage } from 'node:http'
import type { Exchange } from './exchange'
import { Readable } from 'node:stream'
import { createPromise } from '@hyperfrontend/immutable-api-utils/built-in-copy/promise'
import { httpError } from './http-error'
import { guardStream } from './response-check'

/** What a body needs from its exchange: whether it is over or decided, when it ends, and whether the client waits for `100 Continue`. */
export type BodyExchange = Pick<Exchange, 'ended' | 'outcome' | 'expectsContinue' | 'onEnd'>

/** One request's body as the readers reach it. */
export interface BodySource {
  /** Node's request, which stays paused until a reader listens. */
  readonly req: IncomingMessage
  /** The exchange whose end cuts a read short. */
  readonly exchange: BodyExchange
  /** The declared length, or `null`. */
  readonly length: number | null
  /** Answers `100 Continue` when the client waits for it and no head was written, once the response has its socket. It is called by the one read a body has. */
  begin(): void
  /**
   * Records whether the listener is taking the body: a read in progress, a stream whose consumer asked for data and that the listener has not paused since, or the discard.
   *
   * @param on - Whether the listener is taking it from now on.
   */
  take(on: boolean): void
  /**
   * Records one chunk the listener took.
   *
   * @param chunk - The chunk as it arrived.
   */
  took(chunk: Buffer): void
}

/** What a reader does with a body while it arrives. */
export interface BodyListeners {
  /** Takes one chunk as it was sent. */
  data(chunk: Buffer): void
  /** Runs when the request has been received to its end. */
  end(): void
  /** Runs when the request or its exchange is over before the request's end. */
  gone(): void
}

/**
 * Listens to a request's body, and to the end of its exchange, until told to stop.
 * The exchange must not have ended: its end is the one trigger that always comes, since a request detached from its connection emits nothing.
 *
 * @param source - The body to listen to.
 * @param listeners - How a chunk, the end, and a body cut short are handled.
 * @returns A function that removes every listener and takes the end callback back.
 *
 * @example Dropping every chunk until the request ends
 * ```typescript
 * const over = (): void => stop()
 * const stop = listen(source, { data: () => undefined, end: over, gone: over })
 * ```
 */
export function listen(source: BodySource, listeners: BodyListeners): () => void {
  const { req } = source
  req.on('data', listeners.data)
  req.on('end', listeners.end)
  req.on('error', listeners.gone)
  req.on('close', listeners.gone)
  const forget = source.exchange.onEnd(listeners.gone)
  return () => {
    req.removeListener('data', listeners.data)
    req.removeListener('end', listeners.end)
    req.removeListener('error', listeners.gone)
    req.removeListener('close', listeners.gone)
    forget()
  }
}

/**
 * Buffers a whole body under a cap. A declared length above the cap is refused before a byte is read; a counted
 * overrun stops listening and pauses the request, which is never destroyed, because that would take the socket and the 413 with it.
 *
 * @param source - The body to read.
 * @param limit - The most bytes to accept.
 * @returns A promise for the bytes, rejected with a 413 past the cap and with a 400 when the body is cut short.
 *
 * @example Buffering a body of at most 64 KiB
 * ```typescript
 * const bytes = await readWhole(source, 65536) // rejects with the 413 `body-too-large` at byte 65537
 * ```
 */
export function readWhole(source: BodySource, limit: number): Promise<Buffer> {
  return createPromise<Buffer>((resolve, reject) => {
    if (source.exchange.ended) {
      reject(httpError(400, 'body-incomplete'))
      return
    }
    if (source.length !== null && source.length > limit) {
      reject(httpError(413, 'body-too-large'))
      return
    }
    source.begin()
    const chunks: Buffer[] = []
    let seen = 0
    const stop = listen(source, {
      data: (chunk) => {
        source.took(chunk)
        seen += chunk.length
        if (seen <= limit) {
          chunks.push(chunk)
          return
        }
        stop()
        source.req.pause()
        source.take(false)
        reject(httpError(413, 'body-too-large'))
      },
      end: () => {
        stop()
        source.take(false)
        resolve(Buffer.concat(chunks))
      },
      gone: () => {
        stop()
        source.take(false)
        reject(httpError(400, 'body-incomplete'))
      },
    })
    source.take(true)
  })
}

/**
 * Hands a body out as a stream that has already failed, for a read asked for after its exchange ended or its body was discarded.
 *
 * @param error - What the stream failed with.
 * @returns A destroyed stream that carries the error and the package's own error listener.
 *
 * @example Handing out a body whose exchange is over
 * ```typescript
 * const stream = cutStream(httpError(400, 'body-incomplete'))
 * stream.errored // the 400, and no uncaught exception, since the package listens
 * ```
 */
export function cutStream(error: Error): Readable {
  // note: a destroyed stream is never asked to read, so this one needs no source
  const stream = new Readable()
  guardStream(stream)
  stream.destroy(error)
  return stream
}

/**
 * Hands a body out as a stream of the raw chunks, with backpressure: the request is paused while the stream's buffer is full
 * and resumed when it is read. Past the cap the stream is destroyed with a 413, and cut short with a 400; destroying it stops
 * the reading and pauses the request, which is never destroyed.
 *
 * @param source - The body to read.
 * @param limit - The most bytes to let through; `Infinity` for no cap.
 * @returns The stream, which already carries the package's own error listener.
 *
 * @example Piping an uncapped body into a child's input
 * ```typescript
 * pipeline(streamBody(source, Infinity), child.stdin, (error) => error && child.kill())
 * ```
 */
export function streamBody(source: BodySource, limit: number): Readable {
  const { req } = source
  let seen = 0
  const stream = new Readable({
    read: () => {
      source.take(true)
      req.resume()
    },
    destroy: (error, callback) => {
      stop()
      req.pause()
      source.take(false)
      callback(error)
    },
  })
  const stop = listen(source, {
    data: (chunk) => {
      source.took(chunk)
      seen += chunk.length
      if (seen > limit) {
        stream.destroy(httpError(413, 'body-too-large'))
      } else if (!stream.push(chunk)) {
        req.pause()
        source.take(false)
      }
    },
    end: () => {
      stop()
      source.take(false)
      stream.push(null)
    },
    gone: () => void stream.destroy(httpError(400, 'body-incomplete')),
  })
  // why: a data listener sets a request flowing, and nothing may flow before the stream is read, so the listener is not taking the body until then
  req.pause()
  // why: a stream destroyed with an error while its consumer awaits something else would be an uncaught exception
  guardStream(stream)
  return stream
}
