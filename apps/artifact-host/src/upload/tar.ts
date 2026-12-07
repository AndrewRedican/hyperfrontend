import { createTextDecoder } from '@hyperfrontend/immutable-api-utils/built-in-copy/encoding'
import { createMap } from '@hyperfrontend/immutable-api-utils/built-in-copy/map'
import { ceil } from '@hyperfrontend/immutable-api-utils/built-in-copy/math'
import { parseInt } from '@hyperfrontend/immutable-api-utils/built-in-copy/number'
import { createSet } from '@hyperfrontend/immutable-api-utils/built-in-copy/set'
import { isReleasePath } from './paths'

/** One regular file of the archive: its path below `package/`, and a view of its bytes in the decompressed tar. */
export interface TarFile {
  /** The package path: the entry's path without its leading `package/`. */
  readonly path: string
  /** The file's bytes, a view of the tar, never a copy. */
  readonly bytes: Uint8Array
}

/** The rule of the reader an archive broke. Every one is refused alike; the name says which rule fired. */
export type TarRule =
  | 'blocks'
  | 'end'
  | 'checksum'
  | 'magic'
  | 'type'
  | 'numeric'
  | 'owner'
  | 'tail'
  | 'name'
  | 'pax'
  | 'pax-next'
  | 'pax-size'
  | 'root'
  | 'path'
  | 'padding'
  | 'duplicate'
  | 'count'

/** What the reader made of an archive: its regular files, or the rule it broke. */
export type TarReading = TarAccepted | TarRefused

/** An archive the reader took. */
export interface TarAccepted {
  /** Its regular files, in the archive's order. */
  readonly files: readonly TarFile[]
}

/** An archive the reader refused. */
export interface TarRefused {
  /** The first rule it broke. */
  readonly rule: TarRule
}

/** The most regular files an archive may hold: the manifest's 1,000 and the manifest. */
export const MAX_TAR_FILES = 1001

/** A broken rule, thrown inside the reader and caught at its edge. */
class Broken {
  /** The rule the archive broke. */
  readonly rule: TarRule

  /**
   * Holds the rule.
   *
   * @param rule - The rule the archive broke.
   */
  constructor(rule: TarRule) {
    this.rule = rule
  }
}

/** What the reader takes from a header. */
interface HeaderReading {
  /** The type byte. */
  readonly type: number
  /** The path its prefix and name fields give. */
  readonly path: string
  /** The size its field declares. */
  readonly size: number
}

/** What a pax header says of the entry that follows it. */
interface PaxRecords {
  /** The entry's path, in place of its own name and prefix. */
  readonly path: string
  /** The entry's size, which must equal its own size field, or null where the header gives none. */
  readonly size: number | null
}

// note: The size of every header and every block of a body.
const BLOCK = 512

// note: The numeric fields of a header as offset and length: mode, size, mtime, checksum, devmajor and devminor.
const NUMERIC_FIELDS: readonly (readonly [number, number])[] = [
  [100, 8],
  [124, 12],
  [136, 12],
  [148, 8],
  [329, 8],
  [337, 8],
]

// note: The fields `portable: true` leaves all NUL: uid, gid, linkpath, uname and gname.
const OWNER_FIELDS: readonly (readonly [number, number])[] = [
  [108, 8],
  [116, 8],
  [157, 100],
  [265, 32],
  [297, 32],
]

// note: The magic and version of a ustar header: `ustar`, a NUL, then `00`.
const MAGIC = [0x75, 0x73, 0x74, 0x61, 0x72, 0, 0x30, 0x30]

// note: Where the package's files sit in an npm package tarball.
const ROOT = 'package/'

const STRICT = createTextDecoder('utf-8', { fatal: true, ignoreBOM: true })

/**
 * Refuses an archive when a rule fails.
 *
 * @param holds - Whether the rule holds.
 * @param rule - The rule that fires when it does not.
 * @throws {Broken} When it does not.
 */
function check(holds: boolean, rule: TarRule): void {
  if (!holds) {
    throw new Broken(rule)
  }
}

/**
 * Tells whether every byte of a range is NUL.
 *
 * @param bytes - The buffer.
 * @param from - The first byte.
 * @param to - The byte after the last.
 * @returns `true` for a range of NUL bytes alone.
 */
function isZero(bytes: Uint8Array, from: number, to: number): boolean {
  return bytes.subarray(from, to).every((byte) => byte === 0)
}

/**
 * Reads a numeric field in the one form npm writes: octal digits filling the field but its last two bytes, then a space and a NUL.
 *
 * @param header - The header block.
 * @param at - The field's offset.
 * @param length - The field's length.
 * @returns The value.
 * @throws {Broken} `numeric` for any other form.
 */
function readNumber(header: Uint8Array, at: number, length: number): number {
  const digits = header.subarray(at, at + length - 2)
  check(
    digits.every((byte) => byte >= 0x30 && byte <= 0x37) && header[at + length - 2] === 0x20 && header[at + length - 1] === 0,
    'numeric'
  )
  return parseInt(Buffer.from(digits).toString('latin1'), 8)
}

/**
 * Reads a name or a prefix field: the text up to its first NUL, every byte after which is NUL, decoded as strict UTF-8.
 *
 * @param header - The header block.
 * @param at - The field's offset.
 * @param length - The field's length.
 * @returns The field's text up to its first NUL.
 * @throws {Broken} `name` for a byte after the first NUL or text that is not UTF-8.
 */
function readText(header: Uint8Array, at: number, length: number): string {
  const field = header.subarray(at, at + length)
  const end = field.indexOf(0)
  const text = end === -1 ? field : field.subarray(0, end)
  check(end === -1 || isZero(field, end, length), 'name')
  const decoded = decodeStrict(text)
  check(decoded !== null, 'name')
  return decoded as string
}

/**
 * Decodes bytes as strict UTF-8.
 *
 * @param bytes - What a header or a pax record holds.
 * @returns The text, or null for bytes that are not UTF-8.
 */
function decodeStrict(bytes: Uint8Array): string | null {
  try {
    return STRICT.decode(bytes)
  } catch {
    return null
  }
}

// note: The keys of a pax header in the orders npm writes them: `path`, then `mtime` and `size` where given.
const PAX_KEYS = createSet(['path', 'path mtime', 'path size', 'path mtime size'])

// note: The longest pax header body the host reads.
const MAX_PAX_BYTES = 65536

/**
 * Tells whether a pax value is a decimal number.
 *
 * @param value - The value as the record writes it.
 * @param fraction - Whether a fraction after a dot is allowed.
 * @returns `true` for digits, and for digits, a dot and digits where a fraction is allowed.
 */
function isDecimal(value: string, fraction: boolean): boolean {
  const parts = value.split('.')
  return parts.length <= (fraction ? 2 : 1) && parts.every((part) => /^[0-9]+$/.test(part))
}

/**
 * Reads the body of a pax header as npm writes it: records `<length> <key>=<value>\n`, the length the record's own byte count without a leading
 * zero, the keys `path`, `mtime` and `size` in that order with `path` present, values with no NUL or line feed, `mtime` decimal with an
 * optional fraction and `size` decimal.
 *
 * @param body - The body, 1 to 65,536 bytes of strict UTF-8.
 * @returns The path and size it gives, or null for a body outside that form.
 */
function readPax(body: Uint8Array): PaxRecords | null {
  const text = body.length >= 1 && body.length <= MAX_PAX_BYTES ? decodeStrict(body) : null
  if (text === null) {
    return null
  }
  const records = createMap<string, string>()
  const order: string[] = []
  let at = 0
  while (at < body.length) {
    const space = body.indexOf(0x20, at)
    const digits = space === -1 ? '' : Buffer.from(body.subarray(at, space)).toString('latin1')
    if (!/^[1-9][0-9]{0,5}$/.test(digits)) {
      return null
    }
    const end = at + parseInt(digits, 10)
    const record = body.subarray(space + 1, end - 1)
    // how: a record's last byte is its line feed, which no digit or space of its length can be, so the record holds at least that
    if (end > body.length || body[end - 1] !== 0x0a || record.includes(0x0a) || record.includes(0)) {
      return null
    }
    const line = decodeStrict(record) as string
    const equals = line.indexOf('=')
    order.push(line.slice(0, equals))
    records.set(line.slice(0, equals), line.slice(equals + 1))
    at = end
  }
  const mtime = records.get('mtime') ?? '0'
  const size = records.get('size')
  const holds = PAX_KEYS.has(order.join(' ')) && isDecimal(mtime, true) && (size === undefined || isDecimal(size, false))
  return holds ? { path: records.get('path') as string, size: size === undefined ? null : parseInt(size, 10) } : null
}

/**
 * Checks a header against the subset npm writes and reads what the reader needs of it.
 *
 * @param header - The header block.
 * @returns Its type, its path from the prefix and name fields, and its size.
 * @throws {Broken} For any rule of a header it breaks.
 */
function readHeader(header: Uint8Array): HeaderReading {
  const checksum = readNumber(header, 148, 8)
  let sum = 8 * 0x20
  header.forEach((byte, index) => {
    sum += index >= 148 && index < 156 ? 0 : byte
  })
  check(checksum === sum, 'checksum')
  check(
    MAGIC.every((byte, index) => header[257 + index] === byte),
    'magic'
  )
  const type = header[156] as number
  check(type === 0x30 || type === 0x78, 'type')
  const [, size] = NUMERIC_FIELDS.map(([at, length]) => readNumber(header, at, length))
  check(
    OWNER_FIELDS.every(([at, length]) => isZero(header, at, at + length)),
    'owner'
  )
  check(isZero(header, 500, BLOCK), 'tail')
  const name = readText(header, 0, 100)
  const prefix = readText(header, 345, 155)
  check(name !== '', 'name')
  return { type, path: prefix === '' ? name : `${prefix}/${name}`, size: size as number }
}

/**
 * Reads the archive's entries, refusing at the first rule it breaks.
 *
 * @param tar - The decompressed tar.
 * @returns The regular files.
 * @throws {Broken} For the first rule broken.
 */
function readEntries(tar: Uint8Array): TarFile[] {
  check(tar.length % BLOCK === 0, 'blocks')
  const files: TarFile[] = []
  const seen = createSet<string>()
  let pax: PaxRecords | null = null
  let offset = 0
  for (;;) {
    check(offset + BLOCK <= tar.length, 'end')
    if (isZero(tar, offset, offset + BLOCK)) {
      check(pax === null, 'pax-next')
      check(offset + 2 * BLOCK === tar.length && isZero(tar, offset + BLOCK, tar.length), 'end')
      return files
    }
    const header = readHeader(tar.subarray(offset, offset + BLOCK))
    const start = offset + BLOCK
    const padded = start + ceil(header.size / BLOCK) * BLOCK
    check(padded <= tar.length, 'end')
    check(isZero(tar, start + header.size, padded), 'padding')
    const body = tar.subarray(start, start + header.size)
    offset = padded
    if (header.type === 0x78) {
      check(pax === null, 'pax-next')
      pax = readPax(body)
      check(pax !== null, 'pax')
      continue
    }
    check(pax === null || pax.size === null || pax.size === header.size, 'pax-size')
    const path = pax?.path ?? header.path
    pax = null
    check(path.startsWith(ROOT), 'root')
    const packagePath = path.slice(ROOT.length)
    check(isReleasePath(packagePath), 'path')
    check(!seen.has(packagePath), 'duplicate')
    seen.add(packagePath)
    files.push({ path: packagePath, bytes: body })
    check(files.length <= MAX_TAR_FILES, 'count')
  }
}

/**
 * Reads a decompressed npm package tarball as node-tar reads it, accepting only the subset `npm pack` writes: whole blocks ending in exactly
 * two zero blocks; ustar headers with a true checksum, `ustar\0` and `00`, numeric fields in npm's one form, no owner or link fields, and a
 * name read up to its first NUL; regular files under `package/`, each once, and pax headers of `path`, `mtime` and `size` in that order, each
 * followed at once by the file it names. Anything else is refused, since node-tar reads more than this and npm would install another set.
 *
 * @param tar - The decompressed tar.
 * @returns The regular files, each a view of the tar, or the rule the archive broke.
 *
 * @example An archive with one zero block at its end
 * ```typescript
 * readTar(tarOf([file('package/package.json', '{}')], { end: 1 })) // => { rule: 'end' }
 * ```
 */
export function readTar(tar: Uint8Array): TarReading {
  try {
    return { files: readEntries(tar) }
  } catch (error) {
    // why: the reader throws nothing but a broken rule, since every read it makes is bounded by a check before it
    return { rule: (error as Broken).rule }
  }
}
