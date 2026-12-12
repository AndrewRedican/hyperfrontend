/**
 * Writes a ZIP archive the way the CI host writes an artifact's: as a stream, so each entry's own
 * header leaves its lengths at zero and sets the flag for a descriptor after the bytes, and only
 * the central directory says where an entry lies and how long it is.
 *
 * @module host/github/__test-utils__/archive
 */

import { crc32, deflateRawSync } from 'node:zlib'

/** A file to put into an archive. */
export interface ArchivedFile {
  /** Its path inside the archive, with forward slashes. */
  readonly name: string
  /** Its content. */
  readonly data: string
  /** How it is kept: compressed with DEFLATE unless named; any other number is written as it is, around the bytes as given. */
  readonly method?: number
}

/** The flag of an entry whose lengths follow its bytes. */
const STREAMED = 0x08

/**
 * Builds an archive.
 *
 * @param files - The files, in the order they are written
 * @param comment - The comment after the end record
 * @returns The archive's bytes
 */
export function archiveOf(files: readonly ArchivedFile[], comment = ''): Buffer {
  const parts: Buffer[] = []
  const directory: Buffer[] = []
  let offset = 0
  for (const file of files) {
    const name = Buffer.from(file.name, 'utf8')
    const plain = Buffer.from(file.data, 'utf8')
    const method = file.method ?? 8
    const kept = method === 8 ? deflateRawSync(plain) : plain
    const sum = crc32(plain)
    const local = Buffer.alloc(30)
    local.writeUInt32LE(0x04034b50, 0)
    local.writeUInt16LE(20, 4)
    local.writeUInt16LE(STREAMED, 6)
    local.writeUInt16LE(method, 8)
    local.writeUInt16LE(name.length, 26)
    const descriptor = Buffer.alloc(16)
    descriptor.writeUInt32LE(0x08074b50, 0)
    descriptor.writeUInt32LE(sum, 4)
    descriptor.writeUInt32LE(kept.length, 8)
    descriptor.writeUInt32LE(plain.length, 12)
    const entry = Buffer.alloc(46)
    entry.writeUInt32LE(0x02014b50, 0)
    entry.writeUInt16LE(20, 6)
    entry.writeUInt16LE(STREAMED, 8)
    entry.writeUInt16LE(method, 10)
    entry.writeUInt32LE(sum, 16)
    entry.writeUInt32LE(kept.length, 20)
    entry.writeUInt32LE(plain.length, 24)
    entry.writeUInt16LE(name.length, 28)
    entry.writeUInt32LE(offset, 42)
    directory.push(entry, name)
    parts.push(local, name, kept, descriptor)
    offset += local.length + name.length + kept.length + descriptor.length
  }
  const listed = Buffer.concat(directory)
  const end = Buffer.alloc(22)
  end.writeUInt32LE(0x06054b50, 0)
  end.writeUInt16LE(files.length, 8)
  end.writeUInt16LE(files.length, 10)
  end.writeUInt32LE(listed.length, 12)
  end.writeUInt32LE(offset, 16)
  end.writeUInt16LE(Buffer.byteLength(comment), 20)
  return Buffer.concat([...parts, listed, end, Buffer.from(comment, 'utf8')])
}
