import { createHash } from 'node:crypto'
import { deflateSync } from 'node:zlib'
import { floor } from '@hyperfrontend/immutable-api-utils/built-in-copy/math'

/** The object types of a pack entry. */
export const TYPES = { commit: 1, tree: 2, blob: 3, tag: 4, ofsDelta: 6, refDelta: 7 } as const

/**
 * Frames a payload as a pkt-line.
 *
 * @param payload - The line's text or bytes.
 * @returns Four hexadecimal digits of the length, the four included, then the payload.
 *
 * @example A command line
 * ```typescript
 * pktLine('shallow 0123...\n')
 * ```
 */
export function pktLine(payload: string | Buffer): Buffer {
  const bytes = typeof payload === 'string' ? Buffer.from(payload) : payload
  return Buffer.concat([Buffer.from((bytes.length + 4).toString(16).padStart(4, '0')), bytes])
}

/** A flush packet. */
export const FLUSH = Buffer.from('0000')

/**
 * Writes the varint of a size as a pack's entry header writes it: the type in bits 4 to 6, the low four bits of the size, then 7 bits a byte.
 *
 * @param type - One of `TYPES`.
 * @param size - The declared size.
 * @returns The header's bytes.
 *
 * @example A blob of 1 GiB
 * ```typescript
 * entryHeader(TYPES.blob, 1073741824)
 * ```
 */
export function entryHeader(type: number, size: number): Buffer {
  const bytes = [(type << 4) | (size % 16)]
  let rest = floor(size / 16)
  while (rest > 0) {
    bytes[bytes.length - 1] = (bytes[bytes.length - 1] as number) | 128
    bytes.push(rest % 128)
    rest = floor(rest / 128)
  }
  return Buffer.from(bytes)
}

/**
 * Writes the distance back to an `OFS_DELTA`'s base.
 *
 * @param back - The distance in bytes.
 * @returns Its bytes, big-endian groups of 7 bits with 1 added before each further group.
 *
 * @example A distance of 100 bytes
 * ```typescript
 * ofsDistance(100)
 * ```
 */
export function ofsDistance(back: number): Buffer {
  const bytes = [back % 128]
  let rest = floor(back / 128)
  while (rest > 0) {
    rest -= 1
    bytes.unshift(128 | (rest % 128))
    rest = floor(rest / 128)
  }
  return Buffer.from(bytes)
}

/**
 * Writes a delta's header: the base's size and the result's, each 7 bits a byte, least significant first.
 *
 * @param sizes - The base's size, then the result's.
 * @returns The bytes.
 *
 * @example A delta to 100 MiB
 * ```typescript
 * deltaSizes(1048576, 104857600)
 * ```
 */
export function deltaSizes(...sizes: readonly number[]): Buffer {
  const bytes: number[] = []
  for (const size of sizes) {
    let rest = size
    do {
      const low = rest % 128
      rest = floor(rest / 128)
      bytes.push(rest > 0 ? low | 128 : low)
    } while (rest > 0)
  }
  return Buffer.from(bytes)
}

/**
 * Builds a pack: its header, the entries as given and a trailer of the SHA-1 of what precedes it.
 *
 * @param entries - The entries, each its header and its deflated data.
 * @param count - The count the header declares; the entries' when omitted.
 * @returns The pack's bytes, trailer included.
 *
 * @example A pack of one blob
 * ```typescript
 * packOf([Buffer.concat([entryHeader(TYPES.blob, 5), deflateSync('hello')])])
 * ```
 */
export function packOf(entries: readonly Buffer[], count = entries.length): Buffer {
  const header = Buffer.alloc(12)
  header.write('PACK', 0, 'latin1')
  header.writeUInt32BE(2, 4)
  header.writeUInt32BE(count, 8)
  const body = Buffer.concat([header, ...entries])
  return Buffer.concat([body, createHash('sha1').update(body).digest()])
}

/**
 * Builds one entry: its header, then its data deflated.
 *
 * @param type - One of `TYPES`.
 * @param data - The data, before deflation.
 * @param extra - What follows the header for a delta: the distance or the base's id.
 * @param declared - The size the header declares; the data's when omitted.
 * @returns The entry's bytes.
 *
 * @example A blob
 * ```typescript
 * entryOf(TYPES.blob, Buffer.from('hello'))
 * ```
 */
export function entryOf(type: number, data: Buffer, extra: Buffer = Buffer.alloc(0), declared = data.length): Buffer {
  return Buffer.concat([entryHeader(type, declared), extra, deflateSync(data)])
}

/**
 * Builds the commands of a push: shallow lines, the first command with its capabilities after a NUL, the rest, a flush and, with
 * `push-options`, the options and their flush.
 *
 * @param commands - Each `<old> <new> <ref>`.
 * @param capabilities - The first command's capabilities.
 * @param shallow - The shallow roots' ids.
 * @param options - Push options, when the capabilities hold `push-options`.
 * @returns The commands' bytes.
 *
 * @example One command
 * ```typescript
 * commandsOf([`${'0'.repeat(40)} ${id} refs/heads/main`], ['report-status'])
 * ```
 */
export function commandsOf(
  commands: readonly string[],
  capabilities: readonly string[],
  shallow: readonly string[] = [],
  options: readonly string[] = []
): Buffer {
  return Buffer.concat([
    ...shallow.map((id) => pktLine(`shallow ${id}\n`)),
    ...commands.map((command, index) => pktLine(index === 0 ? `${command}\0${capabilities.join(' ')}\n` : `${command}\n`)),
    FLUSH,
    ...(options.length > 0 ? [...options.map((option) => pktLine(`${option}\n`)), FLUSH] : []),
  ])
}
