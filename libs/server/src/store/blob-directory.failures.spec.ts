import type { BlobFiles, BlobStore } from './contract'
import { readdirSync, writeFileSync } from 'node:fs'
import { Readable } from 'node:stream'
import { describe, expect, it } from '@hyperfrontend/testing'
import { useTempDir } from '@hyperfrontend/testing/fs'
import { handClock } from '../service/__test-utils__/hand-clock'
import { bytesOf, codeOf, digestHex } from './__test-utils__/harness'
import { directoryBlobStore } from './blob-directory'
import { blobFiles } from './blob-files'
import { sha256Hex } from './rules'

const directory = useTempDir({ prefix: 'hf-blob-failures-' })

const HELLO = bytesOf('hello, blob')
const DIGEST = digestHex(HELLO)

/** A store on the disk whose file access a spec watches and fails. */
interface Watched {
  /** The store under test. */
  readonly store: BlobStore
  /** The name of every file function that was called, in order. */
  readonly calls: string[]
}

/**
 * Builds what a function of `node:fs` throws.
 *
 * @param code - Which failure the system reports, such as `ENOSPC`.
 * @returns An error that carries the code.
 */
const systemError = (code: string): Error => Object.assign(new Error(`${code}: the operation failed`), { code })

/**
 * Builds a store on the directory of the running test whose file functions are recorded, and replaced where a spec says so.
 *
 * @param replaced - The functions a spec stands in for; each is given the default it replaces.
 * @returns The store and the record of its calls.
 */
const watched = (replaced: { [Name in keyof BlobFiles]?: (standard: BlobFiles[Name]) => BlobFiles[Name] } = {}): Watched => {
  const standard = blobFiles()
  const calls: string[] = []
  const files = Object.fromEntries(
    (Object.keys(standard) as (keyof BlobFiles)[]).map((name) => {
      const stand = (replaced[name] as ((standard: unknown) => (...parameters: unknown[]) => unknown) | undefined)?.(standard[name])
      const run = (stand ?? standard[name]) as (...parameters: unknown[]) => unknown
      return [
        name,
        (...parameters: unknown[]): unknown => {
          calls.push(name)
          return run(...parameters)
        },
      ]
    })
  ) as unknown as BlobFiles
  return { store: directoryBlobStore({ root: directory.path }, { files, now: handClock().now }), calls }
}

/**
 * Builds a stand-in for a file function that throws.
 *
 * @param code - The system's code of the failure.
 * @returns What `watched` takes in the place of the function.
 */
const failing = (code: string) => (): (() => never) => () => {
  throw systemError(code)
}

/**
 * Lists what `.incoming` holds under the directory of the running test.
 *
 * @returns The names of its files.
 */
const incoming = (): string[] => readdirSync(directory.resolve('.incoming'))

describe('directoryBlobStore, the steps of a put', () => {
  it('DI-6 flushes the file and sets its time before it puts it in place', async () => {
    const { store, calls } = watched()
    await store.put('acme', DIGEST, HELLO)
    expect(calls).toEqual(['list', 'makeDirectory', 'writeStream', 'sync', 'setModified', 'makeDirectory', 'place', 'stat'])
  })

  it('sets the time of the file from its clock', async () => {
    const times: number[] = []
    const { store } = watched({
      setModified: (standard) => (path, milliseconds) => {
        times.push(milliseconds)
        standard(path, milliseconds)
      },
    })
    await store.put('acme', DIGEST, HELLO)
    expect(times).toEqual([1700000000000])
  })

  it('DI-4 resolves a put with the createdAt of the blob that was there when place answers false', async () => {
    const first = await watched().store.put('acme', DIGEST, HELLO)
    const clock = handClock()
    clock.shift(60000)
    const second = await directoryBlobStore({ root: directory.path }, { now: clock.now, files: { place: () => false } }).put(
      'acme',
      DIGEST,
      HELLO
    )
    expect(second).toEqual(first)
  })

  it('DI-4 removes the temporary file when place answers false', async () => {
    await watched().store.put('acme', DIGEST, HELLO)
    const { store, calls } = watched({ place: () => () => false })
    await store.put('acme', DIGEST, HELLO)
    expect({ left: incoming(), end: calls.slice(-3) }).toEqual({ left: [], end: ['place', 'remove', 'stat'] })
  })

  it('rejects with store-failed when the blob is not there after it was put in place', async () => {
    expect(await codeOf(watched({ place: () => () => false }).store.put('acme', DIGEST, HELLO))).toBe('store-failed')
  })

  it('DI-5 rejects with store-full when a write meets ENOSPC', async () => {
    const { store } = watched({
      writeStream: (standard) => (path) => {
        const stream = standard(path)
        stream._write = (_chunk, _encoding, done) => done(systemError('ENOSPC'))
        return stream
      },
    })
    expect(await codeOf(store.put('acme', DIGEST, HELLO))).toBe('store-full')
  })

  it('removes the temporary file after a write that failed', async () => {
    const { store } = watched({
      writeStream: (standard) => (path) => {
        const stream = standard(path)
        stream._write = (_chunk, _encoding, done) => done(systemError('EIO'))
        return stream
      },
    })
    await codeOf(store.put('acme', DIGEST, HELLO))
    expect(incoming()).toEqual([])
  })

  it.each(['list', 'makeDirectory', 'writeStream', 'sync', 'setModified', 'place', 'stat'] as const)(
    'rejects with store-failed when %s fails',
    async (name) => {
      expect(await codeOf(watched({ [name]: failing('EIO') }).store.put('acme', DIGEST, HELLO))).toBe('store-failed')
    }
  )

  it.each(['sync', 'setModified', 'place', 'stat'] as const)('rejects with store-full when %s meets a full volume', async (name) => {
    expect(await codeOf(watched({ [name]: failing('ENOSPC') }).store.put('acme', DIGEST, HELLO))).toBe('store-full')
  })

  it.each(['sync', 'setModified', 'place'] as const)('removes the temporary file when %s fails', async (name) => {
    await codeOf(watched({ [name]: failing('EIO') }).store.put('acme', DIGEST, HELLO))
    expect(incoming()).toEqual([])
  })

  it('destroys the body when the temporary file cannot be opened', async () => {
    const body = Readable.from([Buffer.from(HELLO)], { objectMode: false })
    await codeOf(watched({ writeStream: failing('EACCES') }).store.put('acme', DIGEST, body))
    expect(body.destroyed).toBe(true)
  })

  it('keeps what a put answers when the temporary file cannot be removed', async () => {
    const { store } = watched({ remove: failing('EACCES') })
    expect([await codeOf(store.put('acme', DIGEST, bytesOf('other bytes'))), await codeOf(store.put('acme', DIGEST, HELLO))]).toEqual([
      'store-digest-mismatch',
      'resolved',
    ])
  })

  it('looks for abandoned files again when the first look failed', async () => {
    let looks = 0
    const { store, calls } = watched({
      list: (standard) => (path) => {
        looks += 1
        if (looks === 1) {
          throw systemError('EIO')
        }
        return standard(path)
      },
    })
    await codeOf(store.put('acme', DIGEST, HELLO))
    await store.put('acme', DIGEST, HELLO)
    expect(calls.filter((name) => name === 'list').length).toBe(2)
  })

  it('leaves a name under .incoming that is no regular file', async () => {
    directory.mkdir('.incoming/a-directory')
    await watched().store.put('acme', DIGEST, HELLO)
    expect(incoming()).toEqual(['a-directory'])
  })
})

describe('directoryBlobStore, reading', () => {
  it.each(['get', 'exists'] as const)('rejects %s with store-failed when the stat fails', async (member) => {
    expect(await codeOf(watched({ stat: failing('EACCES') }).store[member]('acme', DIGEST))).toBe('store-failed')
  })

  it('rejects bytes with store-failed when the file cannot be read', async () => {
    const { store } = watched({ readStream: () => () => new Readable({ read: () => undefined }).destroy(systemError('EIO')) })
    await store.put('acme', DIGEST, HELLO)
    expect(await codeOf((await store.get('acme', DIGEST))?.bytes(1024) ?? Promise.resolve())).toBe('store-failed')
  })

  it('opens nothing until the stream or the bytes of a blob are asked for', async () => {
    const { store, calls } = watched()
    await store.put('acme', DIGEST, HELLO)
    calls.length = 0
    await store.get('acme', DIGEST)
    expect(calls).toEqual(['stat'])
  })

  it('rejects a list with store-failed when a directory cannot be read', async () => {
    expect(await codeOf(watched({ list: failing('EACCES') }).store.list('acme'))).toBe('store-failed')
  })

  it('lists past a stray file in a shard directory and a stray name beside the shards', async () => {
    const { store } = watched()
    await store.put('acme', DIGEST, HELLO)
    const tenant = `t-${sha256Hex('acme')}`
    writeFileSync(directory.resolve(tenant, DIGEST.slice(0, 2), 'notes.txt'), 'stray')
    writeFileSync(directory.resolve(tenant, 'README'), 'stray')
    directory.mkdir(`${tenant}/${DIGEST.slice(0, 2)}/${DIGEST.slice(0, 2)}${'0'.repeat(62)}`)
    writeFileSync(
      directory.resolve(tenant, DIGEST.slice(0, 2), `${DIGEST.slice(0, 2) === 'ff' ? '00' : 'ff'}${'0'.repeat(62)}`),
      'in the wrong shard'
    )
    expect((await store.list('acme')).data.map((info) => info.digest)).toEqual([DIGEST])
  })

  it('examines only the files of the page', async () => {
    const { store, calls } = watched()
    const bodies = ['a', 'b', 'c', 'd', 'e', 'f'].map(bytesOf)
    for (const body of bodies) {
      await store.put('acme', digestHex(body), body)
    }
    calls.length = 0
    await store.list('acme', { limit: 2 })
    expect(calls.filter((name) => name === 'stat').length).toBe(2)
  })

  it('reads only the shard directory a prefix of two characters allows', async () => {
    const { store, calls } = watched()
    const bodies = ['a', 'b', 'c', 'd', 'e', 'f'].map(bytesOf)
    for (const body of bodies) {
      await store.put('acme', digestHex(body), body)
    }
    calls.length = 0
    await store.list('acme', { prefix: digestHex(bodies[0]).slice(0, 2) })
    expect(calls.filter((name) => name === 'list').length).toBe(2)
  })
})
