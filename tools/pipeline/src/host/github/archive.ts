/**
 * Reads one file out of a ZIP archive, the form the CI host hands an artifact in. Only the
 * central directory is trusted for where an entry lies and how long it is, since an archive
 * written as a stream leaves both out of the entry's own header.
 *
 * @module host/github/archive
 */

import { inflateRawSync } from 'node:zlib'
import { createError } from '@hyperfrontend/immutable-api-utils/built-in-copy/error'
import { max } from '@hyperfrontend/immutable-api-utils/built-in-copy/math'

/** The signature of the record that ends an archive. */
const END_SIGNATURE = 0x06054b50

/** The signature of an entry of the central directory. */
const ENTRY_SIGNATURE = 0x02014b50

/** The signature of the header in front of an entry's bytes. */
const LOCAL_SIGNATURE = 0x04034b50

/** The fixed length of the record that ends an archive, before its comment. */
const END_LENGTH = 22

/** The longest comment the end record can carry, which bounds the search for it. */
const COMMENT_LIMIT = 0xffff

/** The fixed length of an entry of the central directory, before its name. */
const ENTRY_LENGTH = 46

/** The fixed length of the header in front of an entry's bytes, before its name. */
const LOCAL_LENGTH = 30

/** The method of an entry kept as it is. */
const STORED = 0

/** The method of an entry compressed with DEFLATE. */
const DEFLATED = 8

/** What a 32-bit field holds when the real value is in a ZIP64 record. */
const IN_ZIP64 = 0xffffffff

/** Where an entry of the central directory says its bytes lie. */
interface Located {
  /** How the bytes are kept. */
  readonly method: number
  /** How many bytes are kept. */
  readonly length: number
  /** Where the entry's own header starts. */
  readonly header: number
}

/**
 * Where the record that ends the archive starts.
 *
 * @param archive - The archive's bytes
 * @returns The offset of the record
 * @throws {Error} When the bytes hold no such record
 */
function endOf(archive: Buffer): number {
  const lowest = max(0, archive.length - END_LENGTH - COMMENT_LIMIT)
  for (let at = archive.length - END_LENGTH; at >= lowest; at -= 1) if (archive.readUInt32LE(at) === END_SIGNATURE) return at
  throw createError('the bytes are no ZIP archive: they hold no end record')
}

/**
 * Finds an entry in the central directory.
 *
 * @param archive - The archive's bytes
 * @param name - The entry's path inside the archive, with forward slashes
 * @returns Where its bytes lie, or null when the archive holds no such entry
 * @throws {Error} When the archive is in the ZIP64 format or its directory is cut short
 */
function locate(archive: Buffer, name: string): Located | null {
  const end = endOf(archive)
  const count = archive.readUInt16LE(end + 10)
  let at = archive.readUInt32LE(end + 16)
  if (at === IN_ZIP64 || count === COMMENT_LIMIT) throw createError('the archive is in the ZIP64 format, which is not read')
  for (let index = 0; index < count; index += 1) {
    if (at + ENTRY_LENGTH > archive.length || archive.readUInt32LE(at) !== ENTRY_SIGNATURE)
      throw createError(`the archive's directory is cut short at entry ${index + 1} of ${count}`)
    const nameLength = archive.readUInt16LE(at + 28)
    const entry = archive.toString('utf8', at + ENTRY_LENGTH, at + ENTRY_LENGTH + nameLength)
    if (entry === name)
      return { method: archive.readUInt16LE(at + 10), length: archive.readUInt32LE(at + 20), header: archive.readUInt32LE(at + 42) }
    at += ENTRY_LENGTH + nameLength + archive.readUInt16LE(at + 30) + archive.readUInt16LE(at + 32)
  }
  return null
}

/**
 * Reads one entry of a ZIP archive.
 *
 * @param archive - The archive's bytes
 * @param name - The entry's path inside the archive, with forward slashes
 * @returns The entry's bytes, or null when the archive holds no such entry
 * @throws {Error} When the bytes are no archive, the archive is in the ZIP64 format, its directory or the entry is cut short, or the entry is kept by a method other than stored and DEFLATE
 *
 * @example The results a leg uploaded
 * ```typescript
 * const results = archiveEntry(artifact, 'results-windows.json')?.toString('utf8') ?? null
 * ```
 */
export function archiveEntry(archive: Buffer, name: string): Buffer | null {
  const located = locate(archive, name)
  if (located === null) return null
  const { method, length, header } = located
  if (header + LOCAL_LENGTH > archive.length || archive.readUInt32LE(header) !== LOCAL_SIGNATURE)
    throw createError(`the archive holds no header where its directory places ${name}`)
  const start = header + LOCAL_LENGTH + archive.readUInt16LE(header + 26) + archive.readUInt16LE(header + 28)
  if (start + length > archive.length) throw createError(`${name} is cut short in the archive`)
  const kept = archive.subarray(start, start + length)
  if (method === STORED) return kept
  if (method === DEFLATED) return inflateRawSync(kept)
  throw createError(`${name} is kept by method ${method}, which is not read`)
}
