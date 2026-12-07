import type { InflatedBytes } from './gzip'
import { createUint8Array, uint8ArrayOf } from '@hyperfrontend/immutable-api-utils/built-in-copy/typed-arrays'
import { describe, expect, it } from '@hyperfrontend/testing'
import { gzipOf } from './__test-utils__/tar-writer'
import { MAX_UNPACKED_BYTES, inflateOne } from './gzip'

// note: Bytes that compress to far less than they are, so a member past the bound stays small.
const TEXT = Buffer.from('a tar, as text, stands in for any bytes here\n'.repeat(40))

describe('inflateOne', () => {
  it('decompresses one member as npm frames it', async () => {
    expect(await inflateOne(gzipOf(TEXT))).toEqual({ bytes: Buffer.from(TEXT) })
  })

  it('decompresses an empty member', async () => {
    expect(await inflateOne(gzipOf(createUint8Array(0)))).toEqual({ bytes: Buffer.alloc(0) })
  })

  it.each([
    ['a body shorter than a header and a trailer', uint8ArrayOf(0x1f, 0x8b, 8, 0)],
    ['another magic', Buffer.concat([uint8ArrayOf(0x1f, 0x8c), gzipOf(TEXT).subarray(2)])],
    ['another method', Buffer.concat([uint8ArrayOf(0x1f, 0x8b, 9), gzipOf(TEXT).subarray(3)])],
    ['a name field', gzipOf(TEXT, { flags: 8, extra: Buffer.from('a.tar\0') })],
    ['a header check', gzipOf(TEXT, { flags: 2, extra: uint8ArrayOf(0, 0) })],
    ['an extra field', gzipOf(TEXT, { flags: 4, extra: uint8ArrayOf(0, 0) })],
    ['a comment', gzipOf(TEXT, { flags: 16, extra: Buffer.from('c\0') })],
    ['a wrong CRC-32', gzipOf(TEXT, { crc: 1 })],
    ['a wrong length', gzipOf(TEXT, { length: TEXT.length + 1 })],
    ['trailing zeros', gzipOf(TEXT, { trailing: createUint8Array(8) })],
    ['trailing bytes', gzipOf(TEXT, { trailing: Buffer.from('garbage') })],
    ['a second member', Buffer.concat([gzipOf(TEXT), gzipOf(TEXT)])],
    ['two members splitting the bytes', Buffer.concat([gzipOf(TEXT.subarray(0, 100)), gzipOf(TEXT.subarray(100))])],
    ['a stream that is not deflate', Buffer.concat([gzipOf(TEXT).subarray(0, 10), uint8ArrayOf(0xff, 0xff, 1), createUint8Array(8)])],
    ['a stream cut short', Buffer.concat([gzipOf(TEXT).subarray(0, 20), gzipOf(TEXT).subarray(-8)])],
  ])('refuses %s', async (_name, body) => {
    expect(await inflateOne(body)).toEqual({ reason: 'invalid' })
  })

  it('stops a member that decompresses past 64 MiB', async () => {
    expect(await inflateOne(gzipOf(createUint8Array(MAX_UNPACKED_BYTES + 1)))).toEqual({ reason: 'too-large' })
  })

  it('takes a member that decompresses to exactly 64 MiB', async () => {
    expect(((await inflateOne(gzipOf(createUint8Array(MAX_UNPACKED_BYTES)))) as InflatedBytes).bytes.length).toBe(MAX_UNPACKED_BYTES)
  })
})
