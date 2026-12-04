import type { BlobFileSystem } from './blob-files'
import { linkSync, lstatSync, mkdirSync, readFileSync, statSync, utimesSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { finished } from 'node:stream'
import { describe, expect, it } from '@hyperfrontend/testing'
import { useTempDir } from '@hyperfrontend/testing/fs'
import { bytesOf, codeOf, digestHex } from './__test-utils__/harness'
import { directoryBlobStore } from './blob-directory'
import { blobFiles } from './blob-files'
import { sha256Hex } from './rules'

const directory = useTempDir({ prefix: 'hf-blob-files-' })

/**
 * Builds what a function of `node:fs` throws.
 *
 * @param code - Which failure the system reports, such as `ENOSPC`.
 * @returns An error that carries the code.
 */
const systemError = (code: string): Error => Object.assign(new Error(`${code}: the operation failed`), { code })

/**
 * Builds a file system whose links fail, as a volume without links does.
 *
 * @param code - The system's code of the failure.
 * @returns The stand-in.
 */
const withoutLinks = (code: string): BlobFileSystem => ({
  inspect: lstatSync,
  link: () => {
    throw systemError(code)
  },
})

/**
 * Writes a file and sets its modification time.
 *
 * @param name - The name below the directory of the running test.
 * @param text - What the file holds.
 * @param seconds - Its modification time, in seconds since the epoch.
 * @returns The path of the file.
 */
const fileAt = (name: string, text: string, seconds: number): string => {
  const path = directory.write(name, text)
  utimesSync(path, seconds, seconds)
  return path
}

/**
 * Reads what a call throws.
 *
 * @param call - The call under test.
 * @returns The code of the error it threw, or `returned`.
 */
const thrownCode = (call: () => unknown): unknown => {
  try {
    call()
  } catch (error) {
    return (error as NodeJS.ErrnoException).code
  }
  return 'returned'
}

describe('blobFiles, the defaults', () => {
  it('answers null for the stat of nothing', () => {
    expect(blobFiles().stat(directory.resolve('absent'))).toBeNull()
  })

  it('answers null for the stat of nothing in a directory that is not there', () => {
    expect(blobFiles().stat(directory.resolve('absent', 'deeper', 'file'))).toBeNull()
  })

  it('answers null for the stat of a directory', () => {
    expect(blobFiles().stat(directory.mkdir('shard'))).toBeNull()
  })

  it('answers the size and the modification time of a file', () => {
    expect(blobFiles().stat(fileAt('blob', 'abc', 1700000000))).toEqual({ size: 3, modifiedMs: 1700000000000 })
  })

  it('throws for the stat of a path through a regular file', () => {
    expect(thrownCode(() => blobFiles().stat(join(directory.write('occupied', 'a file'), 'blob')))).toBe('ENOTDIR')
  })

  it('throws for a path through a regular file where the system reports it as absent', () => {
    const occupied = directory.write('occupied', 'a file')
    const inspect: BlobFileSystem['inspect'] = (path) => {
      if (path !== occupied) {
        throw systemError('ENOENT')
      }
      return lstatSync(path)
    }
    expect(thrownCode(() => blobFiles({}, { link: linkSync, inspect }).stat(join(occupied, 'blob')))).toBe('ENOTDIR')
  })

  it('throws what the stat failed with when it is not an absence', () => {
    const inspect: BlobFileSystem['inspect'] = () => {
      throw systemError('EACCES')
    }
    expect(thrownCode(() => blobFiles({}, { link: linkSync, inspect }).stat(directory.resolve('blob')))).toBe('EACCES')
  })

  it('lists a directory that is not there as empty', () => {
    expect(blobFiles().list(directory.resolve('absent'))).toEqual([])
  })

  it('lists the names in a directory', () => {
    directory.writeTree({ 'shard/b': 'b', 'shard/a': 'a' })
    expect([...blobFiles().list(directory.resolve('shard'))].sort()).toEqual(['a', 'b'])
  })

  it('throws for the listing of a regular file', () => {
    expect(thrownCode(() => blobFiles().list(directory.write('occupied', 'a file')))).toBe('ENOTDIR')
  })

  it('makes a directory and its parents, and makes it again without failing', () => {
    const files = blobFiles()
    files.makeDirectory(directory.resolve('t-1', 'ab'))
    files.makeDirectory(directory.resolve('t-1', 'ab'))
    expect(statSync(directory.resolve('t-1', 'ab')).isDirectory()).toBe(true)
  })

  it('writes a new file through its write stream', async () => {
    const stream = blobFiles().writeStream(directory.resolve('incoming'))
    await new Promise((resolve) => finished(stream.end('abc'), resolve))
    expect(directory.read('incoming')).toBe('abc')
  })

  it('refuses to write over a file that is there', async () => {
    const stream = blobFiles().writeStream(directory.write('incoming', 'first'))
    expect(await new Promise((resolve) => finished(stream, (error) => resolve(error?.code)))).toBe('EEXIST')
  })

  it('reads a file through its read stream', async () => {
    const chunks: Buffer[] = []
    for await (const chunk of blobFiles().readStream(directory.write('blob', 'abc'))) {
      chunks.push(chunk as Buffer)
    }
    expect(Buffer.concat(chunks).toString()).toBe('abc')
  })

  it('flushes a file and leaves it as it was', () => {
    const path = directory.write('blob', 'abc')
    blobFiles().sync(path)
    expect(readFileSync(path, 'utf8')).toBe('abc')
  })

  it('throws for the flush of a file that is not there', () => {
    expect(thrownCode(() => blobFiles().sync(directory.resolve('absent')))).toBe('ENOENT')
  })

  it('sets the modification time of a file to the millisecond', () => {
    const files = blobFiles()
    const path = directory.write('blob', 'abc')
    files.setModified(path, 1700000000123)
    expect(Math.round(files.stat(path)?.modifiedMs ?? 0)).toBe(1700000000123)
  })

  it('removes a file, and removes nothing without failing', () => {
    const files = blobFiles()
    const path = directory.write('incoming', 'abc')
    files.remove(path)
    files.remove(path)
    expect(directory.exists('incoming')).toBe(false)
  })
})

describe('blobFiles, place', () => {
  it('puts a file in place and removes its temporary name', () => {
    const from = fileAt('incoming', 'abc', 1700000000)
    const placed = blobFiles().place(from, directory.resolve('blob'))
    expect({ placed, blob: directory.read('blob'), temporary: directory.exists('incoming') }).toEqual({
      placed: true,
      blob: 'abc',
      temporary: false,
    })
  })

  it('DI-9 answers false for a second place onto a blob and leaves its time unchanged', () => {
    const files = blobFiles()
    const to = fileAt('blob', 'abc', 1700000000)
    const placed = files.place(fileAt('incoming', 'abc', 1700000500), to)
    expect({ placed, stat: files.stat(to) }).toEqual({ placed: false, stat: { size: 3, modifiedMs: 1700000000000 } })
  })

  it('leaves the temporary file where it was when it answers false', () => {
    const to = fileAt('blob', 'abc', 1700000000)
    blobFiles().place(fileAt('incoming', 'abc', 1700000500), to)
    expect(directory.exists('incoming')).toBe(true)
  })

  it.each(['EPERM', 'ENOTSUP', 'ENOSYS', 'EMLINK', 'EACCES', 'UNKNOWN'])(
    'DI-9 with a link that fails with %s, tests the target and renames',
    (code) => {
      const files = blobFiles({}, withoutLinks(code))
      const placed = files.place(fileAt('incoming', 'abc', 1700000000), directory.resolve('blob'))
      expect({ placed, blob: files.stat(directory.resolve('blob')), temporary: directory.exists('incoming') }).toEqual({
        placed: true,
        blob: { size: 3, modifiedMs: 1700000000000 },
        temporary: false,
      })
    }
  )

  it('with a link that fails, answers false for a blob that is there and leaves its time unchanged', () => {
    const files = blobFiles({}, withoutLinks('EPERM'))
    const to = fileAt('blob', 'abc', 1700000000)
    const placed = files.place(fileAt('incoming', 'abc', 1700000500), to)
    expect({ placed, stat: files.stat(to), temporary: directory.exists('incoming') }).toEqual({
      placed: false,
      stat: { size: 3, modifiedMs: 1700000000000 },
      temporary: true,
    })
  })

  it('throws the failure of the rename that stood in for a failed link', () => {
    const files = blobFiles({}, withoutLinks('EPERM'))
    expect(thrownCode(() => files.place(directory.resolve('absent'), directory.resolve('blob')))).toBe('ENOENT')
  })

  it('throws when the temporary file is not there to link', () => {
    expect(thrownCode(() => blobFiles().place(directory.resolve('absent'), directory.resolve('blob')))).toBe('ENOENT')
  })
})

describe('blobFiles, a caller that replaces some', () => {
  it('DI-12 uses the function a caller replaced and the defaults for the rest', () => {
    const files = blobFiles({ list: () => ['replaced'] })
    expect([files.list(directory.path), files.stat(directory.write('blob', 'abc'))?.size]).toEqual([['replaced'], 3])
  })

  it('is frozen', () => {
    expect(Object.isFrozen(blobFiles())).toBe(true)
  })
})

describe('directoryBlobStore on the default files', () => {
  const HELLO = bytesOf('hello, blob')
  const digest = digestHex(HELLO)

  /**
   * Puts a regular file where the shard directory of the blob belongs.
   *
   * @returns The root of a store whose tenant `acme` cannot hold the blob.
   */
  const occupiedShard = (): string => {
    mkdirSync(directory.resolve(`t-${sha256Hex('acme')}`), { recursive: true })
    writeFileSync(directory.resolve(`t-${sha256Hex('acme')}`, digest.slice(0, 2)), 'a file')
    return directory.path
  }

  it('DI-11 rejects a put with store-failed where a regular file is in the place of a shard directory', async () => {
    expect(await codeOf(directoryBlobStore({ root: occupiedShard() }).put('acme', digest, HELLO))).toBe('store-failed')
  })

  it('DI-11 rejects a get and an exists with store-failed there', async () => {
    const store = directoryBlobStore({ root: occupiedShard() })
    expect([await codeOf(store.get('acme', digest)), await codeOf(store.exists('acme', digest))]).toEqual(['store-failed', 'store-failed'])
  })

  it('DI-11 rejects a list with store-failed there', async () => {
    expect(await codeOf(directoryBlobStore({ root: occupiedShard() }).list('acme'))).toBe('store-failed')
  })
})
