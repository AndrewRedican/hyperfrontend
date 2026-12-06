import type { BlobDirectoryOptions } from './contract'
import { readdirSync, readFileSync, utimesSync } from 'node:fs'
import { join } from 'node:path'
import { Readable } from 'node:stream'
import { describe, expect, it } from '@hyperfrontend/testing'
import { useTempDir } from '@hyperfrontend/testing/fs'
import { handClock } from '../service/__test-utils__/hand-clock'
import { blobConformance } from './__test-utils__/conformance-blob'
import { bytesOf, codeOf, digestHex, directoryBlobHarness } from './__test-utils__/harness'
import { directoryBlobStore } from './blob-directory'
import { sha256Hex } from './rules'

const directory = useTempDir({ prefix: 'hf-blob-directory-' })

blobConformance(
  { describe, it, expect },
  directoryBlobHarness(() => directory.path)
)

const HELLO = bytesOf('hello, blob')
const DIGEST = digestHex(HELLO)
const DAY_MS = 86400000

/**
 * Lists the lines of the error a factory throws for its options.
 *
 * @param build - Calls the factory.
 * @returns The lines of the thrown error's message, or an empty list when nothing was thrown.
 */
const refusedLines = (build: () => unknown): string[] => {
  try {
    build()
  } catch (error) {
    return error instanceof TypeError ? error.message.split(/\r?\n/) : ['not a TypeError']
  }
  return []
}

/**
 * Lists what `.incoming` holds under the directory of the running test.
 *
 * @returns The names of its files.
 */
const incoming = (): string[] => readdirSync(directory.resolve('.incoming'))

/**
 * Leaves a file under `.incoming` as a killed process would have.
 *
 * @param name - The name of the file.
 * @param modifiedMs - Its modification time.
 */
const abandon = (name: string, modifiedMs: number): void => {
  utimesSync(directory.write(join('.incoming', name), 'half a blob'), modifiedMs / 1000, modifiedMs / 1000)
}

describe('directoryBlobStore', () => {
  it('DI-1 keeps a blob in the file t-<hash of the tenant>/<two characters>/<digest>, raw bytes and nothing else', async () => {
    await directoryBlobStore({ root: directory.path }).put('acme', DIGEST, HELLO)
    expect(readFileSync(directory.resolve(`t-${sha256Hex('acme')}`, DIGEST.slice(0, 2), DIGEST), 'utf8')).toBe('hello, blob')
  })

  it('DI-2 keeps two tenants that differ only in case in two directories', async () => {
    const store = directoryBlobStore({ root: directory.path })
    await store.put('Acme', DIGEST, HELLO)
    await store.put('acme', DIGEST, HELLO)
    expect(readdirSync(directory.path).sort()).toEqual(['.incoming', `t-${sha256Hex('Acme')}`, `t-${sha256Hex('acme')}`].sort())
  })

  it('leaves .incoming empty after a put', async () => {
    await directoryBlobStore({ root: directory.path }).put('acme', DIGEST, Readable.from([Buffer.from(HELLO)], { objectMode: false }))
    expect(incoming()).toEqual([])
  })

  it('DI-3 leaves .incoming empty after a put whose digest did not match', async () => {
    await codeOf(directoryBlobStore({ root: directory.path }).put('acme', DIGEST, bytesOf('other bytes')))
    expect(incoming()).toEqual([])
  })

  it('DI-3 leaves .incoming empty after a put over the bound', async () => {
    await codeOf(directoryBlobStore({ root: directory.path, maxBytes: 4 }).put('acme', DIGEST, HELLO))
    expect(incoming()).toEqual([])
  })

  it('DI-3 leaves .incoming empty after a put whose body failed', async () => {
    const body: Readable = new Readable({ read: () => body.destroy(new Error('the upload was cut')) })
    await directoryBlobStore({ root: directory.path })
      .put('acme', DIGEST, body)
      .catch(() => null)
    expect(incoming()).toEqual([])
  })

  it('leaves .incoming empty after a second put of a blob that is there', async () => {
    const store = directoryBlobStore({ root: directory.path })
    await store.put('acme', DIGEST, HELLO)
    await store.put('acme', DIGEST, HELLO)
    expect(incoming()).toEqual([])
  })

  it('creates the directory on the first put', async () => {
    await directoryBlobStore({ root: directory.resolve('nested', 'blobs') }).put('acme', DIGEST, HELLO)
    expect(directory.exists(join('nested', 'blobs', `t-${sha256Hex('acme')}`, DIGEST.slice(0, 2), DIGEST))).toBe(true)
  })

  it('reads a directory that is not there as empty', async () => {
    const store = directoryBlobStore({ root: directory.resolve('absent') })
    expect([await store.get('acme', DIGEST), await store.exists('acme', DIGEST), (await store.list('acme')).data]).toEqual([
      null,
      false,
      [],
    ])
  })

  it('DI-7 refuses a root that is not absolute', () => {
    expect(refusedLines(() => directoryBlobStore({ root: 'blobs', maxBytes: 0 }))).toEqual([
      'Invalid directoryBlobStore options:',
      '  - "root" must be an absolute path.',
      '  - "maxBytes" must be an integer between 1 and 9007199254740991.',
    ])
  })

  it('refuses a root that is no text', () => {
    expect(refusedLines(() => directoryBlobStore({ root: undefined as unknown as string }))).toEqual([
      'Invalid directoryBlobStore options:',
      '  - "root" must be an absolute path.',
    ])
  })

  it('refuses an option it does not know by its name', () => {
    expect(refusedLines(() => directoryBlobStore({ root: directory.path, maxByte: 1024 } as BlobDirectoryOptions))).toEqual([
      'Invalid directoryBlobStore options:',
      '  - "maxByte" is not an option.',
    ])
  })

  it('DI-8 reads a modification time a fraction below a millisecond as that millisecond', async () => {
    const store = directoryBlobStore({ root: directory.path }, { files: { stat: () => ({ size: 11, modifiedMs: 1700000000122.999 }) } })
    expect([(await store.get('acme', DIGEST))?.createdAt, (await store.put('acme', DIGEST, HELLO)).createdAt]).toEqual([
      1700000000123, 1700000000123,
    ])
  })

  it('reads back from the disk the time its clock set, at every millisecond of a run of them', async () => {
    const clock = handClock()
    const store = directoryBlobStore({ root: directory.path }, { now: clock.now })
    const wrong: number[] = []
    for (let step = 0; step < 50; step += 1) {
      const body = bytesOf(`blob ${step}`)
      clock.shift(1)
      if ((await store.put('acme', digestHex(body), body)).createdAt !== clock.now()) {
        wrong.push(step)
      }
    }
    expect(wrong).toEqual([])
  })

  it('DI-10 removes on its first put a file under .incoming more than a day older than its clock, and leaves a newer one', async () => {
    const clock = handClock()
    abandon('left-by-a-killed-process', clock.now() - DAY_MS - 1000)
    abandon('still-being-written', clock.now() - DAY_MS + 1000)
    await directoryBlobStore({ root: directory.path }, { now: clock.now }).put('acme', DIGEST, HELLO)
    expect(incoming()).toEqual(['still-being-written'])
  })

  it('looks for abandoned files on its first put only', async () => {
    const clock = handClock()
    const store = directoryBlobStore({ root: directory.path }, { now: clock.now })
    await store.put('acme', DIGEST, HELLO)
    abandon('left-later', clock.now() - 2 * DAY_MS)
    await store.put('acme', DIGEST, HELLO)
    expect(incoming()).toEqual(['left-later'])
  })

  it('shows a second store on the directory what the first stored', async () => {
    const first = await directoryBlobStore({ root: directory.path }, { now: handClock().now }).put('acme', DIGEST, HELLO)
    expect((await directoryBlobStore({ root: directory.path }).list('acme')).data).toEqual([first])
  })

  it('with no dependencies, stamps a blob between two readings of Date.now', async () => {
    const before = Date.now()
    const { createdAt } = await directoryBlobStore({ root: directory.path }).put('acme', DIGEST, HELLO)
    expect(createdAt >= before && createdAt <= Date.now()).toBe(true)
  })

  it('is frozen', () => {
    expect(Object.isFrozen(directoryBlobStore({ root: directory.path }))).toBe(true)
  })
})
