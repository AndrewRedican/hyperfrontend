import type { BackupBody, BackupStore } from './store'
import { createHash } from 'node:crypto'
import { fstatSync, openSync, readdirSync } from 'node:fs'
import { join, sep } from 'node:path'
import { Readable } from 'node:stream'
import { describe, expect, it } from '@hyperfrontend/testing'
import { useTempDir } from '@hyperfrontend/testing/fs'
import { directoryBackupStore, flushDirectory, isBackupKey, linkedBackupStore } from './store'

const OPEN = new AbortController().signal

/**
 * Builds what `put` is given from bytes held in memory.
 *
 * @param text - The object's bytes, as text.
 * @param claimed - What differs from the truth in the size or the digest announced.
 * @returns What `put` takes, announcing the truth unless told otherwise.
 */
function bodyOf(text: string, claimed: Partial<Pick<BackupBody, 'size' | 'sha256'>> = {}): BackupBody {
  const bytes = Buffer.from(text)
  return {
    open: () => Readable.from([bytes]),
    size: bytes.length,
    sha256: createHash('sha256').update(bytes).digest('hex'),
    ...claimed,
  }
}

/**
 * Reads an object whole.
 *
 * @param store - The directory store under test.
 * @param key - The object's key.
 * @returns Its bytes as text, or `null` when there is none.
 */
async function textOf(store: BackupStore, key: string): Promise<string | null> {
  const stream = await store.get(key, OPEN)
  if (stream === null) return null
  const chunks: Buffer[] = []
  for await (const chunk of stream) chunks.push(chunk as Buffer)
  return Buffer.concat(chunks).toString('utf8')
}

/**
 * Lists every key of a store under a prefix, a page at a time.
 *
 * @param store - The directory store under test.
 * @param prefix - What every listed key starts with.
 * @returns The keys, in the order the pages gave them.
 */
async function keysOf(store: BackupStore, prefix: string): Promise<string[]> {
  const keys: string[] = []
  let after: string | null = null
  do {
    const page = await store.list(prefix, after, OPEN)
    keys.push(...page.objects.map((object) => object.key))
    after = page.next
  } while (after !== null)
  return keys
}

/**
 * Settles a call and answers the message it rejected with.
 *
 * @param call - A call to the store, started.
 * @returns The rejection's message, or `null` when it resolved.
 */
async function refusalOf(call: Promise<unknown>): Promise<string | null> {
  return call.then(
    () => null,
    (error: Error) => error.message
  )
}

describe('isBackupKey', () => {
  it.each(['a', 'manifests/20261207020000000.json', 'sets/20261207020000000/repositories/9f1c.bundle', '0._-', 'a'.repeat(255)])(
    'takes %s',
    (key) => {
      expect(isBackupKey(key)).toBe(true)
    }
  )

  it.each(['', '/a', 'a/', 'a//b', '.', '..', 'sets/../forge.db', 'sets/.hidden', 'Sets/a', 'a b', 'a\\b', '-a', 'a'.repeat(256)])(
    'refuses %s',
    (key) => {
      expect(isBackupKey(key)).toBe(false)
    }
  )
})

describe('directoryBackupStore', () => {
  const temp = useTempDir()

  it('writes an object at its key, in a root it makes', async () => {
    const store = directoryBackupStore(temp.resolve('backups'))
    await store.put('sets/1/forge.db', bodyOf('the database'), OPEN)
    expect(temp.read('backups/sets/1/forge.db')).toBe('the database')
  })

  it('leaves no unfinished file beside an object it wrote', async () => {
    const store = directoryBackupStore(temp.path)
    await store.put('sets/1/forge.db', bodyOf('the database'), OPEN)
    expect(readdirSync(temp.resolve('sets/1'))).toEqual(['forge.db'])
  })

  it('writes an empty object', async () => {
    const store = directoryBackupStore(temp.path)
    await store.put('started/1', bodyOf(''), OPEN)
    expect(await textOf(store, 'started/1')).toBe('')
  })

  it('refuses a key that exists and keeps the object under it', async () => {
    const store = directoryBackupStore(temp.path)
    await store.put('a/b', bodyOf('first'), OPEN)
    expect({ refusal: await refusalOf(store.put('a/b', bodyOf('second'), OPEN)), kept: temp.read('a/b') }).toEqual({
      refusal: 'backup-key-exists',
      kept: 'first',
    })
  })

  it('refuses a key that came to exist while its object was written', async () => {
    const store = directoryBackupStore(temp.path)
    const body = bodyOf('late')
    const racing: BackupBody = {
      ...body,
      open: () => {
        temp.write('a/b', 'first')
        return body.open()
      },
    }
    expect({ refusal: await refusalOf(store.put('a/b', racing, OPEN)), files: readdirSync(temp.resolve('a')) }).toEqual({
      refusal: 'backup-key-exists',
      files: ['b'],
    })
  })

  it('refuses with the link’s own error where the file system makes no hard link, and leaves nothing', async () => {
    const store = linkedBackupStore(temp.path, () => {
      throw Object.assign(new Error('EPERM: operation not permitted, link'), { code: 'EPERM' })
    })
    expect({ refusal: await refusalOf(store.put('a/b', bodyOf('bytes'), OPEN)), files: readdirSync(temp.resolve('a')) }).toEqual({
      refusal: 'EPERM: operation not permitted, link',
      files: [],
    })
  })

  it.each([
    ['a size', { size: 3 }],
    ['a digest', { sha256: '0'.repeat(64) }],
  ])('refuses bytes that are not of %s announced, and leaves nothing', async (_what, claimed) => {
    const store = directoryBackupStore(temp.path)
    expect({ refusal: await refusalOf(store.put('a/b', bodyOf('bytes', claimed), OPEN)), files: readdirSync(temp.resolve('a')) }).toEqual({
      refusal: 'backup-object-mismatch',
      files: [],
    })
  })

  it('leaves nothing of a put whose signal aborted', async () => {
    const store = directoryBackupStore(temp.path)
    const stopped = new AbortController()
    stopped.abort()
    await refusalOf(store.put('a/b', bodyOf('bytes'), stopped.signal))
    expect(readdirSync(temp.resolve('a'))).toEqual([])
  })

  it.each(['../outside', 'a/b.partial-0123456789abcdef', 'A'])('refuses to put the key %s', async (key) => {
    expect(await refusalOf(directoryBackupStore(temp.path).put(key, bodyOf('x'), OPEN))).toBe('backup-key-invalid')
  })

  it('refuses to read a key that climbs', async () => {
    expect(await refusalOf(directoryBackupStore(temp.path).get('../outside', OPEN))).toBe('backup-key-invalid')
  })

  it('refuses to delete a key that climbs', async () => {
    expect(await refusalOf(directoryBackupStore(temp.path).delete('../outside', OPEN))).toBe('backup-key-invalid')
  })

  it('answers null for an object that is not there', async () => {
    expect(await textOf(directoryBackupStore(temp.path), 'a/b')).toBeNull()
  })

  it('answers null for a key that names a directory', async () => {
    const store = directoryBackupStore(temp.path)
    await store.put('a/b', bodyOf('x'), OPEN)
    expect(await textOf(store, 'a')).toBeNull()
  })

  it('lists nothing in a root that was never made', async () => {
    expect(await directoryBackupStore(temp.resolve('missing')).list('', null, OPEN)).toEqual({ objects: [], next: null })
  })

  it('lists the keys under a prefix in key order', async () => {
    temp.writeTree({ 'sets/2/b': 'x', 'sets/2/a.b': 'x', 'sets/2/a/b': 'x', 'sets/20/a': 'x', 'sets/1/a': 'x', 'started/2': 'x' })
    expect(await keysOf(directoryBackupStore(temp.path), 'sets/2')).toEqual(['sets/2/a.b', 'sets/2/a/b', 'sets/2/b', 'sets/20/a'])
  })

  it('lists an object with its size and the time it was written', async () => {
    const store = directoryBackupStore(temp.path)
    await store.put('started/1', bodyOf('four'), OPEN)
    expect((await store.list('started/', null, OPEN)).objects).toEqual([{ key: 'started/1', size: 4, modifiedAt: expect.any(Number) }])
  })

  it('lists only the keys after the one given', async () => {
    temp.writeTree({ 'started/1': '', 'started/2': '', 'started/3': '' })
    expect((await directoryBackupStore(temp.path).list('started/', 'started/1', OPEN)).objects.map((object) => object.key)).toEqual([
      'started/2',
      'started/3',
    ])
  })

  it('leaves out unfinished files and files whose names are no key', async () => {
    temp.writeTree({ 'sets/1/a': 'x', 'sets/1/b.partial-0123456789abcdef': 'x', 'sets/1/UPPER': 'x', 'sets/1/.hidden': 'x' })
    expect(await keysOf(directoryBackupStore(temp.path), '')).toEqual(['sets/1/a'])
  })

  it('answers a thousand objects a page, and the key the next page starts after', async () => {
    temp.writeTree(Object.fromEntries(Array.from({ length: 1001 }, (_, index) => [`started/${`${index}`.padStart(4, '0')}`, ''])))
    const page = await directoryBackupStore(temp.path).list('started/', null, OPEN)
    expect({ objects: page.objects.length, next: page.next }).toEqual({ objects: 1000, next: 'started/0999' })
  })

  it('reaches every object through its pages', async () => {
    temp.writeTree(Object.fromEntries(Array.from({ length: 1001 }, (_, index) => [`started/${`${index}`.padStart(4, '0')}`, ''])))
    expect((await keysOf(directoryBackupStore(temp.path), 'started/')).length).toBe(1001)
  })

  it('removes an object and the directories that emptied, up to the root', async () => {
    temp.writeTree({ 'sets/1/repositories/a.bundle': 'x', 'sets/2/forge.db': 'x' })
    await directoryBackupStore(temp.path).delete('sets/1/repositories/a.bundle', OPEN)
    expect(readdirSync(temp.resolve('sets'))).toEqual(['2'])
  })

  it('keeps the root when its last object is removed', async () => {
    temp.writeTree({ a: 'x' })
    await directoryBackupStore(temp.path).delete('a', OPEN)
    expect(readdirSync(temp.path)).toEqual([])
  })

  it('keeps a root given with a trailing separator, and what is above it, when its last object is removed', async () => {
    temp.writeTree({ 'store/sets/1/a.bundle': 'x' })
    await directoryBackupStore(`${join(temp.path, 'store')}${sep}`).delete('sets/1/a.bundle', OPEN)
    expect(readdirSync(temp.path)).toEqual(['store'])
  })

  it('resolves for an object that is not there', async () => {
    expect(await refusalOf(directoryBackupStore(temp.path).delete('sets/1/a', OPEN))).toBeNull()
  })

  it('abandons every unfinished file and no object', async () => {
    temp.writeTree({ 'sets/1/a': 'x', 'sets/1/a.partial-0123456789abcdef': 'x', 'b.partial-fedcba9876543210': 'x' })
    await (directoryBackupStore(temp.path).abandon as NonNullable<BackupStore['abandon']>)(OPEN)
    expect({ root: readdirSync(temp.path), set: readdirSync(temp.resolve('sets/1')) }).toEqual({ root: ['sets'], set: ['a'] })
  })

  it('abandons nothing in a root that was never made', async () => {
    const store = directoryBackupStore(temp.resolve('missing'))
    expect(await refusalOf((store.abandon as NonNullable<BackupStore['abandon']>)(OPEN))).toBeNull()
  })
})

describe('flushDirectory', () => {
  const temp = useTempDir()

  it('returns for a directory, whether the platform opens one or not', () => {
    expect(() => flushDirectory(temp.path)).not.toThrow()
  })

  it('returns where a directory cannot be opened', () => {
    const refuse = (): number => {
      throw new Error('EISDIR')
    }
    expect(() => flushDirectory(temp.path, { open: refuse })).not.toThrow()
  })

  /**
   * Flushes the spec's directory through a descriptor of a file in it, which the spec can watch, and a flush of the spec's own.
   *
   * @param sync - What stands in for the file system's flush.
   * @returns The descriptor it was given.
   */
  const flushWith = (sync: (descriptor: number) => void): number => {
    temp.write('file', 'x')
    const descriptor = openSync(temp.resolve('file'), 'r')
    flushDirectory(temp.path, { open: () => descriptor, sync })
    return descriptor
  }

  it('flushes the descriptor it opened', () => {
    const synced: number[] = []
    const descriptor = flushWith((flushed) => {
      synced.push(flushed)
    })
    expect(synced).toEqual([descriptor])
  })

  it('closes what it opened after its flush', () => {
    const descriptor = flushWith(() => undefined)
    // why: a descriptor that was closed can no longer be read from
    expect(() => fstatSync(descriptor)).toThrow('EBADF')
  })

  it('closes what it opened when the flush is refused, as Windows refuses a directory', () => {
    const descriptor = flushWith(() => {
      throw new Error('EPERM')
    })
    expect(() => fstatSync(descriptor)).toThrow('EBADF')
  })
})
