/* lint-disable workspace/lib-require-jsdoc-example */
import type { ClientRequest, IncomingMessage, RequestOptions } from 'node:http'
import type { ForwardTransport } from '../forward'
import { Readable, Writable } from 'node:stream'
import { createError } from '@hyperfrontend/immutable-api-utils/built-in-copy/error'
import { assign } from '@hyperfrontend/immutable-api-utils/built-in-copy/object'
import { createPromise } from '@hyperfrontend/immutable-api-utils/built-in-copy/promise'

/** A write as a stream takes one. */
type WriteCall = (chunk: Buffer, ...rest: unknown[]) => boolean

/** A stream whose write is replaced. */
interface Rewritable {
  /** The write. */
  write: WriteCall
}

/** A request that takes the chunks it is given, says it is full from the first, and never drains. */
export interface StalledRequest {
  /** How many bytes it was given. */
  accepted(): number
  /** Resolves with the stream piped into it, the claimed client body. */
  readonly source: Promise<Readable>
}

/** An answer that produces bytes on every read and never ends. */
export interface EndlessAnswer {
  /** How many bytes it produced. */
  produced(): number
  /** The answer itself, which pauses when its consumer holds it back. */
  readonly stream: Readable
}

/** A transport a spec scripts, and what it made. */
export interface ScriptedTransport<Made> {
  /** What a forward step is built on. */
  readonly transport: ForwardTransport
  /** What each request started, in order. */
  readonly made: Made[]
}

// note: One chunk of an endless answer.
const CHUNK = Buffer.alloc(16384, 1)

/**
 * Builds a transport whose requests answer `100 Continue` at once, take every chunk, return false from their first write and never drain.
 *
 * @returns The transport and the requests it started.
 */
export function stallingTransport(): ScriptedTransport<StalledRequest> {
  const made: StalledRequest[] = []
  const start = (): ClientRequest => {
    let accepted = 0
    let gotSource: (source: Readable) => void = () => undefined
    const request = new Writable({ highWaterMark: 1, write: () => undefined })
    const write = request.write.bind(request) as WriteCall
    ;(request as unknown as Rewritable).write = (chunk, ...rest) => {
      accepted += chunk.length
      return write(chunk, ...rest)
    }
    request.on('pipe', (source: Readable) => gotSource(source))
    assign(request, { reusedSocket: false, flushHeaders: () => process.nextTick(() => request.emit('continue')) })
    made.push({
      accepted: () => accepted,
      source: createPromise((resolve) => {
        gotSource = resolve
      }),
    })
    return request as unknown as ClientRequest
  }
  return { transport: { request: start, secureRequest: start }, made }
}

/**
 * Builds a transport whose requests are answered 200 at their end with a body that produces a chunk on every read and never ends.
 *
 * @returns The transport and the answers it made.
 */
export function endlessTransport(): ScriptedTransport<EndlessAnswer> {
  const made: EndlessAnswer[] = []
  const start = (_options: RequestOptions, onResponse: (response: IncomingMessage) => void): ClientRequest => {
    let produced = 0
    const stream = new Readable({
      read: () => {
        produced += CHUNK.length
        stream.push(CHUNK)
      },
    })
    assign(stream, { statusCode: 200, headers: {}, headersDistinct: {}, socket: null })
    made.push({ produced: () => produced, stream })
    const request = new Writable({ write: (_chunk, _encoding, callback) => callback() })
    assign(request, { reusedSocket: false })
    request.on('finish', () => onResponse(stream as unknown as IncomingMessage))
    return request as unknown as ClientRequest
  }
  return { transport: { request: start, secureRequest: start }, made }
}

/**
 * Builds a transport whose requests fail with an error that has no code once they are ended.
 *
 * @returns What a forward step is built on.
 */
export function failingTransport(): ForwardTransport {
  const start = (): ClientRequest => {
    const request = new Writable({ final: (callback) => callback(createError('refused without a code')) })
    assign(request, { reusedSocket: false })
    return request as unknown as ClientRequest
  }
  return { request: start, secureRequest: start }
}
