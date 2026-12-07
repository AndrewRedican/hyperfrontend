import { crc32, deflateRawSync } from 'node:zlib'
import { ceil } from '@hyperfrontend/immutable-api-utils/built-in-copy/math'
import { entries } from '@hyperfrontend/immutable-api-utils/built-in-copy/object'
import { createUint8Array, uint8ArrayOf } from '@hyperfrontend/immutable-api-utils/built-in-copy/typed-arrays'

/** A field of a ustar header, by its name in the format. */
export type FieldName =
  | 'name'
  | 'mode'
  | 'uid'
  | 'gid'
  | 'size'
  | 'mtime'
  | 'checksum'
  | 'type'
  | 'linkname'
  | 'magic'
  | 'version'
  | 'uname'
  | 'gname'
  | 'devmajor'
  | 'devminor'
  | 'prefix'
  | 'tail'

/** How one entry of an archive is written, beyond its path and body. */
export interface EntryOptions {
  /** The type byte, one character; `0` when omitted. */
  readonly type?: string
  /** The prefix field; the path stays whole in the name field when omitted. */
  readonly prefix?: string
  /** The size the header declares; the body's length when omitted. */
  readonly size?: number
  /** Bytes written over a field as they are, padded with NUL to the field's length, before the checksum is computed. */
  readonly raw?: Readonly<Partial<Record<FieldName, string | Uint8Array>>>
  /** The checksum: computed when omitted, one more than the true sum with `wrong`. */
  readonly checksum?: 'wrong'
  /** The byte the body is padded with to its block; NUL when omitted. */
  readonly padding?: number
}

/** How the end of an archive is written. */
export interface TarOptions {
  /** How many zero blocks end it; two when omitted. */
  readonly end?: number
  /** Bytes after the zero blocks. */
  readonly trailing?: Uint8Array
}

/** How a gzip member is framed. */
export interface GzipOptions {
  /** The flags byte; 0 when omitted, as npm writes it. */
  readonly flags?: number
  /** Bytes between the ten-byte header and the deflate stream, such as a name field. */
  readonly extra?: Uint8Array
  /** Bytes after the member's trailer. */
  readonly trailing?: Uint8Array
  /** A CRC-32 to write in place of the true one. */
  readonly crc?: number
  /** A length to write in place of the true one. */
  readonly length?: number
}

/** The mtime npm writes on every entry: 1985-10-26 08:15:00. */
export const NPM_MTIME = 499162500

// note: Each field's offset and length in a header.
const FIELDS: Readonly<Record<FieldName, readonly [number, number]>> = {
  name: [0, 100],
  mode: [100, 8],
  uid: [108, 8],
  gid: [116, 8],
  size: [124, 12],
  mtime: [136, 12],
  checksum: [148, 8],
  type: [156, 1],
  linkname: [157, 100],
  magic: [257, 6],
  version: [263, 2],
  uname: [265, 32],
  gname: [297, 32],
  devmajor: [329, 8],
  devminor: [337, 8],
  prefix: [345, 155],
  tail: [500, 12],
}

/**
 * Writes a number as npm writes a numeric field: octal digits filling the field but its last two bytes, then a space and a NUL.
 *
 * @param value - The number.
 * @param length - The field's length.
 * @returns The field's text.
 */
export function octal(value: number, length: number): string {
  return `${value.toString(8).padStart(length - 2, '0')} \0`
}

/**
 * Writes text or bytes into a field, NUL padded and cut to its length.
 *
 * @param header - The header block.
 * @param field - Which field of the header is written.
 * @param value - What to write.
 */
function put(header: Uint8Array, field: FieldName, value: string | Uint8Array): void {
  const [at, length] = FIELDS[field]
  header.fill(0, at, at + length)
  const bytes = typeof value === 'string' ? Buffer.from(value, 'utf8') : value
  header.set(bytes.subarray(0, length), at)
}

/**
 * Writes one header block, with the checksum computed last.
 *
 * @param path - The name field's text.
 * @param size - The declared size.
 * @param options - Everything else.
 * @returns The block.
 */
export function header(path: string, size: number, options: EntryOptions = {}): Uint8Array {
  const block = createUint8Array(512)
  put(block, 'name', path)
  put(block, 'mode', octal(0o644, 8))
  put(block, 'size', octal(size, 12))
  put(block, 'mtime', octal(NPM_MTIME, 12))
  put(block, 'type', options.type ?? '0')
  put(block, 'magic', 'ustar\0')
  put(block, 'version', '00')
  put(block, 'devmajor', octal(0, 8))
  put(block, 'devminor', octal(0, 8))
  put(block, 'prefix', options.prefix ?? '')
  for (const [field, value] of entries(options.raw ?? {})) {
    put(block, field as FieldName, value as string | Uint8Array)
  }
  if (options.raw?.checksum === undefined) {
    put(block, 'checksum', '        ')
    const sum = block.reduce((total, byte) => total + byte, 0) + (options.checksum === 'wrong' ? 1 : 0)
    put(block, 'checksum', octal(sum, 8))
  }
  return block
}

/**
 * Writes one entry: its header, then its body padded to a whole block.
 *
 * @param path - The name field's text.
 * @param body - The body, as text or bytes.
 * @param options - How it is written.
 * @returns The entry's blocks.
 */
export function entry(path: string, body: string | Uint8Array = '', options: EntryOptions = {}): Uint8Array {
  const bytes = typeof body === 'string' ? Buffer.from(body, 'utf8') : body
  const padded = createUint8Array(ceil(bytes.length / 512) * 512).fill(options.padding ?? 0)
  padded.set(bytes)
  return Buffer.concat([header(path, options.size ?? bytes.length, options), padded])
}

/**
 * Writes one pax record with its own byte count in front.
 *
 * @param key - The record's key, such as `path`.
 * @param value - The record's text, written as it is.
 * @returns `<length> <key>=<value>\n`.
 */
export function paxRecord(key: string, value: string): string {
  const rest = ` ${key}=${value}\n`
  const bytes = Buffer.byteLength(rest)
  const digits = `${bytes}`.length
  const length = bytes + digits + (bytes + digits >= 10 ** digits ? 1 : 0)
  return `${length}${rest}`
}

/**
 * Writes a pax header entry, as npm names one, from its records or from a body given whole.
 *
 * @param records - The records as key and value, or the body as it is.
 * @param options - How the header is written; type `x` unless said.
 * @returns The entry's blocks.
 */
export function pax(records: readonly (readonly [string, string])[] | string, options: EntryOptions = {}): Uint8Array {
  const body = typeof records === 'string' ? records : records.map(([key, value]) => paxRecord(key, value)).join('')
  const named = typeof records === 'string' ? 'x' : (records.find(([key]) => key === 'path')?.[1] ?? 'x')
  return entry(`PaxHeader/${named.split('/').pop() ?? ''}`.slice(0, 99), body, { type: 'x', ...options })
}

/**
 * Writes a regular file as `npm pack` does: the whole path in the name field when it fits in 99 ASCII bytes, else split into prefix and name
 * at a `/`, else a pax header of `path`, `mtime` and `size` ahead of a header holding as much of the path as fits.
 *
 * @param path - The entry's whole path, `package/` included.
 * @param body - The file's bytes.
 * @returns The entry's blocks, with its pax header where it needs one.
 */
export function npmFile(path: string, body: string | Uint8Array = ''): Uint8Array {
  const bytes = typeof body === 'string' ? Buffer.from(body, 'utf8') : body
  const ascii = /^[\x20-\x7e]*$/.test(path)
  if (ascii && path.length < 100) {
    return entry(path, bytes)
  }
  const cut = path.lastIndexOf('/', 155)
  if (ascii && cut > 0 && path.length - cut - 1 < 100) {
    return entry(path.slice(cut + 1), bytes, { prefix: path.slice(0, cut) })
  }
  const records: readonly (readonly [string, string])[] = [
    ['path', path],
    ['mtime', `${NPM_MTIME}`],
    ['size', `${bytes.length}`],
  ]
  let short = Buffer.from(path, 'utf8').subarray(0, 99).toString('utf8')
  // how: a character cut by the 99 bytes decodes as U+FFFD, which npm's header never holds, so it is dropped
  while (short.endsWith('\uFFFD')) {
    short = short.slice(0, -1)
  }
  return Buffer.concat([pax(records), entry(short, bytes)])
}

/**
 * Joins entries into a tar with its end.
 *
 * @param parts - The entries' blocks, in order.
 * @param options - How it ends.
 * @returns The tar, its entries followed by its end.
 */
export function tarOf(parts: readonly Uint8Array[], options: TarOptions = {}): Uint8Array {
  return Buffer.concat([...parts, createUint8Array(512 * (options.end ?? 2)), options.trailing ?? createUint8Array(0)])
}

/**
 * Writes a little-endian unsigned 32-bit number.
 *
 * @param value - The number.
 * @returns Four bytes.
 */
function uint32(value: number): Uint8Array {
  const bytes = Buffer.alloc(4)
  bytes.writeUInt32LE(value >>> 0)
  return bytes
}

/**
 * Frames a tar as one gzip member, as npm does unless told otherwise.
 *
 * @param tar - The bytes to compress.
 * @param options - How the member is framed.
 * @returns The member, then any trailing bytes.
 */
export function gzipOf(tar: Uint8Array, options: GzipOptions = {}): Uint8Array {
  return Buffer.concat([
    uint8ArrayOf(0x1f, 0x8b, 8, options.flags ?? 0, 0, 0, 0, 0, 2, 0xff),
    options.extra ?? createUint8Array(0),
    deflateRawSync(tar, { level: 9 }),
    uint32(options.crc ?? crc32(tar)),
    uint32(options.length ?? tar.length),
    options.trailing ?? createUint8Array(0),
  ])
}
