import type { S3Seen, S3StandIn } from '../__test-utils__/s3'
import type { S3BackupStoreOptions } from './s3'
import type { BackupBody, BackupStore } from './store'
import { createHash } from 'node:crypto'
import { Readable } from 'node:stream'
import { describe, expect, it } from '@hyperfrontend/testing'
import { s3StandIn } from '../__test-utils__/s3'
import { s3BackupStore } from './s3'

const OPEN = new AbortController().signal
const VALID: S3BackupStoreOptions = {
  endpoint: 'https://s3.example.com',
  region: 'eu-central-1',
  bucket: 'backups',
  accessKeyId: 'AKIDEXAMPLE',
  secretAccessKey: 'a-secret-nobody-echoes',
}
const ENDPOINT_PROBLEM = '"endpoint" must be an https origin, or an http origin on a loopback host, with no path, query or credentials.'
const SIZE_PROBLEM = 'must be an integer from 1 to 5,368,709,120.'
const BUCKET_PROBLEM =
  '"bucket" must be 3 to 63 lower-case letters, digits, dots and hyphens, a letter or a digit at each end, for virtual addressing.'
const PREFIX_PROBLEM =
  '"prefix" must be a text of segments joined by single slashes, with no "." or ".." segment and no slash at the start.'
// note: The hand clock of the service's specs, 2025-12-09T00:00:00Z.
const WRITTEN = 1765238400000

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
 * @param store - The store under test.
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
 * Reads how a call was refused.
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

/**
 * Reads what a construction was refused with.
 *
 * @param options - Options the store refuses.
 * @returns The error thrown.
 */
function problemOf(options: object): Error {
  try {
    s3BackupStore(options as S3BackupStoreOptions)
  } catch (error) {
    return error as Error
  }
  return new Error('constructed')
}

/**
 * Puts objects into a stand-in without a request.
 *
 * @param stand - The S3 store to fill.
 * @param keys - The keys, each holding its own name as its bytes.
 */
function seed(stand: S3StandIn, ...keys: readonly string[]): void {
  for (const key of keys) stand.objects.set(key, { bytes: Buffer.from(key), modifiedAt: WRITTEN })
}

/**
 * Finds the one `PUT` a stand-in received.
 *
 * @param stand - The S3 store that received it.
 * @returns What it received.
 */
function putOf(stand: S3StandIn): S3Seen {
  return stand.seen.find((request) => request.method === 'PUT') as S3Seen
}

describe('s3BackupStore options', () => {
  it('builds a store over an https endpoint without a request', () => {
    expect(typeof s3BackupStore(VALID).put).toBe('function')
  })

  it.each([
    'no url',
    'http://s3.example.com',
    'ftp://s3.example.com',
    'https://s3.example.com/bucket',
    'https://s3.example.com/?versions',
    'https://name@s3.example.com',
    'https://:word@s3.example.com',
  ])('refuses the endpoint %s', (endpoint) => {
    expect(problemOf({ ...VALID, endpoint }).message).toBe(`Invalid s3BackupStore options:\n  - ${ENDPOINT_PROBLEM}`)
  })

  it.each(['region', 'bucket', 'accessKeyId', 'secretAccessKey'])('refuses an empty %s', (name) => {
    expect(problemOf({ ...VALID, [name]: '' }).message).toBe(
      `Invalid s3BackupStore options:\n  - "${name}" must be a text that is not empty.`
    )
  })

  it('refuses a member that is no text', () => {
    expect(problemOf({ ...VALID, region: 7 }).message).toBe(
      'Invalid s3BackupStore options:\n  - "region" must be a text that is not empty.'
    )
  })

  it('refuses an addressing that is neither', () => {
    expect(problemOf({ ...VALID, addressing: 'dns' }).message).toBe(
      'Invalid s3BackupStore options:\n  - "addressing" must be path or virtual.'
    )
  })

  it('refuses virtual addressing with an endpoint that is an address of numbers', () => {
    expect(problemOf({ ...VALID, endpoint: 'https://192.0.2.7', addressing: 'virtual' }).message).toBe(
      'Invalid s3BackupStore options:\n  - "addressing" virtual needs an endpoint and a bucket that make a host name together.'
    )
  })

  it('refuses virtual addressing with a bucket that is no label of a host name, as a host and as a bucket', () => {
    expect(problemOf({ ...VALID, bucket: 'a b', addressing: 'virtual' }).message).toBe(
      `Invalid s3BackupStore options:\n  - "addressing" virtual needs an endpoint and a bucket that make a host name together.\n  - ${BUCKET_PROBLEM}`
    )
  })

  it.each(['Backups', 'ab', 'a'.repeat(64), '-backups', 'backups-', 'bück'])('refuses virtual addressing with the bucket %s', (bucket) => {
    expect(problemOf({ ...VALID, bucket, addressing: 'virtual' }).message).toBe(`Invalid s3BackupStore options:\n  - ${BUCKET_PROBLEM}`)
  })

  it('takes a bucket of capitals with path addressing', () => {
    expect(typeof s3BackupStore({ ...VALID, bucket: 'Backups' }).put).toBe('function')
  })

  it.each(['forge/backups', '.', '..'])(
    'refuses the bucket %s with path addressing, which would move the path that was signed',
    (bucket) => {
      expect(problemOf({ ...VALID, bucket }).message).toBe(
        'Invalid s3BackupStore options:\n  - "bucket" must hold no slash and be no "." or "..".'
      )
    }
  )

  it.each(['/forge', 'forge//sets', './forge', 'forge/..', 'forge/./sets', 7])('refuses the prefix %s', (prefix) => {
    expect(problemOf({ ...VALID, prefix }).message).toBe(`Invalid s3BackupStore options:\n  - ${PREFIX_PROBLEM}`)
  })

  it('takes a prefix of segments that ends in a slash', () => {
    expect(typeof s3BackupStore({ ...VALID, prefix: 'acme/forge.v1/' }).put).toBe('function')
  })

  it('names the endpoint alone when it is no URL and the addressing is virtual', () => {
    expect(problemOf({ ...VALID, endpoint: 'no url', addressing: 'virtual' }).message).toBe(
      `Invalid s3BackupStore options:\n  - ${ENDPOINT_PROBLEM}`
    )
  })

  it.each([0, 1.5, 5368709121])('refuses the multipart threshold %s', (multipartBytes) => {
    expect(problemOf({ ...VALID, multipartBytes }).message).toBe(`Invalid s3BackupStore options:\n  - "multipartBytes" ${SIZE_PROBLEM}`)
  })

  it('refuses a part size out of range', () => {
    expect(problemOf({ ...VALID, partBytes: 0 }).message).toBe(`Invalid s3BackupStore options:\n  - "partBytes" ${SIZE_PROBLEM}`)
  })

  it('refuses a member it does not know', () => {
    expect(problemOf({ ...VALID, acl: 'private' }).message).toBe(
      'Invalid s3BackupStore options:\n  - "acl" is not an option of s3BackupStore.'
    )
  })

  it('names every problem at once', () => {
    expect(problemOf({ ...VALID, bucket: '', addressing: 'dns' }).message).toBe(
      'Invalid s3BackupStore options:\n  - "bucket" must be a text that is not empty.\n  - "addressing" must be path or virtual.'
    )
  })

  it('echoes no value', () => {
    expect(
      problemOf({ ...VALID, endpoint: 'https://s3.example.com/a-secret-nobody-echoes', addressing: 'a-secret-nobody-echoes' }).message
    ).not.toContain('a-secret-nobody-echoes')
  })

  it('throws a TypeError', () => {
    expect(problemOf({ ...VALID, region: '' })).toBeInstanceOf(TypeError)
  })
})

describe('s3BackupStore put', () => {
  it('writes an object under its key', async () => {
    const stand = await s3StandIn()
    await s3BackupStore(stand.options).put('sets/a/forge.db', bodyOf('hello'), OPEN)
    expect(stand.objects.get('sets/a/forge.db')?.bytes.toString()).toBe('hello')
  })

  it('writes an object of no bytes', async () => {
    const stand = await s3StandIn()
    await s3BackupStore(stand.options).put('started/a', bodyOf(''), OPEN)
    expect(stand.objects.get('started/a')?.bytes.length).toBe(0)
  })

  it('sends the length and the SHA-256 of the object, the body never chunked', async () => {
    const stand = await s3StandIn()
    await s3BackupStore(stand.options).put('a/b', bodyOf('hello'), OPEN)
    expect(putOf(stand)).toEqual(
      expect.objectContaining({
        bytes: 5,
        headers: expect.objectContaining({
          'content-length': '5',
          'x-amz-content-sha256': '2cf24dba5fb0a30e26e83b2ac5b9e29e1b161e5c1fa7425e73043362938b9824',
        }),
      })
    )
  })

  it('refuses a key that exists and keeps the object under it', async () => {
    const stand = await s3StandIn()
    seed(stand, 'a/b')
    expect({
      refusal: await refusalOf(s3BackupStore(stand.options).put('a/b', bodyOf('second'), OPEN)),
      kept: stand.objects.get('a/b')?.bytes.toString(),
    }).toEqual({
      refusal: 'backup-key-exists',
      kept: 'a/b',
    })
  })

  it('sends no PUT for a key the listing shows', async () => {
    const stand = await s3StandIn()
    seed(stand, 'a/b')
    await refusalOf(s3BackupStore({ ...stand.options, conditionalPut: true }).put('a/b', bodyOf('second'), OPEN))
    expect(stand.seen.map((request) => request.method)).toEqual(['GET'])
  })

  it('writes a key that a longer key starts with', async () => {
    const stand = await s3StandIn()
    seed(stand, 'a/b.old')
    await s3BackupStore(stand.options).put('a/b', bodyOf('hello'), OPEN)
    expect([...stand.objects.keys()].sort()).toEqual(['a/b', 'a/b.old'])
  })

  it('refuses a key that is no backup key, without a request', async () => {
    const stand = await s3StandIn()
    expect({
      refusal: await refusalOf(s3BackupStore(stand.options).put('../outside', bodyOf('x'), OPEN)),
      requests: stand.seen.length,
    }).toEqual({
      refusal: 'backup-key-invalid',
      requests: 0,
    })
  })

  it('is refused by a store that computes another signature', async () => {
    const stand = await s3StandIn()
    expect(await refusalOf(s3BackupStore({ ...stand.options, secretAccessKey: 'another-secret-key' }).put('a/b', bodyOf('x'), OPEN))).toBe(
      'backup-store-status-403'
    )
  })

  it('is refused by the store when the bytes are not those of the digest announced', async () => {
    const stand = await s3StandIn()
    expect(await refusalOf(s3BackupStore(stand.options).put('a/b', bodyOf('hello', { sha256: bodyOf('other').sha256 }), OPEN))).toBe(
      'backup-store-status-400'
    )
  })

  it('rejects with the status of a PUT the store fails', async () => {
    const stand = await s3StandIn()
    stand.fault = (request) => (request.method === 'PUT' ? 503 : null)
    expect(await refusalOf(s3BackupStore(stand.options).put('a/b', bodyOf('x'), OPEN))).toBe('backup-store-status-503')
  })

  it('sends no condition unless told to', async () => {
    const stand = await s3StandIn()
    await s3BackupStore(stand.options).put('a/b', bodyOf('x'), OPEN)
    expect('if-none-match' in putOf(stand).headers).toBe(false)
  })

  it('sends If-None-Match with conditionalPut', async () => {
    const stand = await s3StandIn()
    await s3BackupStore({ ...stand.options, conditionalPut: true }).put('a/b', bodyOf('x'), OPEN)
    expect(putOf(stand).headers['if-none-match']).toBe('*')
  })

  it('reads the 412 of a store that honours the condition as the key existing', async () => {
    const stand = await s3StandIn({ conditional: true })
    // why: a second writer's object, written between this store's listing and its PUT
    stand.fault = (request) => (request.method === 'PUT' ? (seed(stand, 'a/b'), null) : null)
    expect(await refusalOf(s3BackupStore({ ...stand.options, conditionalPut: true }).put('a/b', bodyOf('second'), OPEN))).toBe(
      'backup-key-exists'
    )
  })

  it('writes under a prefix, a slash added', async () => {
    const stand = await s3StandIn()
    await s3BackupStore({ ...stand.options, prefix: 'forge' }).put('a/b', bodyOf('x'), OPEN)
    expect([...stand.objects.keys()]).toEqual(['forge/a/b'])
  })

  it('adds no slash to a prefix that ends in one', async () => {
    const stand = await s3StandIn()
    await s3BackupStore({ ...stand.options, prefix: 'forge/' }).put('a/b', bodyOf('x'), OPEN)
    expect([...stand.objects.keys()]).toEqual(['forge/a/b'])
  })

  it('rejects once its signal aborted', async () => {
    const stand = await s3StandIn()
    expect(await refusalOf(s3BackupStore(stand.options).put('a/b', bodyOf('x'), AbortSignal.abort()))).toBe('This operation was aborted')
  })
})

describe('s3BackupStore get', () => {
  it('answers the bytes of an object', async () => {
    const stand = await s3StandIn()
    seed(stand, 'forge/a/b')
    expect(await textOf(s3BackupStore({ ...stand.options, prefix: 'forge' }), 'a/b')).toBe('forge/a/b')
  })

  it('answers null for an object that is not there', async () => {
    const stand = await s3StandIn()
    expect(await textOf(s3BackupStore(stand.options), 'a/b')).toBeNull()
  })

  it('rejects with any other status', async () => {
    const stand = await s3StandIn()
    stand.fault = () => 500
    expect(await refusalOf(s3BackupStore(stand.options).get('a/b', OPEN))).toBe('backup-store-status-500')
  })

  it('refuses a key that is no backup key', async () => {
    const stand = await s3StandIn()
    expect(await refusalOf(s3BackupStore(stand.options).get('A', OPEN))).toBe('backup-key-invalid')
  })
})

describe('s3BackupStore list', () => {
  it("answers the objects under a prefix in key order, each with its size and the store's time", async () => {
    const stand = await s3StandIn()
    seed(stand, 'sets/b', 'sets/a', 'manifests/a.json')
    expect(await s3BackupStore(stand.options).list('sets/', null, OPEN)).toEqual({
      objects: [
        { key: 'sets/a', size: 6, modifiedAt: WRITTEN },
        { key: 'sets/b', size: 6, modifiedAt: WRITTEN },
      ],
      next: null,
    })
  })

  it("answers keys without the store's prefix, and nothing outside it", async () => {
    const stand = await s3StandIn()
    seed(stand, 'forge/sets/a', 'other/sets/a')
    expect((await s3BackupStore({ ...stand.options, prefix: 'forge' }).list('', null, OPEN)).objects.map((object) => object.key)).toEqual([
      'sets/a',
    ])
  })

  it('starts after the key it is given', async () => {
    const stand = await s3StandIn()
    seed(stand, 'forge/a', 'forge/b', 'forge/c')
    expect((await s3BackupStore({ ...stand.options, prefix: 'forge' }).list('', 'a', OPEN)).objects.map((object) => object.key)).toEqual([
      'b',
      'c',
    ])
  })

  it('asks for 1,000 keys a page', async () => {
    const stand = await s3StandIn()
    await s3BackupStore(stand.options).list('', null, OPEN)
    expect(stand.seen[0]?.query).toEqual({ 'list-type': '2', prefix: '', 'max-keys': '1000' })
  })

  it("answers the last key as the next page's start when the store holds more", async () => {
    const stand = await s3StandIn({ pageSize: 2 })
    seed(stand, 'a', 'b', 'c')
    expect(await s3BackupStore(stand.options).list('', null, OPEN)).toEqual({
      objects: [expect.objectContaining({ key: 'a' }), expect.objectContaining({ key: 'b' })],
      next: 'b',
    })
  })

  it('leaves out an object whose key is no backup key', async () => {
    const stand = await s3StandIn()
    seed(stand, 'Report & <notes>.txt', 'a')
    expect((await s3BackupStore(stand.options).list('', null, OPEN)).objects.map((object) => object.key)).toEqual(['a'])
  })

  it('rejects with the status of a listing the store fails', async () => {
    const stand = await s3StandIn()
    stand.fault = () => 500
    expect(await refusalOf(s3BackupStore(stand.options).list('', null, OPEN))).toBe('backup-store-status-500')
  })
})

describe('s3BackupStore delete', () => {
  it('removes an object', async () => {
    const stand = await s3StandIn()
    seed(stand, 'forge/a/b')
    await s3BackupStore({ ...stand.options, prefix: 'forge' }).delete('a/b', OPEN)
    expect(stand.objects.size).toBe(0)
  })

  it('resolves for an object that is not there', async () => {
    const stand = await s3StandIn()
    expect(await refusalOf(s3BackupStore(stand.options).delete('a/b', OPEN))).toBeNull()
  })

  it('resolves when a store answers 404 for an object that is not there', async () => {
    const stand = await s3StandIn()
    stand.fault = () => 404
    expect(await refusalOf(s3BackupStore(stand.options).delete('a/b', OPEN))).toBeNull()
  })

  it('rejects with any other status', async () => {
    const stand = await s3StandIn()
    stand.fault = () => 500
    expect(await refusalOf(s3BackupStore(stand.options).delete('a/b', OPEN))).toBe('backup-store-status-500')
  })

  it('refuses a key that is no backup key', async () => {
    const stand = await s3StandIn()
    expect(await refusalOf(s3BackupStore(stand.options).delete('a//b', OPEN))).toBe('backup-key-invalid')
  })
})
