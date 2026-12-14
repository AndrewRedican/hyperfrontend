import type { BackupStore } from './store'
import { createURL } from '@hyperfrontend/immutable-api-utils/built-in-copy/url'
import { describe, expect, it } from '@hyperfrontend/testing'
import { s3BackupStore } from './s3'

const OPEN = new AbortController().signal

/** One request a scripted store received. */
interface Asked {
  /** The HTTP method. */
  readonly method: string
  /** The URL, query included. */
  readonly url: string
}

/** A store over a `fetch` that answers what a test scripts, and the requests it received. */
interface Scripted {
  /** The store under test. */
  readonly store: BackupStore
  /** Every request, in order. */
  readonly asked: Asked[]
}

/**
 * Builds a store whose `fetch` answers each request with the next answer scripted, the last one again once they run out, as a broken or
 * hostile provider may: no signature is checked, since what is under test is how the store reads what it is answered.
 *
 * @param prefix - The store's prefix.
 * @param answers - Builds each answer, in order.
 * @returns The store and what it asked.
 */
function scripted(prefix: string, ...answers: readonly (() => Response)[]): Scripted {
  const asked: Asked[] = []
  const call = (async (input: string, init: RequestInit) => {
    asked.push({ method: init.method as string, url: input })
    return (answers[asked.length - 1] ?? (answers[answers.length - 1] as () => Response))()
  }) as typeof fetch
  const store = s3BackupStore({
    endpoint: 'https://s3.example.com',
    region: 'eu-central-1',
    bucket: 'backups',
    prefix,
    accessKeyId: 'AKIDEXAMPLE',
    secretAccessKey: 'a-secret-nobody-echoes',
    fetch: call,
  })
  return { store, asked }
}

/**
 * Builds a listing of objects.
 *
 * @param truncated - Whether it says the store holds more.
 * @param keys - The key of each object, in order.
 * @returns A builder of the answer.
 */
function objects(truncated: boolean, ...keys: readonly string[]): () => Response {
  const contents = keys.map(
    (key) => `<Contents><Key>${key}</Key><LastModified>2025-12-09T00:00:00.000Z</LastModified><Size>1</Size></Contents>`
  )
  return () => new Response(`<ListBucketResult><IsTruncated>${truncated}</IsTruncated>${contents.join('')}</ListBucketResult>`)
}

/**
 * Builds a listing of multipart uploads.
 *
 * @param markers - The next key marker and upload id marker, or `null` for a last page.
 * @param keys - The key of each upload, its id `id-<index>`.
 * @returns A builder of the answer.
 */
function uploads(markers: readonly [string, string] | null, ...keys: readonly string[]): () => Response {
  const listed = keys.map((key, index) => `<Upload><Key>${key}</Key><UploadId>id-${index}</UploadId></Upload>`).join('')
  const next =
    markers === null
      ? '<IsTruncated>false</IsTruncated>'
      : `<IsTruncated>true</IsTruncated><NextKeyMarker>${markers[0]}</NextKeyMarker><NextUploadIdMarker>${markers[1]}</NextUploadIdMarker>`
  return () => new Response(`<ListMultipartUploadsResult>${next}${listed}</ListMultipartUploadsResult>`)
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

describe('s3BackupStore list, from a store that answers amiss', () => {
  it('refuses a listing that says it holds more and names no key', async () => {
    const { store } = scripted('', objects(true))
    expect(await refusalOf(store.list('', null, OPEN))).toBe('backup-store-listing-stuck')
  })

  it('refuses a listing that says it holds more and names no key past the one it was given', async () => {
    const { store } = scripted('', objects(true, 'sets/a'))
    expect(await refusalOf(store.list('', 'sets/b', OPEN))).toBe('backup-store-listing-stuck')
  })

  it("answers the last key past the one it was given as the next page's start", async () => {
    const { store } = scripted('', objects(true, 'sets/c'))
    expect((await store.list('', 'sets/b', OPEN)).next).toBe('sets/c')
  })

  it('leaves out a key outside its prefix that the store answered', async () => {
    const { store } = scripted('forge/', objects(false, 'other/sets/a', 'forge/sets/b'))
    expect((await store.list('', null, OPEN)).objects.map((object) => object.key)).toEqual(['sets/b'])
  })

  it('refuses a listing over 16 MiB', async () => {
    const { store } = scripted('', () => new Response(' '.repeat(16777217)))
    expect(await refusalOf(store.list('', null, OPEN))).toBe('backup-store-answer-too-large')
  })

  it('names the status of a refusal whose body is larger than it reads', async () => {
    const { store } = scripted('', () => new Response(' '.repeat(1048576), { status: 500 }))
    expect(await refusalOf(store.list('', null, OPEN))).toBe('backup-store-status-500')
  })
})

describe('s3BackupStore abandon, from a store that answers amiss', () => {
  it('aborts no upload the store lists outside its prefix', async () => {
    const { store, asked } = scripted(
      'forge',
      uploads(null, 'other/sets/a/x.bundle', 'forge/sets/a/y.bundle'),
      () => new Response(null, { status: 204 })
    )
    await store.abandon?.(OPEN)
    expect(asked.filter((request) => request.method === 'DELETE').map((request) => createURL(request.url).pathname)).toEqual([
      '/backups/forge/sets/a/y.bundle',
    ])
  })

  it('refuses a listing that says it holds more and names no marker', async () => {
    const { store } = scripted('', uploads(['', '']))
    expect(await refusalOf(store.abandon?.(OPEN) as Promise<void>)).toBe('backup-store-listing-stuck')
  })

  it('refuses a listing that names the markers it was given', async () => {
    const { store } = scripted('', uploads(['sets/a', 'id-0']))
    expect(await refusalOf(store.abandon?.(OPEN) as Promise<void>)).toBe('backup-store-listing-stuck')
  })

  it('asks for the page after a marker that names another upload of the same key', async () => {
    const { store, asked } = scripted('', uploads(['sets/a', 'id-0']), uploads(['sets/a', 'id-1']), uploads(null))
    await store.abandon?.(OPEN)
    expect(asked.map((request) => createURL(request.url).searchParams.get('upload-id-marker'))).toEqual([null, 'id-0', 'id-1'])
  })
})
