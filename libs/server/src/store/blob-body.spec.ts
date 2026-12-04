import { Readable, Writable } from 'node:stream'
import { describe, expect, it } from '@hyperfrontend/testing'
import { collectBody, digestOf, discardBody, readBody } from './blob-body'
import { isStoreError } from './store-error'

// note: The published SHA-256 test vectors of the empty message and of "abc".
const SHA_EMPTY = 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855'
const SHA_ABC = 'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad'

/** A sink that keeps what it is given. */
interface Kept {
  /** The sink to hand to a read. */
  readonly sink: Writable
  /** What the sink took, as text. */
  text(): string
}

/**
 * Builds a sink that keeps what it is given.
 *
 * @returns The sink and a reading of what it took.
 */
const keeping = (): Kept => {
  const chunks: Buffer[] = []
  const sink = new Writable({
    write: (chunk: Buffer, _encoding, done) => {
      chunks.push(chunk)
      done()
    },
  })
  return { sink, text: () => Buffer.concat(chunks).toString('utf8') }
}

/**
 * Builds a sink whose every write fails.
 *
 * @param code - The system's code of the failure.
 * @returns The sink.
 */
const failing = (code: string): Writable =>
  new Writable({ write: (_chunk, _encoding, done) => done(Object.assign(new Error(`${code}: write failed`), { code })) })

/**
 * Builds a stream of byte chunks.
 *
 * @param chunks - The text of each chunk.
 * @returns The stream.
 */
const chunked = (...chunks: string[]): Readable =>
  Readable.from(
    chunks.map((chunk) => Buffer.from(chunk)),
    { objectMode: false }
  )

/**
 * Builds a stream that yields some chunks and then fails.
 *
 * @param failure - What the stream fails with.
 * @param chunks - The text of each chunk it yields first.
 * @returns The stream.
 */
const breaking = (failure: Error, ...chunks: string[]): Readable => {
  const pending = [...chunks]
  const stream: Readable = new Readable({
    read: () => {
      const chunk = pending.shift()
      if (chunk === undefined) {
        stream.destroy(failure)
      } else {
        stream.push(Buffer.from(chunk))
      }
    },
  })
  return stream
}

/**
 * Settles a read into what it rejected with.
 *
 * @param reading - The call under test.
 * @returns The code of a store's failure, the rejection itself when it is anything else, or `resolved`.
 */
const rejection = async (reading: Promise<unknown>): Promise<unknown> => {
  try {
    await reading
  } catch (error) {
    return isStoreError(error) ? error.code : error
  }
  return 'resolved'
}

describe('digestOf', () => {
  it('computes the SHA-256 of bytes in lower-case hexadecimal', () => {
    expect([digestOf(Buffer.from('abc')), digestOf(new Uint8Array(0))]).toEqual([SHA_ABC, SHA_EMPTY])
  })
})

describe('discardBody', () => {
  it('destroys a stream that will not be read', () => {
    const body = chunked('never read')
    discardBody(body)
    expect(body.destroyed).toBe(true)
  })

  it.each([[new Uint8Array(3)], ['text'], [undefined], [null]])('leaves the body %s alone', (body) => {
    expect(() => discardBody(body)).not.toThrow()
  })
})

describe('readBody', () => {
  it('reads a body of several chunks into the sink with its digest and its size', async () => {
    const kept = keeping()
    const reading = await readBody(chunked('a', 'b', 'c'), 3, kept.sink)
    expect({ reading, written: kept.text() }).toEqual({ reading: { digest: SHA_ABC, size: 3 }, written: 'abc' })
  })

  it('reads bytes into the sink with their digest and their size', async () => {
    const kept = keeping()
    const reading = await readBody(new Uint8Array([0x61, 0x62, 0x63]), 3, kept.sink)
    expect({ reading, written: kept.text() }).toEqual({ reading: { digest: SHA_ABC, size: 3 }, written: 'abc' })
  })

  it('reads a view at an offset of a larger buffer by its own bytes', async () => {
    const kept = keeping()
    await readBody(Buffer.from('..abc..').subarray(2, 5), 3, kept.sink)
    expect(kept.text()).toBe('abc')
  })

  it('reads an empty body', async () => {
    expect(await readBody(new Uint8Array(0), 1, keeping().sink)).toEqual({ digest: SHA_EMPTY, size: 0 })
  })

  it('ends the sink with the body', async () => {
    const kept = keeping()
    await readBody(chunked('abc'), 3, kept.sink)
    expect(kept.sink.writableFinished).toBe(true)
  })

  it('refuses a body where a chunk crosses the bound', async () => {
    expect(await rejection(readBody(chunked('ab', 'cd'), 3, keeping().sink))).toBe('store-value-too-large')
  })

  it('gives the sink nothing of the chunk that crossed the bound', async () => {
    const kept = keeping()
    await rejection(readBody(chunked('ab', 'cd'), 3, kept.sink))
    expect(kept.text()).toBe('ab')
  })

  it('refuses bytes over the bound', async () => {
    expect(await rejection(readBody(new Uint8Array(4), 3, keeping().sink))).toBe('store-value-too-large')
  })

  it('destroys the body and the sink of a refused body', async () => {
    const kept = keeping()
    const body = chunked('ab', 'cd', 'ef')
    await rejection(readBody(body, 3, kept.sink))
    expect([body.destroyed, kept.sink.destroyed]).toEqual([true, true])
  })

  it('passes on the failure of a stream that errors before its first chunk', async () => {
    const failure = new Error('the upload was cut')
    expect(await rejection(readBody(breaking(failure), 16, keeping().sink))).toBe(failure)
  })

  it('passes on the failure of a stream that errors after its first chunk', async () => {
    const failure = new Error('the upload was cut')
    expect(await rejection(readBody(breaking(failure, 'ab'), 16, keeping().sink))).toBe(failure)
  })

  it('destroys the sink when the body fails', async () => {
    const kept = keeping()
    await rejection(readBody(breaking(new Error('the upload was cut'), 'ab'), 16, kept.sink))
    expect(kept.sink.destroyed).toBe(true)
  })

  it('passes on a body that closed before its end as it is', async () => {
    const body = new Readable({ read: () => undefined })
    const reading = rejection(readBody(body, 16, keeping().sink))
    body.destroy()
    expect(await reading).toEqual(expect.objectContaining({ code: 'ERR_STREAM_PREMATURE_CLOSE' }))
  })

  it('maps a sink that fails for want of space to store-full', async () => {
    expect(await rejection(readBody(chunked('abc'), 16, failing('ENOSPC')))).toBe('store-full')
  })

  it('maps any other failure of the sink to store-failed', async () => {
    expect(await rejection(readBody(chunked('abc'), 16, failing('EIO')))).toBe('store-failed')
  })

  it('destroys the body when the sink fails', async () => {
    const body = chunked('abc', 'def')
    await rejection(readBody(body, 16, failing('EIO')))
    expect(body.destroyed).toBe(true)
  })

  it.each([[['text', 'chunks']], [[7]], [[{ not: 'bytes' }]]])('refuses a stream that yields %s', async (chunks) => {
    expect(await rejection(readBody(Readable.from(chunks), 16, keeping().sink))).toBe('store-argument-invalid')
  })

  it.each([['text'], [undefined], [null], [new ArrayBuffer(3)], [{ pipe: () => undefined }]])('refuses the body %s', async (body) => {
    expect(await rejection(readBody(body as unknown as Uint8Array, 16, keeping().sink))).toBe('store-argument-invalid')
  })

  it('destroys the sink of a body that is neither bytes nor a stream', async () => {
    const kept = keeping()
    await rejection(readBody('text' as unknown as Uint8Array, 16, kept.sink))
    expect(kept.sink.destroyed).toBe(true)
  })
})

describe('collectBody', () => {
  it('collects a stream into one array of bytes', async () => {
    expect(Buffer.from(await collectBody(chunked('ab', 'c', 'def'), 6)).toString()).toBe('abcdef')
  })

  it('collects bytes into a copy on a buffer of its own', async () => {
    const given = Buffer.from('abc')
    const collected = await collectBody(given, 3)
    given.fill(0x78)
    expect([Buffer.from(collected).toString(), collected.byteOffset, collected.buffer.byteLength]).toEqual(['abc', 0, 3])
  })

  it('refuses a stream where it passes the limit', async () => {
    expect(await rejection(collectBody(chunked('ab', 'cd'), 3))).toBe('store-value-too-large')
  })

  it('passes on the failure of the stream', async () => {
    const failure = new Error('the file is gone')
    expect(await rejection(collectBody(breaking(failure, 'ab'), 16))).toBe(failure)
  })

  it('refuses a body that is neither bytes nor a stream', async () => {
    expect(await rejection(collectBody(7 as unknown as Uint8Array, 16))).toBe('store-argument-invalid')
  })
})
