/* lint-disable workspace/lib-require-jsdoc-example */
import type { Readable, Writable } from 'node:stream'
import type { PackCheck, PackRefusal } from './pack-check'
import { pipeline, Transform, Writable as WritableStream } from 'node:stream'
import { createGunzip } from 'node:zlib'
import { httpError, isHttpError } from '@hyperfrontend/server'

/** How a body is fed to a child. */
export interface FeedOptions {
  /** The body as it arrives, already held to the cap on the wire. */
  readonly source: Readable
  /** Whether it is gzip, which is inflated and held to the cap after inflation. */
  readonly gzip: boolean
  /** The most bytes after inflation. */
  readonly inflatedLimit: number
  /** The child's input. */
  readonly input: Writable
  /** The pack check a push's body passes through, or `null`. */
  readonly check: PackCheck | null
  /** Called once when the check refuses; the rest of the body is read and discarded. */
  readonly refused: (refusal: PackRefusal) => void
  /** Called once the whole body has been read, or has failed. */
  readonly done: (error: Error | null) => void
}

/**
 * Builds a stage that counts bytes and fails past a cap with 413 `body-too-large`.
 *
 * @param limit - The most bytes.
 * @returns The stage.
 */
export function capped(limit: number): Transform {
  let seen = 0
  return new Transform({
    transform(chunk: Buffer, _encoding, callback) {
      seen += chunk.length
      callback(seen > limit ? httpError(413, 'body-too-large') : null, seen > limit ? undefined : chunk)
    },
  })
}

/**
 * Builds the stage of the pack check: a chunk goes on only once every byte of it was judged; once refused, nothing goes on and the rest
 * is swallowed, so the body is still read to its end.
 *
 * @param check - The push's pack check.
 * @param refused - Called once with the refusal.
 * @returns The stage.
 */
function checked(check: PackCheck, refused: (refusal: PackRefusal) => void): Transform {
  let refusedOnce = false
  const refuse = (): void => {
    if (refusedOnce) return
    refusedOnce = true
    refused(check.refusal() as PackRefusal)
  }
  return new Transform({
    transform(chunk: Buffer, _encoding, callback) {
      void check.write(chunk).then((passes) => {
        if (passes) return callback(null, chunk)
        refuse()
        callback()
      })
    },
    flush(callback) {
      if (!check.end()) refuse()
      callback()
    },
  })
}

/**
 * Builds the child's end of the feed: it writes to the child's input while the child takes it, and discards once the child is gone or the
 * push refused, so the body is always read to its end and a child that stops reading is cut by the kernel's stream bound, not by a write
 * that never ends.
 *
 * @param input - The child's input.
 * @param discarding - Whether to discard from now on.
 * @returns The sink the feed ends in.
 */
function sink(input: Writable, discarding: () => boolean): Writable {
  let gone = false
  let waiting: (() => void) | null = null
  const resume = (): void => {
    const pending = waiting
    waiting = null
    if (pending !== null) pending()
  }
  const release = (): void => {
    gone = true
    resume()
  }
  input.on('error', release)
  input.on('close', release)
  return new WritableStream({
    write(chunk: Buffer, _encoding, callback) {
      if (gone || discarding()) return callback()
      if (input.write(chunk)) return callback()
      waiting = callback
      input.once('drain', resume)
    },
    final(callback) {
      if (!gone) input.end()
      callback()
    },
  })
}

/**
 * Feeds a request's body to a child: inflated and capped when gzip, through the pack check for a push, then into the child's input. A
 * failure of the gzip stream is 400 `malformed-gzip`.
 *
 * @param options - The source, the gzip flag, the cap, the child's input, the check and the two callbacks.
 */
export function feed(options: FeedOptions): void {
  let refusedNow = false
  const stages: (Readable | Transform | Writable)[] = [options.source]
  if (options.gzip) stages.push(createGunzip(), capped(options.inflatedLimit))
  if (options.check !== null) {
    stages.push(
      checked(options.check, (refusal) => {
        refusedNow = true
        options.refused(refusal)
      })
    )
  }
  stages.push(sink(options.input, () => refusedNow))
  pipeline(stages as unknown as [Readable, Writable], (error) => {
    if (error === null || error === undefined) return options.done(null)
    const zlib = String((error as NodeJS.ErrnoException).code).startsWith('Z_')
    options.done(isHttpError(error) || !zlib ? error : httpError(400, 'malformed-gzip'))
  })
}
