import type { S3Seen, S3StandIn } from '../__test-utils__/s3'
import type { BackupBody } from './store'
import { createMap } from '@hyperfrontend/immutable-api-utils/built-in-copy/map'
import { describe, expect, it } from '@hyperfrontend/testing'
import { s3StandIn } from '../__test-utils__/s3'
import { s3BackupStore } from './s3'
import { memoryBody } from './set'

const OPEN = new AbortController().signal
// note: An object of ten bytes over a threshold and a part size of four: three parts, the last of two.
const TEN = memoryBody(Buffer.from('abcdefghij'))
const SMALL = { multipartBytes: 4, partBytes: 4 }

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
 * Tells whether a request sends a part.
 *
 * @param request - A request a stand-in received.
 * @returns `true` for a `PUT` that names a part.
 */
function isPart(request: S3Seen): boolean {
  return request.method === 'PUT' && 'partNumber' in request.query
}

/**
 * Tells whether a request completes an upload.
 *
 * @param request - A request a stand-in received.
 * @returns `true` for a `POST` that names an upload.
 */
function isCompletion(request: S3Seen): boolean {
  return request.method === 'POST' && 'uploadId' in request.query
}

/**
 * Leaves multipart uploads open in a stand-in, as a crashed turn does.
 *
 * @param stand - The S3 store the uploads are left in.
 * @param keys - The key of each upload.
 */
function leave(stand: S3StandIn, ...keys: readonly string[]): void {
  keys.forEach((key, index) => stand.uploads.set(`upload-${index}`, { key, parts: createMap<number, Buffer>() }))
}

describe('s3BackupStore put above the threshold', () => {
  it('uploads the object in parts that the store joins', async () => {
    const stand = await s3StandIn()
    await s3BackupStore({ ...stand.options, ...SMALL, prefix: 'forge' }).put('sets/a/x.bundle', TEN, OPEN)
    expect(stand.objects.get('forge/sets/a/x.bundle')?.bytes.toString()).toBe('abcdefghij')
  })

  it('sends parts of the part size in order, the last one shorter', async () => {
    const stand = await s3StandIn()
    await s3BackupStore({ ...stand.options, ...SMALL }).put('a/b', TEN, OPEN)
    expect(stand.seen.filter(isPart).map((request) => [request.query['partNumber'], request.bytes])).toEqual([
      ['1', 4],
      ['2', 4],
      ['3', 2],
    ])
  })

  it('leaves no upload open once it completed', async () => {
    const stand = await s3StandIn()
    await s3BackupStore({ ...stand.options, ...SMALL }).put('a/b', TEN, OPEN)
    expect(stand.uploads.size).toBe(0)
  })

  it('sends an object of exactly the threshold in one PUT', async () => {
    const stand = await s3StandIn()
    await s3BackupStore({ ...stand.options, multipartBytes: 10, partBytes: 4 }).put('a/b', TEN, OPEN)
    expect(stand.seen.map((request) => request.method)).toEqual(['GET', 'PUT'])
  })

  it('refuses a key that exists before it starts an upload', async () => {
    const stand = await s3StandIn()
    stand.objects.set('a/b', { bytes: Buffer.from('first'), modifiedAt: 0 })
    expect({
      refusal: await refusalOf(s3BackupStore({ ...stand.options, ...SMALL }).put('a/b', TEN, OPEN)),
      requests: stand.seen.length,
    }).toEqual({
      refusal: 'backup-key-exists',
      requests: 1,
    })
  })

  it('sends a part again after the store failed it', async () => {
    const stand = await s3StandIn()
    stand.fault = (request, index) => (isPart(request) && stand.seen.slice(0, index).filter(isPart).length === 1 ? 500 : null)
    await s3BackupStore({ ...stand.options, ...SMALL }).put('a/b', TEN, OPEN)
    expect(stand.objects.get('a/b')?.bytes.toString()).toBe('abcdefghij')
  })

  it('sends a part again after its connection was cut', async () => {
    const stand = await s3StandIn()
    stand.fault = (request, index) => (isPart(request) && stand.seen.slice(0, index).filter(isPart).length === 0 ? 'reset' : null)
    await s3BackupStore({ ...stand.options, ...SMALL }).put('a/b', TEN, OPEN)
    expect(stand.objects.get('a/b')?.bytes.toString()).toBe('abcdefghij')
  })

  it('rejects with the last failure of a part the store fails every time', async () => {
    const stand = await s3StandIn()
    stand.fault = (request) => (isPart(request) ? 503 : null)
    expect(await refusalOf(s3BackupStore({ ...stand.options, ...SMALL }).put('a/b', TEN, OPEN))).toBe('backup-store-status-503')
  })

  it('tries a part three times and no more', async () => {
    const stand = await s3StandIn()
    stand.fault = (request) => (isPart(request) ? 503 : null)
    await refusalOf(s3BackupStore({ ...stand.options, ...SMALL }).put('a/b', TEN, OPEN))
    expect(stand.seen.filter(isPart).length).toBe(3)
  })

  it('aborts the upload of a part it gave up', async () => {
    const stand = await s3StandIn()
    stand.fault = (request) => (isPart(request) ? 503 : null)
    await refusalOf(s3BackupStore({ ...stand.options, ...SMALL }).put('a/b', TEN, OPEN))
    expect({ uploads: stand.uploads.size, objects: stand.objects.size }).toEqual({ uploads: 0, objects: 0 })
  })

  it('refuses a completion the store answers with 200 and an error', async () => {
    const stand = await s3StandIn()
    stand.fault = (request) => (isCompletion(request) ? 'failed-completion' : null)
    expect(await refusalOf(s3BackupStore({ ...stand.options, ...SMALL }).put('a/b', TEN, OPEN))).toBe('backup-store-complete-failed')
  })

  it('aborts the upload whose completion failed', async () => {
    const stand = await s3StandIn()
    stand.fault = (request) => (isCompletion(request) ? 'failed-completion' : null)
    await refusalOf(s3BackupStore({ ...stand.options, ...SMALL }).put('a/b', TEN, OPEN))
    expect(stand.uploads.size).toBe(0)
  })

  it("rejects with the upload's failure when its abort fails as well", async () => {
    const stand = await s3StandIn()
    stand.fault = (request) => (isPart(request) ? 503 : request.method === 'DELETE' ? 'reset' : null)
    expect(await refusalOf(s3BackupStore({ ...stand.options, ...SMALL }).put('a/b', TEN, OPEN))).toBe('backup-store-status-503')
  })

  it('sends no part once its signal aborted', async () => {
    const stand = await s3StandIn()
    const turn = new AbortController()
    // why: the first read of a range is the hashing of the first part, after the upload was created and before anything of it is sent
    const body: BackupBody = { ...TEN, open: (start, end) => (start === undefined ? TEN.open() : (turn.abort(), TEN.open(start, end))) }
    expect({
      refusal: await refusalOf(s3BackupStore({ ...stand.options, ...SMALL }).put('a/b', body, turn.signal)),
      parts: stand.seen.filter(isPart).length,
    }).toEqual({
      refusal: 'backup-aborted',
      parts: 0,
    })
  })

  it('aborts the upload of a turn whose signal aborted, on a signal of its own', async () => {
    const stand = await s3StandIn()
    const turn = new AbortController()
    const body: BackupBody = { ...TEN, open: (start, end) => (start === undefined ? TEN.open() : (turn.abort(), TEN.open(start, end))) }
    await refusalOf(s3BackupStore({ ...stand.options, ...SMALL }).put('a/b', body, turn.signal))
    expect(stand.uploads.size).toBe(0)
  })

  it('does not send a part again once its signal aborted', async () => {
    const stand = await s3StandIn()
    const turn = new AbortController()
    stand.fault = (request) => (isPart(request) ? (turn.abort(), 503) : null)
    await refusalOf(s3BackupStore({ ...stand.options, ...SMALL }).put('a/b', TEN, turn.signal))
    expect(stand.seen.filter(isPart).length).toBe(1)
  })

  it('completes without a condition unless told to', async () => {
    const stand = await s3StandIn()
    await s3BackupStore({ ...stand.options, ...SMALL }).put('a/b', TEN, OPEN)
    expect('if-none-match' in (stand.seen.find(isCompletion) as S3Seen).headers).toBe(false)
  })

  it('completes with If-None-Match with conditionalPut', async () => {
    const stand = await s3StandIn()
    await s3BackupStore({ ...stand.options, ...SMALL, conditionalPut: true }).put('a/b', TEN, OPEN)
    expect((stand.seen.find(isCompletion) as S3Seen).headers['if-none-match']).toBe('*')
  })

  it('reads the 412 of a completion as the key existing', async () => {
    const stand = await s3StandIn({ conditional: true })
    // why: a second writer's object, written while this store sent its parts
    stand.fault = (request) =>
      isCompletion(request) ? (stand.objects.set('a/b', { bytes: Buffer.from('theirs'), modifiedAt: 0 }), null) : null
    expect({
      refusal: await refusalOf(s3BackupStore({ ...stand.options, ...SMALL, conditionalPut: true }).put('a/b', TEN, OPEN)),
      kept: stand.objects.get('a/b')?.bytes.toString(),
    }).toEqual({ refusal: 'backup-key-exists', kept: 'theirs' })
  })
})

describe('s3BackupStore abandon', () => {
  it('aborts every multipart upload under its prefix', async () => {
    const stand = await s3StandIn()
    leave(stand, 'forge/sets/a/x.bundle', 'forge/sets/a/y.bundle')
    await s3BackupStore({ ...stand.options, prefix: 'forge' }).abandon?.(OPEN)
    expect(stand.uploads.size).toBe(0)
  })

  it('leaves an upload outside its prefix', async () => {
    const stand = await s3StandIn()
    leave(stand, 'forge/sets/a/x.bundle', 'other/sets/a/x.bundle')
    await s3BackupStore({ ...stand.options, prefix: 'forge' }).abandon?.(OPEN)
    expect([...stand.uploads.values()].map((upload) => upload.key)).toEqual(['other/sets/a/x.bundle'])
  })

  it('aborts every upload of the bucket without a prefix', async () => {
    const stand = await s3StandIn()
    leave(stand, 'forge/sets/a/x.bundle', 'other/sets/a/x.bundle')
    await s3BackupStore(stand.options).abandon?.(OPEN)
    expect(stand.uploads.size).toBe(0)
  })

  it('leaves an upload whose key is no backup key, in a bucket without a prefix', async () => {
    const stand = await s3StandIn()
    leave(stand, 'sets/a/x.bundle', 'Photos/IMG 1.JPG')
    await s3BackupStore(stand.options).abandon?.(OPEN)
    expect([...stand.uploads.values()].map((upload) => upload.key)).toEqual(['Photos/IMG 1.JPG'])
  })

  it('follows the listing through its pages', async () => {
    const stand = await s3StandIn({ uploadPageSize: 1 })
    leave(stand, 'a/x', 'a/x', 'b/y')
    await s3BackupStore(stand.options).abandon?.(OPEN)
    expect({ left: stand.uploads.size, listings: stand.seen.filter((request) => request.method === 'GET').length }).toEqual({
      left: 0,
      listings: 3,
    })
  })

  it('aborts an upload under a prefix that holds what XML escapes', async () => {
    const stand = await s3StandIn()
    leave(stand, 'a & <b> "c" \'d\'/sets/a/x.bundle')
    await s3BackupStore({ ...stand.options, prefix: 'a & <b> "c" \'d\'' }).abandon?.(OPEN)
    expect(stand.uploads.size).toBe(0)
  })

  it('resolves when an upload it listed is gone', async () => {
    const stand = await s3StandIn()
    leave(stand, 'a/x')
    stand.fault = (request) => (request.method === 'DELETE' ? 404 : null)
    expect(await refusalOf(s3BackupStore(stand.options).abandon?.(OPEN) as Promise<void>)).toBeNull()
  })

  it('rejects with the status of a listing the store fails', async () => {
    const stand = await s3StandIn()
    stand.fault = () => 500
    expect(await refusalOf(s3BackupStore(stand.options).abandon?.(OPEN) as Promise<void>)).toBe('backup-store-status-500')
  })
})

describe('s3BackupStore addressing', () => {
  it('names the bucket in the path when told path', async () => {
    const stand = await s3StandIn()
    await s3BackupStore({ ...stand.options, addressing: 'path' }).put('a/b', TEN, OPEN)
    expect(stand.seen.map((request) => request.host)).toEqual([stand.endpoint.slice(7), stand.endpoint.slice(7)])
  })

  it('names the bucket in the host when told virtual, the signature made for that host', async () => {
    const stand = await s3StandIn()
    await s3BackupStore(stand.virtual).put('a/b', TEN, OPEN)
    expect({ hosts: stand.seen.map((request) => request.host), written: stand.objects.get('a/b')?.bytes.toString() }).toEqual({
      hosts: [`forge-backups.${stand.virtual.endpoint.slice(7)}`, `forge-backups.${stand.virtual.endpoint.slice(7)}`],
      written: 'abcdefghij',
    })
  })

  it('lists and uploads in parts through a virtual host', async () => {
    const stand = await s3StandIn()
    const store = s3BackupStore({ ...stand.virtual, ...SMALL, prefix: 'forge' })
    await store.put('a/b', TEN, OPEN)
    expect((await store.list('', null, OPEN)).objects.map((object) => [object.key, object.size])).toEqual([['a/b', 10]])
  })
})
