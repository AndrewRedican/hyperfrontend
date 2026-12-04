import { createHash } from 'node:crypto'
import { finished, pipeline, Readable, Transform, Writable } from 'node:stream'
import { createPromise } from '@hyperfrontend/immutable-api-utils/built-in-copy/promise'
import { fileFailure } from './built-in-support'
import { copyBytes, isBytes } from './rules'
import { storeError } from './store-error'

/** What reading a body to its end found. */
export interface BodyReading {
  /** The SHA-256 of the bytes that were read, in lower-case hexadecimal. */
  readonly digest: string
  /** How many bytes were read. */
  readonly size: number
}

/**
 * Computes the SHA-256 of bytes in lower-case hexadecimal, which is the name a blob is stored under.
 *
 * @param bytes - The bytes of a blob.
 * @returns 64 lower-case hexadecimal characters.
 *
 * @example The digest a `put` must be given
 * ```typescript
 * digestOf(new TextEncoder().encode('abc')) // 'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad'
 * ```
 */
export function digestOf(bytes: Uint8Array): string {
  return createHash('sha256').update(bytes).digest('hex')
}

/**
 * Destroys a body that will not be read, so that the stream behind it is not left open. Bytes need nothing.
 *
 * @param body - What a `put` was handed as its body.
 *
 * @example Refusing a `put` before its body is read
 * ```typescript
 * discardBody(request.body.stream(1048576))
 * ```
 */
export function discardBody(body: unknown): void {
  if (body instanceof Readable) {
    body.destroy()
  }
}

/**
 * Passes a body through a bound into a sink, one chunk at a time, and settles when the sink has taken the last byte.
 *
 * @param body - The bytes, or a stream of them.
 * @param limitBytes - The most bytes the body may hold.
 * @param each - Called with every chunk inside the bound, before the sink is given it.
 * @param sink - Where the bytes go. It is ended with the body and destroyed when anything fails.
 * @returns How many bytes were read.
 */
function pump(body: unknown, limitBytes: number, each: (chunk: Uint8Array) => void, sink: Writable): Promise<number> {
  return createPromise<number>((resolve, reject) => {
    // why: what a store does next is remove the file behind the sink, so a failure is told only once the sink has let go of it
    const fail = (error: unknown): void => {
      sink.destroy()
      finished(sink, () => reject(error))
    }
    if (!isBytes(body) && !(body instanceof Readable)) {
      fail(storeError('store-argument-invalid'))
      return
    }
    // why: the bytes are given as one chunk in a list, since a stream built from bytes alone would yield them one number at a time
    const source = body instanceof Readable ? body : Readable.from([body], { objectMode: false })
    let size = 0
    const gauge = new Transform({
      // why: a stream may yield anything, and a chunk that is no bytes must reach the check below and not throw inside the stream
      writableObjectMode: true,
      transform: (chunk: unknown, _encoding, done) => {
        if (!isBytes(chunk)) {
          done(storeError('store-argument-invalid'))
          return
        }
        size += chunk.byteLength
        if (size > limitBytes) {
          done(storeError('store-value-too-large'))
          return
        }
        each(chunk)
        done(null, chunk)
      },
    })
    // why: the stream that fails first is the one at fault, and only the sink's own failure is the store's
    let failed: unknown = null
    for (const stream of [source, gauge, sink]) {
      stream.once('error', () => {
        failed ??= stream
      })
    }
    pipeline(source, gauge, sink, (error) => {
      if (error) {
        fail(failed === sink ? fileFailure(error) : error)
      } else {
        resolve(size)
      }
    })
  })
}

/**
 * Reads a body to its end into a sink, hashing it as it goes and refusing it where it passes a bound.
 * The body is always read to its end or destroyed, and the sink is destroyed when anything fails.
 *
 * @param body - The bytes, or a stream of them, as `BlobStore.put` was handed them.
 * @param maxBytes - The most bytes the body may hold.
 * @param sink - Where the bytes are written, such as the stream of a temporary file.
 * @returns The digest and the size of what was read, once the sink has finished.
 * @throws {StoreError} As a rejection: `store-value-too-large` where the body passes the bound; `store-argument-invalid` for a body that is neither bytes nor a stream of bytes; `store-full` or `store-failed` for a failure of the sink. A failure of the body's own stream is passed on as it is.
 *
 * @example Writing an upload to a temporary file while hashing it
 * ```typescript
 * import { storeError } from '@hyperfrontend/server/store'
 *
 * const reading = await readBody(request.body.stream(1073741824), 1073741824, createWriteStream(temporaryPath))
 * if (reading.digest !== digest) throw storeError('store-digest-mismatch')
 * ```
 */
export async function readBody(body: Uint8Array | Readable, maxBytes: number, sink: Writable): Promise<BodyReading> {
  const hash = createHash('sha256')
  const size = await pump(body, maxBytes, (chunk) => hash.update(chunk), sink)
  return { digest: hash.digest('hex'), size }
}

/**
 * Collects a body into one array of bytes in memory, refusing it where it passes a limit.
 *
 * @param body - The bytes, or a stream of them.
 * @param limitBytes - The most bytes to hold.
 * @returns The bytes, on a buffer of their own.
 * @throws {StoreError} As a rejection: `store-value-too-large` where the body passes the limit; `store-argument-invalid` for a body that is neither bytes nor a stream of bytes. A failure of the body's own stream is passed on as it is.
 *
 * @example Holding a small stored blob in memory
 * ```typescript
 * const bytes = await collectBody(createReadStream(blobPath), 1048576)
 * ```
 */
export async function collectBody(body: Uint8Array | Readable, limitBytes: number): Promise<Uint8Array> {
  const chunks: Uint8Array[] = []
  // why: the chunks are kept as they pass the bound, so the sink only has to take them
  const sink = new Writable({ write: (_chunk, _encoding, done) => done() })
  await pump(body, limitBytes, (chunk) => chunks.push(chunk), sink)
  return copyBytes(Buffer.concat(chunks))
}
