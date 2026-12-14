import { describe, expect, it } from '@hyperfrontend/testing'
import { readBounded } from './s3-read'

/** Whether a body's reader cancelled it. */
interface Cancellation {
  /** `true` once the body was cancelled. */
  seen: boolean
}

/**
 * Builds an answer whose body is the chunks given, in order.
 *
 * @param chunks - The body's pieces, as text.
 * @returns An answer of status 200 whose body streams those pieces and ends.
 */
function answerOf(...chunks: readonly string[]): Response {
  return new Response(
    new ReadableStream<Uint8Array>({
      start: (controller) => {
        for (const chunk of chunks) controller.enqueue(Buffer.from(chunk))
        controller.close()
      },
    })
  )
}

/**
 * Builds an answer whose body never ends, as a hostile store's may not, and which notes when its reader is cancelled.
 *
 * @param cancelled - Marked once the reader cancels the body.
 * @returns The answer: kilobytes of `x` for as long as it is read.
 */
function endlessAnswer(cancelled: Cancellation): Response {
  return new Response(
    new ReadableStream<Uint8Array>({
      pull: (controller) => controller.enqueue(Buffer.alloc(1024, 0x78)),
      cancel: () => {
        cancelled.seen = true
      },
    })
  )
}

/**
 * Reads how a read was refused.
 *
 * @param read - A read, started.
 * @returns The rejection's message, or `null` when it resolved.
 */
async function refusalOf(read: Promise<unknown>): Promise<string | null> {
  return read.then(
    () => null,
    (error: Error) => error.message
  )
}

describe('readBounded', () => {
  it('reads an answer without a body as the empty text', async () => {
    expect(await readBounded(new Response(null), 8, 'refuse')).toBe('')
  })

  it('joins the pieces of a body under the bound', async () => {
    expect(await readBounded(answerOf('<List', 'Result/>'), 64, 'refuse')).toBe('<ListResult/>')
  })

  it('reads a body of exactly the bound whole', async () => {
    expect(await readBounded(answerOf('abcd', 'efgh'), 8, 'refuse')).toBe('abcdefgh')
  })

  it('refuses a body one byte over the bound', async () => {
    expect(await refusalOf(readBounded(answerOf('abcd', 'efghi'), 8, 'refuse'))).toBe('backup-store-answer-too-large')
  })

  it('keeps the bytes before the bound when told to cut', async () => {
    expect(await readBounded(answerOf('abcd', 'efghij'), 6, 'cut')).toBe('abcdef')
  })

  it('stops reading a body that never ends once it passes the bound, and cancels it', async () => {
    const cancelled: Cancellation = { seen: false }
    const text = await readBounded(endlessAnswer(cancelled), 4096, 'cut')
    expect({ length: text.length, cancelled: cancelled.seen }).toEqual({ length: 4096, cancelled: true })
  })

  it('refuses a body that never ends, and cancels it', async () => {
    const cancelled: Cancellation = { seen: false }
    const refusal = await refusalOf(readBounded(endlessAnswer(cancelled), 4096, 'refuse'))
    expect({ refusal, cancelled: cancelled.seen }).toEqual({ refusal: 'backup-store-answer-too-large', cancelled: true })
  })
})
