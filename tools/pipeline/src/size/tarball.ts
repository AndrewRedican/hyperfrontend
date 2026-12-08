/**
 * Reads the tarball npm serves for a published version: gzip, then only the subset of tar that
 * `npm pack` writes. Anything else is refused, so the analysis never measures a file a consumer
 * would not install.
 *
 * @module size/tarball
 */

import { createHash } from 'node:crypto'
import { posix } from 'node:path'
import { gunzipSync } from 'node:zlib'
import { createError } from '@hyperfrontend/immutable-api-utils/built-in-copy/error'
import { ceil } from '@hyperfrontend/immutable-api-utils/built-in-copy/math'
import { parseInt } from '@hyperfrontend/immutable-api-utils/built-in-copy/number'
import { createSet } from '@hyperfrontend/immutable-api-utils/built-in-copy/set'

/** One regular file of a package. */
export interface PackedFile {
  /** The path inside the package, without npm's leading `package/`. */
  readonly path: string
  /** The bytes as the tarball holds them. */
  readonly bytes: Buffer
}

/** A tarball, read. */
export interface PackedTarball {
  /** `sha512-` and the base64 of the SHA-512 of the tarball's bytes, npm's form. */
  readonly integrity: string
  /** The bytes of the tarball. */
  readonly packed: number
  /** Every regular file, in the tarball's order. */
  readonly files: readonly PackedFile[]
}

// note: one tar block, and the gzip header npm writes: magic, deflate, no flags
const BLOCK = 512
const GZIP = [0x1f, 0x8b, 0x08]

/**
 * A NUL-terminated field of a header.
 *
 * @param header - The header block.
 * @param offset - Where the field starts.
 * @param length - How many bytes the field spans.
 * @returns The text before the first NUL.
 */
function field(header: Buffer, offset: number, length: number): string {
  const raw = header.subarray(offset, offset + length)
  const end = raw.indexOf(0)
  return raw.subarray(0, end === -1 ? length : end).toString('utf8')
}

/**
 * Refuses a tarball outside what `npm pack` writes.
 *
 * @param holds - Whether the tarball holds to it.
 * @param what - What failed, for the message.
 * @throws {Error} Where it does not.
 */
function expectThat(holds: boolean, what: string): void {
  if (!holds) throw createError(`not a tarball npm packs: ${what}`)
}

/**
 * The path a pax header names: npm writes exactly `path`, `mtime` and `size` records.
 *
 * @param body - The pax header's records.
 * @returns The path the pax records name.
 */
function paxPath(body: Buffer): string {
  const records = body.toString('utf8').split(/\r?\n/).slice(0, -1)
  const values = records.map((record) => {
    const space = record.indexOf(' ')
    const equals = record.indexOf('=')
    expectThat(
      space > 0 && equals > space && parseInt(record.slice(0, space), 10) === Buffer.byteLength(record) + 1,
      'a malformed pax record'
    )
    return [record.slice(space + 1, equals), record.slice(equals + 1)] as const
  })
  expectThat(
    values.length === 3 && values[0]?.[0] === 'path' && values[1]?.[0] === 'mtime' && values[2]?.[0] === 'size',
    'a pax header of other records'
  )
  return (values[0] as readonly [string, string])[1]
}

/**
 * Tells whether a path is one a package may hold: under `package/`, relative, no empty, `.` or `..` segment.
 *
 * @param path - The path the archive names.
 * @returns Whether it holds.
 */
function isPackagePath(path: string): boolean {
  const segments = path.split(posix.sep)
  return (
    segments[0] === 'package' && segments.length > 1 && segments.every((segment) => segment !== '' && segment !== '.' && segment !== '..')
  )
}

/**
 * Reads a tarball npm serves: its integrity, its size and every regular file. It accepts gzip with npm's header and tar of ustar
 * headers of type `0`, each optionally after a pax header of npm's three records, paths under `package/`, each once, and the two
 * zero blocks that end it.
 *
 * @param tarball - The bytes npm serves.
 * @returns The integrity, the packed size and the files.
 * @throws {Error} For anything `npm pack` does not write.
 *
 * @example Reading a downloaded tarball
 * ```typescript
 * declare const tarball: Buffer
 *
 * readNpmTarball(tarball).files.map((file) => file.path) // => ['package.json', 'index.mjs', ...]
 * ```
 */
export function readNpmTarball(tarball: Buffer): PackedTarball {
  expectThat(
    GZIP.every((byte, index) => tarball[index] === byte),
    'not gzip'
  )
  const archive = gunzipSync(tarball)
  const files: PackedFile[] = []
  const seen = createSet<string>()
  let named: string | null = null
  let offset = 0
  for (;;) {
    expectThat(offset + BLOCK <= archive.length, 'no end blocks')
    const header = archive.subarray(offset, offset + BLOCK)
    if (header.every((byte) => byte === 0)) break
    expectThat(field(header, 257, 6) === 'ustar' && field(header, 263, 2) === '00', 'a header that is not ustar')
    const size = parseInt(field(header, 124, 12).trim(), 8)
    const type = field(header, 156, 1)
    expectThat(size >= 0 && offset + BLOCK + size <= archive.length, 'an entry past the end')
    const body = archive.subarray(offset + BLOCK, offset + BLOCK + size)
    offset += BLOCK + ceil(size / BLOCK) * BLOCK
    if (type === 'x') {
      expectThat(named === null, 'two pax headers in a row')
      named = paxPath(body)
      continue
    }
    expectThat(type === '0', `an entry of type ${type === '' ? 'none' : type}`)
    const prefix = field(header, 345, 155)
    const path = named ?? (prefix === '' ? field(header, 0, 100) : `${prefix}/${field(header, 0, 100)}`)
    named = null
    expectThat(isPackagePath(path) && !seen.has(path), `the path ${path}`)
    seen.add(path)
    files.push({ path: path.slice('package/'.length), bytes: Buffer.from(body) })
  }
  expectThat(
    named === null && archive.subarray(offset).every((byte) => byte === 0) && archive.length - offset >= 2 * BLOCK,
    'a malformed end'
  )
  return { integrity: `sha512-${createHash('sha512').update(tarball).digest('base64')}`, packed: tarball.length, files }
}
