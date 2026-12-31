import { describe, expect, it } from 'vitest'
import { imageFacts } from './image-facts'

/**
 * Bytes spelled out from ASCII text.
 *
 * @param text - The characters to encode
 * @returns One byte per character
 */
function ascii(text: string): number[] {
  return [...text].map((character) => character.charCodeAt(0))
}

/**
 * An integer as bytes, most significant first.
 *
 * @param value - The integer
 * @param size - How many bytes to write
 * @returns The bytes
 */
function big(value: number, size: number): number[] {
  return Array.from({ length: size }, (_, index) => (value >> (8 * (size - 1 - index))) & 0xff)
}

/**
 * An integer as bytes, least significant first.
 *
 * @param value - The integer
 * @param size - How many bytes to write
 * @returns The bytes
 */
function little(value: number, size: number): number[] {
  return big(value, size).reverse()
}

/** The header of a WebP file, before its first chunk's name. */
const RIFF = [...ascii('RIFF'), 0, 0, 0, 0, ...ascii('WEBP')]

/** The start of a JPEG, and an APP0 segment a frame header has to be found past. */
const JPEG_START = [0xff, 0xd8, 0xff, 0xe0, ...big(6, 2), 0, 0, 0, 0]

describe('imageFacts', () => {
  it.each([
    ['a PNG', [0x89, ...ascii('PNG'), 0x0d, 0x0a, 0x1a, 0x0a, ...big(13, 4), ...ascii('IHDR'), ...big(37, 4), ...big(19, 4)], 'png'],
    ['a JPEG', [...JPEG_START, 0xff, 0xc0, ...big(17, 2), 8, ...big(19, 2), ...big(37, 2), 3], 'jpeg'],
    ['a GIF', [...ascii('GIF89a'), ...little(37, 2), ...little(19, 2)], 'gif'],
    ['a lossy WebP', [...RIFF, ...ascii('VP8 '), ...little(10, 4), 0, 0, 0, 0x9d, 0x01, 0x2a, ...little(37, 2), ...little(19, 2)], 'webp'],
    ['a lossless WebP', [...RIFF, ...ascii('VP8L'), ...little(5, 4), 0x2f, ...little(36 | (18 << 14), 4)], 'webp'],
    ['an extended WebP', [...RIFF, ...ascii('VP8X'), ...little(10, 4), 0, 0, 0, 0, ...little(36, 3), ...little(18, 3)], 'webp'],
  ] as const)('reads the format and size of %s', (_name, bytes, format) => {
    expect(imageFacts(Uint8Array.from(bytes))).toEqual({ format, width: 37, height: 19 })
  })

  it('reads nothing from bytes that are not an image', () => {
    expect(imageFacts(Uint8Array.from(ascii('<!DOCTYPE html>')))).toBeNull()
  })

  it('reads nothing from a WebP whose first chunk it does not know', () => {
    expect(imageFacts(Uint8Array.from([...RIFF, ...ascii('ABCD'), 0, 0, 0, 0]))).toBeNull()
  })

  it('reads nothing from a JPEG whose segments break off before a frame header', () => {
    expect(imageFacts(Uint8Array.from([...JPEG_START, 0x12, 0x34, ...new Array<number>(12).fill(0)]))).toBeNull()
  })

  it('reads nothing from a JPEG that ends before a frame header', () => {
    expect(imageFacts(Uint8Array.from(JPEG_START))).toBeNull()
  })
})
