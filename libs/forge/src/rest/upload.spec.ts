import type { RestUpload } from './upload'
import { createPromise } from '@hyperfrontend/immutable-api-utils/built-in-copy/promise'
import { setTimeout } from '@hyperfrontend/immutable-api-utils/built-in-copy/timers'
import { describe, expect, it, jest } from '@hyperfrontend/testing'
import { uploadOf } from './upload'

// note: A bound short enough for a case to wait on, as the upload's own event and not as a sleep.
const BOUND_MS = 20

// note: A bound the timed cases leave a wide margin below and above, so a slow machine does not turn them.
const SLOW_BOUND_MS = 400

/**
 * Builds a file of three bytes whose iterator is the one given.
 *
 * @param iterator - What the content's iteration answers.
 * @returns A file of three bytes in its media type.
 */
function fileOver(iterator: AsyncIterator<Uint8Array>): RestUpload {
  return { contentType: 'application/octet-stream', size: 3, content: () => ({ [Symbol.asyncIterator]: () => iterator }) }
}

/**
 * Waits as long as given.
 *
 * @param ms - How long, in milliseconds.
 * @returns Settles once that long has gone.
 */
function after(ms: number): Promise<void> {
  return createPromise<void>((resolve) => setTimeout(resolve, ms))
}

/**
 * Reads a body to its end, or to its failure.
 *
 * @param stream - The body.
 * @returns The bytes read, and the failure where there was one.
 */
async function readAll(stream: ReadableStream<Uint8Array>): Promise<{ bytes: number; failure: unknown }> {
  const reader = stream.getReader()
  let bytes = 0
  try {
    for (;;) {
      const { done, value } = await reader.read()
      if (done) return { bytes, failure: null }
      bytes += value.byteLength
    }
  } catch (failure) {
    return { bytes, failure }
  }
}

describe('uploadOf', () => {
  it('aborts the call once the content gives nothing for as long as the bound', async () => {
    const under = uploadOf(fileOver({ next: () => createPromise<IteratorResult<Uint8Array>>(() => undefined) }), BOUND_MS)
    await createPromise<void>((resolve) => under.signal.addEventListener('abort', () => resolve()))
    under.end()
    expect(under.signal.aborted).toBe(true)
  })

  it('lets an upload that keeps giving parts go on for longer than the bound', async () => {
    let given = 0
    const under = uploadOf(
      fileOver({
        next: async () => {
          await after(SLOW_BOUND_MS / 4)
          given += 1
          return given > 3 ? { done: true, value: undefined } : { done: false, value: new Uint8Array([given]) }
        },
      }),
      SLOW_BOUND_MS
    )
    const read = await readAll(under.stream)
    under.end()
    expect({ read, aborted: under.signal.aborted }).toEqual({ read: { bytes: 3, failure: null }, aborted: false })
  })

  it('waits as long as the bound again for the answer once the last part is given', async () => {
    const under = uploadOf(
      { contentType: 'application/octet-stream', size: 0, content: () => ({ [Symbol.asyncIterator]: () => ({ next: slowEnd }) }) },
      SLOW_BOUND_MS
    )
    await readAll(under.stream)
    await after(SLOW_BOUND_MS / 2)
    const early = under.signal.aborted
    await createPromise<void>((resolve) => under.signal.addEventListener('abort', () => resolve()))
    under.end()
    expect(early).toBe(false)
  })

  it('holds no failure before the file is read', () => {
    const under = uploadOf(fileOver({ next: async () => ({ done: true, value: undefined }) }), BOUND_MS)
    under.end()
    expect(under.failure()).toBeNull()
  })

  it('rejects content that cannot be read from the start, without quoting it and with no bound left behind', () => {
    const throwing: RestUpload = {
      contentType: 'application/octet-stream',
      size: 3,
      content: () => {
        throw new Error('/home/someone/secret.bin')
      },
    }
    expect(() => uploadOf(throwing, BOUND_MS)).toThrow(
      expect.objectContaining({ kind: 'unavailable', detail: 'asset-content', message: expect.not.stringContaining('secret') })
    )
  })

  it('ends the iteration of the content when the body is cancelled', async () => {
    const ended = jest.fn(async () => ({ done: true as const, value: undefined }))
    const under = uploadOf(fileOver({ next: async () => ({ done: true, value: undefined }), return: ended }), BOUND_MS)
    await under.stream.cancel()
    under.end()
    expect(ended).toHaveBeenCalledTimes(1)
  })

  it('ends the iteration of content the call never read to its end', async () => {
    const ended = jest.fn(async () => ({ done: true as const, value: undefined }))
    const under = uploadOf(fileOver({ next: async () => ({ done: false, value: new Uint8Array([1]) }), return: ended }), BOUND_MS)
    under.end()
    await after(0)
    expect(ended).toHaveBeenCalledTimes(1)
  })

  it('ends the iteration of content that gives more bytes than its size says', async () => {
    const ended = jest.fn(async () => ({ done: true as const, value: undefined }))
    const under = uploadOf(fileOver({ next: async () => ({ done: false, value: new Uint8Array(4) }), return: ended }), BOUND_MS)
    const read = await readAll(under.stream)
    under.end()
    expect({ failure: read.failure, ended: ended.mock.calls.length }).toEqual({
      failure: expect.objectContaining({ kind: 'refused', detail: 'asset-size' }),
      ended: 1,
    })
  })

  it('leaves content read to its end, or that failed, as it is', async () => {
    const ended = jest.fn(async () => ({ done: true as const, value: undefined }))
    const whole = uploadOf(fileOver({ next: oneThenDone(), return: ended }), BOUND_MS)
    await readAll(whole.stream)
    whole.end()
    const failing = uploadOf(fileOver({ next: () => Promise.reject(new Error('gone')), return: ended }), BOUND_MS)
    const read = await readAll(failing.stream)
    failing.end()
    expect({ failure: read.failure, ended: ended.mock.calls.length }).toEqual({
      failure: expect.objectContaining({ kind: 'unavailable', detail: 'asset-content' }),
      ended: 0,
    })
  })

  it('cancels a body whose content cannot be ended early', async () => {
    const under = uploadOf(fileOver({ next: async () => ({ done: true, value: undefined }) }), BOUND_MS)
    await expect(under.stream.cancel().finally(() => under.end())).resolves.toBeUndefined()
  })

  it('ends quietly where the content fails to end', async () => {
    const under = uploadOf(
      fileOver({ next: async () => ({ done: false, value: new Uint8Array([1]) }), return: () => Promise.reject(new Error('stuck')) }),
      BOUND_MS
    )
    await expect(under.stream.cancel().finally(() => under.end())).resolves.toBeUndefined()
  })
})

/**
 * The end of a file of no bytes, given after most of the bound.
 *
 * @returns The end of the iteration.
 */
async function slowEnd(): Promise<IteratorResult<Uint8Array>> {
  await after((SLOW_BOUND_MS * 3) / 4)
  return { done: true, value: undefined }
}

/**
 * The parts of a file of three bytes, given whole at once.
 *
 * @returns What each call of `next` answers.
 */
function oneThenDone(): () => Promise<IteratorResult<Uint8Array>> {
  let given = false
  return async () => {
    if (given) return { done: true, value: undefined }
    given = true
    return { done: false, value: new Uint8Array(3) }
  }
}
