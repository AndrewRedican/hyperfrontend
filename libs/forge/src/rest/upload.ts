/* lint-disable workspace/lib-require-jsdoc-example */
import type { ForgeError } from '../error'
import { clearTimeout, setTimeout } from '@hyperfrontend/immutable-api-utils/built-in-copy/timers'
import { forgeError } from '../error'

/** A file sent as the body of a call. */
export interface RestUpload {
  /** The media type the host serves it as. */
  readonly contentType: string
  /** How many bytes it is, sent as the body's length. */
  readonly size: number
  /** The bytes, from the start, each time it is called. */
  readonly content: () => AsyncIterable<Uint8Array>
}

/** One upload under way: its body, what aborts it, and why it failed on this side. */
export interface UploadUnderWay {
  /** The body, read once. */
  readonly stream: ReadableStream<Uint8Array>
  /** Aborts the call once the upload goes too long without progress. */
  readonly signal: AbortSignal
  /** The failure of the file's content, or null while there is none. */
  failure(): ForgeError | null
  /** Stops the bound and ends the content where it was not read to its end, once the answer is read or the call failed. */
  end(): void
}

/**
 * Starts an upload: a stream over the file's content that checks it gives as many bytes as its size says, and a bound that aborts the
 * call once `fetch` goes too long without reading the next part, the time the content takes to give it included, and as long again
 * after the last part for the answer.
 *
 * @param upload - The file.
 * @param progressMs - How long the upload may go without progress, in milliseconds.
 * @returns The upload under way.
 * @throws {ForgeError} `unavailable` where the content cannot be read from the start at all.
 */
export function uploadOf(upload: RestUpload, progressMs: number): UploadUnderWay {
  let iterator: AsyncIterator<Uint8Array>
  try {
    iterator = upload.content()[Symbol.asyncIterator]()
  } catch {
    // why: what the content threw is the caller's own and may hold a path or a secret, so it is not quoted
    throw contentFailed()
  }
  // why: fetch leaves a body it never read to its end alone, on a refused connection, an early answer or a redirect, so a file stays open unless it is ended here
  let finished = false
  const close = async (): Promise<void> => {
    if (finished) return
    finished = true
    try {
      await iterator.return?.()
    } catch {
      // note: the content's failure to end is nothing the call can act on.
    }
  }
  const controller = new AbortController()
  const abort = (): void => controller.abort()
  let timer = setTimeout(abort, progressMs)
  const touch = (): void => {
    clearTimeout(timer)
    timer = setTimeout(abort, progressMs)
  }
  let failure: ForgeError | null = null
  let sent = 0
  const stream = new ReadableStream<Uint8Array>({
    async pull(body) {
      touch()
      let next: IteratorResult<Uint8Array>
      try {
        next = await iterator.next()
      } catch {
        finished = true
        failure = contentFailed()
        body.error(failure)
        return
      }
      touch()
      sent += next.done === true ? 0 : next.value.byteLength
      if (sent > upload.size || (next.done === true && sent !== upload.size)) {
        failure = forgeError('refused', `The file's content does not hold the ${upload.size} bytes its size says.`, {
          detail: 'asset-size',
        })
        body.error(failure)
        await close()
        return
      }
      if (next.done === true) {
        finished = true
        body.close()
      } else {
        body.enqueue(next.value)
      }
    },
    cancel: close,
  })
  const end = (): void => {
    clearTimeout(timer)
    void close()
  }
  return { stream, signal: controller.signal, failure: () => failure, end }
}

/**
 * The failure of a file's content, told without what it threw.
 *
 * @returns The error an upload rejects with.
 */
function contentFailed(): ForgeError {
  return forgeError('unavailable', "The file's content failed while it was sent.", { detail: 'asset-content' })
}
