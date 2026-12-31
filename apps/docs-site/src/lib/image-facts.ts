/** What an image file is, read from its first bytes. */
export interface ImageFacts {
  /** The container the bytes are written in */
  format: 'png' | 'jpeg' | 'gif' | 'webp'
  /** Width in pixels */
  width: number
  /** Height in pixels */
  height: number
}

/**
 * Read an unsigned big-endian integer.
 *
 * @param bytes - The file
 * @param at - Offset of the first byte
 * @param size - How many bytes the integer spans
 * @returns The integer
 */
function bigEndian(bytes: Uint8Array, at: number, size: number): number {
  let value = 0
  for (let index = 0; index < size; index++) value = value * 256 + (bytes[at + index] ?? 0)
  return value
}

/**
 * Read an unsigned little-endian integer.
 *
 * @param bytes - The file
 * @param at - Offset of the first byte
 * @param size - How many bytes the integer spans
 * @returns The integer
 */
function littleEndian(bytes: Uint8Array, at: number, size: number): number {
  let value = 0
  for (let index = size - 1; index >= 0; index--) value = value * 256 + (bytes[at + index] ?? 0)
  return value
}

/**
 * Whether the bytes at an offset spell an ASCII tag.
 *
 * @param bytes - The file
 * @param at - Offset of the first byte
 * @param tag - The characters expected there
 * @returns True when every character matches
 */
function spells(bytes: Uint8Array, at: number, tag: string): boolean {
  return [...tag].every((character, index) => bytes[at + index] === character.charCodeAt(0))
}

/**
 * The size of a JPEG, from the first start-of-frame segment.
 *
 * @param bytes - The file, starting with its SOI marker
 * @returns The facts, or null when no frame header is found
 */
function jpegFacts(bytes: Uint8Array): ImageFacts | null {
  let at = 2
  while (at + 9 < bytes.length) {
    if (bytes[at] !== 0xff) return null
    const marker = bytes[at + 1] ?? 0
    // why: SOF0 to SOF15 carry the frame size, except DHT (C4), JPG (C8) and DAC (CC), which share the range
    if (marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc)
      return { format: 'jpeg', height: bigEndian(bytes, at + 5, 2), width: bigEndian(bytes, at + 7, 2) }
    at += 2 + bigEndian(bytes, at + 2, 2)
  }
  return null
}

/**
 * The size of a WebP, from whichever of its three bitstream headers it carries.
 *
 * @param bytes - The file, starting with its RIFF header
 * @returns The facts, or null for a chunk this does not read
 */
function webpFacts(bytes: Uint8Array): ImageFacts | null {
  if (spells(bytes, 12, 'VP8X')) return { format: 'webp', width: littleEndian(bytes, 24, 3) + 1, height: littleEndian(bytes, 27, 3) + 1 }
  if (spells(bytes, 12, 'VP8L')) {
    const bits = littleEndian(bytes, 21, 4)
    return { format: 'webp', width: (bits & 0x3fff) + 1, height: ((bits >> 14) & 0x3fff) + 1 }
  }
  if (spells(bytes, 12, 'VP8 '))
    return { format: 'webp', width: littleEndian(bytes, 26, 2) & 0x3fff, height: littleEndian(bytes, 28, 2) & 0x3fff }
  return null
}

/**
 * Read an image's format and size from its header, without decoding it.
 *
 * @param bytes - The file's contents
 * @returns The facts, or null when the bytes are not a PNG, JPEG, GIF or WebP this can read
 * @example
 * ```typescript
 * imageFacts(readFileSync('public/cards/articles/x.jpg'))
 * // { format: 'jpeg', width: 1200, height: 630 }
 * ```
 */
export function imageFacts(bytes: Uint8Array): ImageFacts | null {
  if (bytes[0] === 0x89 && spells(bytes, 1, 'PNG') && spells(bytes, 12, 'IHDR'))
    return { format: 'png', width: bigEndian(bytes, 16, 4), height: bigEndian(bytes, 20, 4) }
  if (bytes[0] === 0xff && bytes[1] === 0xd8) return jpegFacts(bytes)
  if (spells(bytes, 0, 'GIF8')) return { format: 'gif', width: littleEndian(bytes, 6, 2), height: littleEndian(bytes, 8, 2) }
  if (spells(bytes, 0, 'RIFF') && spells(bytes, 8, 'WEBP')) return webpFacts(bytes)
  return null
}
