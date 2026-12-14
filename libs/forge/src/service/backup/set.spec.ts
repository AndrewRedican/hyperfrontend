import type { BackupStore } from './store'
import { createHash } from 'node:crypto'
import { Readable } from 'node:stream'
import { describe, expect, it } from '@hyperfrontend/testing'
import { useTempDir } from '@hyperfrontend/testing/fs'
import {
  bytesOf,
  everyObject,
  fetchManifest,
  fileBody,
  headsDigest,
  measureFile,
  memoryBody,
  nextSetId,
  readManifest,
  SET_KEYS,
  setsOf,
  setTimeOf,
} from './set'
import { directoryBackupStore } from './store'

const OPEN = new AbortController().signal
const SET = '20261207020000123'
const DIGEST = 'a'.repeat(64)
const STORED = { key: `sets/${SET}/forge.db`, size: 3, sha256: DIGEST }
const REPOSITORY = { id: 'b'.repeat(32), path: 'acme/widgets', visibility: 'public', defaultBranch: 'main', heads: DIGEST, bundle: STORED }
const MANIFEST = { schema: 1, set: SET, startedAt: 1, endedAt: 2, repositories: [REPOSITORY], database: STORED }

/**
 * Reads a stream whole as text.
 *
 * @param stream - What a body or a store opened.
 * @returns Its text.
 */
async function textOf(stream: Readable): Promise<string> {
  return `${await bytesOf(stream, 1024)}`
}

describe('a set id', () => {
  it('names a time in UTC to the millisecond', () => {
    expect(setTimeOf(SET)).toBe(Date.UTC(2026, 11, 7, 2, 0, 0, 123))
  })

  it('is the turn’s start when the store holds no set', () => {
    expect(nextSetId(Date.UTC(2026, 11, 7, 2, 0, 0, 123), null)).toBe(SET)
  })

  it('is the turn’s start when the newest set is older', () => {
    expect(nextSetId(Date.UTC(2026, 11, 7, 2, 0, 0, 123), '20261206020000000')).toBe(SET)
  })

  it('is one millisecond after the newest set when the clock was set back', () => {
    expect(nextSetId(Date.UTC(2026, 11, 7, 1), SET)).toBe('20261207020000124')
  })

  it('is one millisecond after a set of the same millisecond', () => {
    expect(nextSetId(Date.UTC(2026, 11, 7, 2, 0, 0, 123), SET)).toBe('20261207020000124')
  })

  it('carries over the end of a year', () => {
    expect(nextSetId(0, '20261231235959999')).toBe('20270101000000000')
  })

  it('refuses to name a set after one of the last millisecond an id names', () => {
    expect(() => nextSetId(0, '99991231235959999')).toThrow('backup-set-id-exhausted')
  })

  it('names the last millisecond an id names', () => {
    expect(nextSetId(0, '99991231235959998')).toBe('99991231235959999')
  })
})

describe('SET_KEYS', () => {
  it('puts markers, manifests and objects under prefixes of their own', () => {
    expect({
      marker: SET_KEYS.marker(SET),
      manifest: SET_KEYS.manifest(SET),
      objects: SET_KEYS.objects(SET),
      bundle: SET_KEYS.bundle(SET, 'b'.repeat(32)),
      database: SET_KEYS.database(SET),
    }).toEqual({
      marker: `started/${SET}`,
      manifest: `manifests/${SET}.json`,
      objects: `sets/${SET}/`,
      bundle: `sets/${SET}/repositories/${'b'.repeat(32)}.bundle`,
      database: `sets/${SET}/forge.db`,
    })
  })
})

describe('headsDigest', () => {
  const expected = createHash('sha256').update('1 refs/heads/main\n2 refs/tags/v1\n').digest('hex')

  it('hashes the refs under refs/ in byte order and leaves HEAD out', () => {
    expect(headsDigest('2 refs/tags/v1\n1 HEAD\n1 refs/heads/main\n')).toBe(expected)
  })

  it('reads lines that end in a carriage return and a line feed alike', () => {
    expect(headsDigest('1 refs/heads/main\r\n2 refs/tags/v1\r\n')).toBe(expected)
  })
})

describe('readManifest', () => {
  it('reads a manifest', () => {
    expect(readManifest(JSON.stringify(MANIFEST))).toEqual(MANIFEST)
  })

  it('reads a manifest of a repository with no ref and of stores that were not copied', () => {
    const bare = { ...MANIFEST, repositories: [{ ...REPOSITORY, heads: null, bundle: null }], database: null }
    expect(readManifest(JSON.stringify(bare))).toEqual(bare)
  })

  it.each([
    ['text that is no JSON', '{'],
    ['null', 'null'],
    ['another schema', JSON.stringify({ ...MANIFEST, schema: 2 })],
    ['a set that is no text', JSON.stringify({ ...MANIFEST, set: 1 })],
    ['a set that is no id', JSON.stringify({ ...MANIFEST, set: '2026' })],
    ['a start that is no time', JSON.stringify({ ...MANIFEST, startedAt: '1' })],
    ['no end', JSON.stringify({ ...MANIFEST, endedAt: undefined })],
    ['a start before the epoch', JSON.stringify({ ...MANIFEST, startedAt: -1 })],
    ['a start past the last time a set id names', JSON.stringify({ ...MANIFEST, startedAt: 253402300800000 })],
    ['an end past the last time a set id names', JSON.stringify({ ...MANIFEST, endedAt: 8640000000000000 })],
    ['repositories that are no list', JSON.stringify({ ...MANIFEST, repositories: {} })],
    ['a repository that is null', JSON.stringify({ ...MANIFEST, repositories: [null] })],
    ['a repository id that is no text', JSON.stringify({ ...MANIFEST, repositories: [{ ...REPOSITORY, id: 1 }] })],
    ['a repository id that climbs', JSON.stringify({ ...MANIFEST, repositories: [{ ...REPOSITORY, id: '../../outside' }] })],
    ['a path that is no text', JSON.stringify({ ...MANIFEST, repositories: [{ ...REPOSITORY, path: 1 }] })],
    ['a visibility of its own', JSON.stringify({ ...MANIFEST, repositories: [{ ...REPOSITORY, visibility: 'secret' }] })],
    ['a default branch that is no text', JSON.stringify({ ...MANIFEST, repositories: [{ ...REPOSITORY, defaultBranch: null }] })],
    ['heads that are no text', JSON.stringify({ ...MANIFEST, repositories: [{ ...REPOSITORY, heads: 1 }] })],
    ['heads that are no digest', JSON.stringify({ ...MANIFEST, repositories: [{ ...REPOSITORY, heads: 'abc' }] })],
    ['a bundle without a key', JSON.stringify({ ...MANIFEST, repositories: [{ ...REPOSITORY, bundle: { ...STORED, key: 1 } }] })],
    ['a bundle whose key climbs', JSON.stringify({ ...MANIFEST, repositories: [{ ...REPOSITORY, bundle: { ...STORED, key: '../x' } }] })],
    ['no database member', JSON.stringify({ ...MANIFEST, database: undefined })],
    ['a database of no size', JSON.stringify({ ...MANIFEST, database: { ...STORED, size: 1.5 } })],
    ['a database whose digest is no text', JSON.stringify({ ...MANIFEST, database: { ...STORED, sha256: 1 } })],
    ['a database whose digest is no digest', JSON.stringify({ ...MANIFEST, database: { ...STORED, sha256: 'abc' } })],
  ])('refuses %s', (_what, text) => {
    expect(readManifest(text)).toBeNull()
  })
})

describe('bytesOf', () => {
  it('reads a stream whole', async () => {
    expect(await textOf(Readable.from([Buffer.from('ab'), Buffer.from('cd')]))).toBe('abcd')
  })

  it('answers null for a stream past its bound', async () => {
    expect(await bytesOf(Readable.from([Buffer.from('ab'), Buffer.from('cd')]), 3)).toBeNull()
  })
})

describe('a store’s sets', () => {
  const temp = useTempDir()

  it('answers null for a set without a manifest', async () => {
    expect(await fetchManifest(directoryBackupStore(temp.path), SET, OPEN)).toBeNull()
  })

  it('reads a set’s manifest', async () => {
    temp.write(`manifests/${SET}.json`, JSON.stringify(MANIFEST))
    expect(await fetchManifest(directoryBackupStore(temp.path), SET, OPEN)).toEqual(MANIFEST)
  })

  it('answers null for a manifest that names another set', async () => {
    temp.write('manifests/20261207020000999.json', JSON.stringify(MANIFEST))
    expect(await fetchManifest(directoryBackupStore(temp.path), '20261207020000999', OPEN)).toBeNull()
  })

  it('answers null for a manifest past its bound, read no further than it', async () => {
    const mebibyte = Buffer.alloc(1048576, 0x20)
    const oversized = {
      ...directoryBackupStore(temp.path),
      // how: one mebibyte of spaces again and again, past the 256 MiB a manifest may hold, without holding more than one in memory
      get: async () =>
        Readable.from(
          (function* spaces(): Generator<Buffer> {
            for (let sent = 0; sent <= 256; sent++) yield mebibyte
          })()
        ),
    }
    expect(await fetchManifest(oversized, SET, OPEN)).toBeNull()
  })

  it('answers null for a manifest that is none', async () => {
    temp.write(`manifests/${SET}.json`, '[]')
    expect(await fetchManifest(directoryBackupStore(temp.path), SET, OPEN)).toBeNull()
  })

  it('lists every object of a store whose listing has pages', async () => {
    const paged = {
      list: async (_prefix: string, after: string | null) =>
        after === null
          ? { objects: [{ key: 'a', size: 0, modifiedAt: 0 }], next: 'a' }
          : { objects: [{ key: 'b', size: 0, modifiedAt: 0 }], next: null },
    } as unknown as BackupStore
    expect((await everyObject(paged, '', OPEN)).map((object) => object.key)).toEqual(['a', 'b'])
  })

  it('reads the set ids of a listing, with the time each object was written, and leaves out any other key', () => {
    const objects = [`manifests/${SET}.json`, 'manifests/notes.json', `manifests/${SET}.txt`, 'manifests/1.json'].map((key) => ({
      key,
      size: 0,
      modifiedAt: 7,
    }))
    expect(setsOf(objects, SET_KEYS.manifests, '.json')).toEqual([[SET, 7]])
  })
})

describe('a body', () => {
  const temp = useTempDir()

  it('measures a file', async () => {
    temp.write('file', 'bytes')
    expect(await measureFile(temp.resolve('file'))).toEqual({ size: 5, sha256: createHash('sha256').update('bytes').digest('hex') })
  })

  it('opens a file whole', async () => {
    temp.write('file', 'bytes')
    expect(await textOf(fileBody(temp.resolve('file'), { size: 5, sha256: DIGEST }).open())).toBe('bytes')
  })

  it('opens a part of a file, its end left out', async () => {
    temp.write('file', 'bytes')
    expect(await textOf(fileBody(temp.resolve('file'), { size: 5, sha256: DIGEST }).open(1, 3))).toBe('yt')
  })

  it('opens an empty part of a file', async () => {
    temp.write('file', 'bytes')
    expect(await textOf(fileBody(temp.resolve('file'), { size: 5, sha256: DIGEST }).open(2, 2))).toBe('')
  })

  it('announces a file’s size and digest as measured', () => {
    expect(fileBody('unread', { size: 5, sha256: DIGEST })).toEqual(expect.objectContaining({ size: 5, sha256: DIGEST }))
  })

  it('holds bytes with their size and digest', () => {
    expect(memoryBody(Buffer.from('bytes'))).toEqual(
      expect.objectContaining({ size: 5, sha256: createHash('sha256').update('bytes').digest('hex') })
    )
  })

  it('opens bytes whole', async () => {
    expect(await textOf(memoryBody(Buffer.from('bytes')).open())).toBe('bytes')
  })

  it('opens a part of bytes', async () => {
    expect(await textOf(memoryBody(Buffer.from('bytes')).open(1, 3))).toBe('yt')
  })
})
