import { PassThrough, Readable, Writable } from 'node:stream'
import { gzipSync } from 'node:zlib'
import { describe, expect, it, jest } from '@hyperfrontend/testing'
import { capped, feed } from './feed'

/**
 * Feeds a source to an input and waits for the end.
 *
 * @param source - The body.
 * @param input - The child's input.
 * @param gzip - Whether the body is gzip.
 * @returns The error the feed ended with, or `null`.
 */
function fed(source: Readable, input: Writable, gzip = false): Promise<Error | null> {
  return new Promise((resolve) => feed({ source, gzip, inflatedLimit: 100, input, check: null, refused: jest.fn(), done: resolve }))
}

describe('feed', () => {
  it('writes the body to the input', async () => {
    const input = new PassThrough()
    const chunks: Buffer[] = []
    input.on('data', (chunk: Buffer) => chunks.push(chunk))
    const error = await fed(Readable.from([Buffer.from('abc')]), input)
    expect({ error, text: Buffer.concat(chunks).toString() }).toEqual({ error: null, text: 'abc' })
  })

  it('reads the rest of the body once the input is gone', async () => {
    const input = new PassThrough()
    input.destroy()
    expect(await fed(Readable.from([Buffer.from('a'), Buffer.from('b')]), input)).toBeNull()
  })

  it('lets go of a write the input never took once the input closes', async () => {
    const input = new Writable({ highWaterMark: 1, write: () => undefined })
    const done = fed(Readable.from([Buffer.from('abc'), Buffer.from('def')]), input)
    await new Promise((resolve) => setImmediate(resolve))
    input.destroy()
    expect(await done).toBeNull()
  })

  it('waits for the input to drain', async () => {
    const taken: string[] = []
    const input = new Writable({
      highWaterMark: 1,
      write: (chunk: Buffer, _encoding, callback) => (taken.push(chunk.toString()), setImmediate(callback)),
    })
    await fed(Readable.from([Buffer.from('abc'), Buffer.from('def')]), input)
    expect(taken).toEqual(['abc', 'def'])
  })

  it('answers 413 past the cap after inflation', async () => {
    expect(await fed(Readable.from([gzipSync(Buffer.alloc(1000))]), new PassThrough(), true)).toEqual(
      expect.objectContaining({ status: 413, code: 'body-too-large' })
    )
  })

  it('answers 400 malformed-gzip for a body that is no gzip', async () => {
    expect(await fed(Readable.from([Buffer.from('not gzip')]), new PassThrough(), true)).toEqual(
      expect.objectContaining({ status: 400, code: 'malformed-gzip' })
    )
  })

  it('passes any other failure of the body on', async () => {
    const source = new Readable({ read: () => source.destroy(new Error('client went away')) })
    expect(await fed(source, new PassThrough())).toEqual(expect.objectContaining({ message: 'client went away' }))
  })
})

describe('capped', () => {
  it('passes a body within its cap', async () => {
    const chunks: Buffer[] = []
    const stage = capped(3)
    stage.on('data', (chunk: Buffer) => chunks.push(chunk))
    stage.end(Buffer.from('abc'))
    await new Promise((resolve) => stage.on('end', resolve))
    expect(Buffer.concat(chunks).toString()).toBe('abc')
  })
})
