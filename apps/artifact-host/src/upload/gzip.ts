import { crc32, inflateRaw } from 'node:zlib'
import { createPromise } from '@hyperfrontend/immutable-api-utils/built-in-copy/promise'

/** What one gzip member decompresses to: the bytes, or why it was refused. */
export type Inflated = InflatedBytes | InflateRefused

/** A member that decompressed whole. */
export interface InflatedBytes {
  /** What it decompressed to. */
  readonly bytes: Uint8Array
}

/** A member that was refused. */
export interface InflateRefused {
  /** `too-large` past the bound, `invalid` for anything else. */
  readonly reason: 'too-large' | 'invalid'
}

/** What `inflateRaw` answers when asked for its engine. */
interface InflateInfo {
  /** The decompressed bytes. */
  readonly buffer: Buffer
  /** The engine, which counts the compressed bytes it read. */
  readonly engine: InflateEngine
}

/** The part of the engine read here. */
interface InflateEngine {
  /** How many compressed bytes the stream took before it ended. */
  readonly bytesWritten: number
}

/** The most bytes an upload may decompress to: 64 MiB. */
export const MAX_UNPACKED_BYTES = 67108864

// note: The ten bytes ahead of the deflate stream and the eight after it: magic, method, flags, time, XFL and OS; then CRC-32 and length.
const HEAD_BYTES = 10
const TRAILER_BYTES = 8

/**
 * Reads a little-endian unsigned 32-bit number.
 *
 * @param bytes - The buffer.
 * @param at - Where the number starts.
 * @returns The number.
 */
function readUint32(bytes: Uint8Array, at: number): number {
  return (
    ((bytes[at] as number) | ((bytes[at + 1] as number) << 8) | ((bytes[at + 2] as number) << 16) | ((bytes[at + 3] as number) << 24)) >>> 0
  )
}

/**
 * Decompresses exactly one gzip member as `npm pack` writes it: the magic, deflate, a flags byte of 0 (no extra field, name, comment or header
 * check), then a deflate stream that ends eight bytes before the body does, followed by the CRC-32 of the output and its length. The time,
 * XFL and OS bytes are not read. Decompression runs off the event loop and stops at {@link MAX_UNPACKED_BYTES}.
 *
 * @param body - The upload's bytes.
 * @returns The decompressed bytes, `too-large` past the bound, or `invalid` for anything that is not one such member.
 *
 * @example Refusing a member with a name field
 * ```typescript
 * await inflateOne(Uint8Array.of(0x1f, 0x8b, 8, 8, 0, 0, 0, 0, 0, 3)) // => { reason: 'invalid' }
 * ```
 */
export function inflateOne(body: Uint8Array): Promise<Inflated> {
  const framed = body.length >= HEAD_BYTES + TRAILER_BYTES && body[0] === 0x1f && body[1] === 0x8b && body[2] === 8 && body[3] === 0
  if (!framed) {
    return createPromise((resolve) => resolve({ reason: 'invalid' }))
  }
  const deflated = body.subarray(HEAD_BYTES, body.length - TRAILER_BYTES)
  return createPromise((resolve) => {
    inflateRaw(deflated, { info: true, maxOutputLength: MAX_UNPACKED_BYTES }, (error, result) => {
      if (error !== null) {
        resolve({ reason: 'code' in error && error.code === 'ERR_BUFFER_TOO_LARGE' ? 'too-large' : 'invalid' })
        return
      }
      const { buffer, engine } = result as unknown as InflateInfo
      const trailer = body.length - TRAILER_BYTES
      const whole =
        engine.bytesWritten === deflated.length &&
        readUint32(body, trailer) === crc32(buffer) &&
        readUint32(body, trailer + 4) === buffer.length % 4294967296
      resolve(whole ? { bytes: buffer } : { reason: 'invalid' })
    })
  })
}
