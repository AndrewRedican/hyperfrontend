import type { BlobPage, BlobStore } from '../contract'
import type { BlobHarness, ConformanceApi, Opened } from './conformance-api'
import { Readable } from 'node:stream'
import { createError } from '@hyperfrontend/immutable-api-utils/built-in-copy/error'
import { isInteger } from '@hyperfrontend/immutable-api-utils/built-in-copy/number'
import { isFrozen } from '@hyperfrontend/immutable-api-utils/built-in-copy/object'
import { promiseAll } from '@hyperfrontend/immutable-api-utils/built-in-copy/promise'
import { createUint8Array } from '@hyperfrontend/immutable-api-utils/built-in-copy/typed-arrays'
import { withStore } from './conformance-api'
import { blobMemberCases } from './conformance-members'
import { bytesOf, codeOf, digestHex, textOf } from './harness'

/** One case of the run, given a store of its own. */
type Case = (opened: Opened<BlobStore>) => Promise<void>

const INVALID = 'store-argument-invalid'

const HELLO = bytesOf('hello, blob')

const BAD_DIGESTS: readonly (readonly [string, string])[] = [
  ['an upper-case digest', digestHex(HELLO).toUpperCase()],
  ['a digest of 63 characters', digestHex(HELLO).slice(1)],
  ['a digest with ../ inside 64 characters', `../${digestHex(HELLO).slice(3)}`],
]

const BAD_PREFIXES: readonly (readonly [string, string])[] = [
  ['a prefix with an upper-case letter', 'AB'],
  ['a prefix with a non-hexadecimal character', 'ag'],
  ['a prefix of 65 characters', 'a'.repeat(65)],
]

/**
 * Builds a stream that yields bytes in chunks.
 *
 * @param bytes - The bytes of the body.
 * @param chunkBytes - The size of a chunk.
 * @returns A stream of the bytes that nothing has read yet.
 */
function streamOf(bytes: Uint8Array, chunkBytes = 4): Readable {
  const chunks: Buffer[] = []
  for (let start = 0; start < bytes.byteLength; start += chunkBytes) {
    chunks.push(Buffer.from(bytes.subarray(start, start + chunkBytes)))
  }
  return Readable.from(chunks, { objectMode: false })
}

/**
 * Reads a stream to its end.
 *
 * @param stream - A stream of bytes.
 * @returns Everything it yielded, as text.
 */
async function drained(stream: Readable): Promise<string> {
  const chunks: Buffer[] = []
  for await (const chunk of stream) {
    chunks.push(chunk as Buffer)
  }
  return Buffer.concat(chunks).toString('utf8')
}

/**
 * Stores text as a blob of the tenant `acme` and answers its digest.
 *
 * @param store - The store under test.
 * @param text - The text whose bytes are the blob.
 * @returns The digest the blob is stored under.
 */
async function stored(store: BlobStore, text: string): Promise<string> {
  const bytes = bytesOf(text)
  await store.put('acme', digestHex(bytes), bytes)
  return digestHex(bytes)
}

/**
 * Registers the cases of `put`, `get` and `exists`: B-1 to B-12 and B-19 to B-24.
 *
 * @param api - The test functions of whoever runs it.
 * @param harness - The implementation under test.
 */
function bodyCases(api: ConformanceApi, harness: BlobHarness): void {
  const { unitMs: unit, maxBytes } = harness
  const digest = digestHex(HELLO)
  const run = (name: string, body: Case): void => api.it(name, () => withStore(harness, body))

  run('B-1 put of bytes resolves with the digest, the size and the tenant', async ({ store }) => {
    const info = await store.put('acme', digest, HELLO)
    api.expect({ tenant: info.tenant, digest: info.digest, size: info.size }).toEqual({ tenant: 'acme', digest, size: HELLO.byteLength })
  })
  run('B-2 the stream of a blob yields the bytes', async ({ store }) => {
    await store.put('acme', digest, HELLO)
    const blob = await store.get('acme', digest)
    api.expect(blob === null ? null : await drained(blob.stream())).toEqual('hello, blob')
  })
  run('B-3 bytes(limit) returns the bytes', async ({ store }) => {
    await store.put('acme', digest, HELLO)
    const blob = await store.get('acme', digest)
    api.expect(blob === null ? null : textOf(await blob.bytes(HELLO.byteLength))).toEqual('hello, blob')
  })
  run('B-4 bytes with a limit below the size is store-value-too-large', async ({ store }) => {
    await store.put('acme', digest, HELLO)
    const blob = await store.get('acme', digest)
    api.expect(blob === null ? null : await codeOf(blob.bytes(HELLO.byteLength - 1))).toEqual('store-value-too-large')
  })
  for (const limit of [0, -1, 1.5]) {
    run(`B-4 bytes with a limit of ${limit} is store-argument-invalid`, async ({ store }) => {
      await store.put('acme', digest, HELLO)
      const blob = await store.get('acme', digest)
      api.expect(blob === null ? null : await codeOf(blob.bytes(limit))).toEqual(INVALID)
    })
  }
  run('B-5 put of a stream stores the same blob as put of its bytes', async ({ store }) => {
    const info = await store.put('acme', digest, streamOf(HELLO))
    const blob = await store.get('acme', digest)
    api.expect({ size: info.size, bytes: blob === null ? null : textOf(await blob.bytes(1024)) }).toEqual({
      size: HELLO.byteLength,
      bytes: 'hello, blob',
    })
  })
  run('B-6 a body with another digest is store-digest-mismatch', async ({ store }) => {
    api
      .expect([
        await codeOf(store.put('acme', digest, bytesOf('other bytes'))),
        await codeOf(store.put('acme', digest, streamOf(bytesOf('other bytes')))),
      ])
      .toEqual(['store-digest-mismatch', 'store-digest-mismatch'])
  })
  run('B-7 exists is false after a body with another digest', async ({ store }) => {
    await codeOf(store.put('acme', digest, bytesOf('other bytes')))
    api.expect(await store.exists('acme', digest)).toEqual(false)
  })
  run('B-8 a second put of the same blob resolves with the createdAt of the first', async ({ store, pass }) => {
    const first = await store.put('acme', digest, HELLO)
    await pass(10 * unit)
    const second = await store.put('acme', digest, streamOf(HELLO))
    api.expect(second).toEqual(first)
  })
  run('B-9 a second put with wrong bytes is store-digest-mismatch and the blob reads as before', async ({ store }) => {
    await store.put('acme', digest, HELLO)
    const code = await codeOf(store.put('acme', digest, bytesOf('other bytes')))
    const blob = await store.get('acme', digest)
    api
      .expect({ code, bytes: blob === null ? null : textOf(await blob.bytes(1024)) })
      .toEqual({ code: 'store-digest-mismatch', bytes: 'hello, blob' })
  })
  run('B-10 exists is true for a stored blob and false for an unknown digest', async ({ store }) => {
    await store.put('acme', digest, HELLO)
    api.expect([await store.exists('acme', digest), await store.exists('acme', digestHex(bytesOf('unknown')))]).toEqual([true, false])
  })
  run('B-11 get of an unknown digest is null', async ({ store }) => {
    api.expect(await store.get('acme', digest)).toEqual(null)
  })
  run('B-12 a digest stored by one tenant is absent for another', async ({ store }) => {
    await store.put('acme', digest, HELLO)
    api
      .expect([await store.get('globex', digest), await store.exists('globex', digest), (await store.list('globex')).data.length])
      .toEqual([null, false, 0])
  })
  run('B-19 a body over the bound of the store is store-value-too-large and nothing is stored', async ({ store }) => {
    const large = createUint8Array(maxBytes + 1)
    api
      .expect([
        await codeOf(store.put('acme', digestHex(large), large)),
        await codeOf(store.put('acme', digestHex(large), streamOf(large, 256))),
        await store.exists('acme', digestHex(large)),
      ])
      .toEqual(['store-value-too-large', 'store-value-too-large', false])
  })
  run('B-19 a body of exactly the bound is stored', async ({ store }) => {
    const largest = createUint8Array(maxBytes)
    api.expect((await store.put('acme', digestHex(largest), streamOf(largest, 256))).size).toEqual(maxBytes)
  })
  run('B-20 a body stream that fails rejects with the error of the stream', async ({ store }) => {
    const failure = createError('the upload was cut')
    const body = new Readable({ read: () => body.destroy(failure) })
    api
      .expect(
        await store.put('acme', digest, body).then(
          () => null,
          (error: unknown) => error === failure
        )
      )
      .toEqual(true)
  })
  run('B-20 nothing is stored after a body stream failed', async ({ store }) => {
    const body = new Readable({ read: () => body.destroy(createError('the upload was cut')) })
    await store.put('acme', digest, body).catch(() => null)
    api.expect([await store.exists('acme', digest), (await store.list('acme')).data.length]).toEqual([false, 0])
  })
  run('B-21 a body stream is destroyed after a failed put', async ({ store }) => {
    const mismatched = streamOf(bytesOf('other bytes'))
    const refused = streamOf(HELLO)
    const large = streamOf(createUint8Array(maxBytes + 1), 256)
    await codeOf(store.put('acme', digest, mismatched))
    await codeOf(store.put('acme', 'no digest', refused))
    await codeOf(store.put('acme', digest, large))
    api.expect([mismatched.destroyed, refused.destroyed, large.destroyed]).toEqual([true, true, true])
  })
  run('B-22 the empty blob is stored and read', async ({ store }) => {
    const empty = createUint8Array(0)
    const info = await store.put('acme', digestHex(empty), empty)
    const blob = await store.get('acme', digestHex(empty))
    api
      .expect({
        size: info.size,
        bytes: blob === null ? null : (await blob.bytes(1)).byteLength,
        stream: blob === null ? null : await drained(blob.stream()),
      })
      .toEqual({ size: 0, bytes: 0, stream: '' })
  })
  if (harness.exact) {
    run('B-23 createdAt is the clock at the first put, a whole number', async ({ store, pass }) => {
      const first = await store.put('acme', digest, HELLO)
      await pass(7)
      const other = bytesOf('seven milliseconds later')
      const second = await store.put('acme', digestHex(other), other)
      api.expect({ whole: isInteger(first.createdAt), later: second.createdAt - first.createdAt }).toEqual({ whole: true, later: 7 })
    })
  } else {
    run('B-23r createdAt is a positive whole number, and a second put resolves with the same one', async ({ store, pass }) => {
      const first = await store.put('acme', digest, HELLO)
      await pass(10 * unit)
      const second = await store.put('acme', digest, HELLO)
      api
        .expect({ whole: isInteger(first.createdAt) && first.createdAt > 0, same: second.createdAt === first.createdAt })
        .toEqual({ whole: true, same: true })
    })
  }
  run('B-24 two puts of one digest started together both resolve', async ({ store }) => {
    const [left, right] = await promiseAll([store.put('acme', digest, streamOf(HELLO)), store.put('acme', digest, HELLO)])
    api
      .expect({ same: left.createdAt === right.createdAt, sizes: [left.size, right.size], listed: (await store.list('acme')).data.length })
      .toEqual({
        same: true,
        sizes: [HELLO.byteLength, HELLO.byteLength],
        listed: 1,
      })
  })
}

/**
 * Registers the cases of `list` and of refused arguments: B-13 to B-18 and B-25.
 *
 * @param api - The test functions of whoever runs it.
 * @param harness - The implementation under test.
 */
function listCases(api: ConformanceApi, harness: BlobHarness): void {
  const run = (name: string, body: Case): void => api.it(name, () => withStore(harness, body))
  const texts = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h', 'i', 'j', 'k', 'l', 'm', 'n', 'o', 'p', 'q']
  const storeAll = async (store: BlobStore): Promise<string[]> => {
    const digests: string[] = []
    for (const text of texts) {
      digests.push(await stored(store, text))
    }
    return digests.sort()
  }

  run('B-13 list is in ascending order of digest', async ({ store }) => {
    const digests = await storeAll(store)
    api.expect((await store.list('acme')).data.map((info) => info.digest)).toEqual(digests)
  })
  run('B-13 list gives the size and the tenant of each blob', async ({ store }) => {
    const digest = await stored(store, 'hello, blob')
    const [info] = (await store.list('acme')).data
    api.expect({ tenant: info.tenant, digest: info.digest, size: info.size }).toEqual({ tenant: 'acme', digest, size: HELLO.byteLength })
  })
  for (const length of [1, 2, 3]) {
    run(`B-14 list with a prefix of ${length} returns only its matches`, async ({ store }) => {
      const digests = await storeAll(store)
      const prefix = digests[7].slice(0, length)
      api
        .expect((await store.list('acme', { prefix })).data.map((info) => info.digest))
        .toEqual(digests.filter((digest) => digest.startsWith(prefix)))
    })
  }
  run('B-15 walking by after visits every blob once, and the last page has no after', async ({ store }) => {
    const digests = await storeAll(store)
    const visited: string[] = []
    const cursors: (string | undefined)[] = []
    for (let after: string | undefined, walking = true; walking; walking = after !== undefined) {
      const page: BlobPage = await store.list('acme', { limit: 5, after })
      visited.push(...page.data.map((info) => info.digest))
      cursors.push(page.after)
      after = page.after
    }
    api.expect({ visited, cursors }).toEqual({ visited: digests, cursors: [digests[4], digests[9], digests[14], undefined] })
  })
  run('B-15 a page that ends at the last blob has no after', async ({ store }) => {
    const digests = await storeAll(store)
    const page = await store.list('acme', { limit: 2, after: digests[14] })
    api
      .expect({ digests: page.data.map((info) => info.digest), after: page.after })
      .toEqual({ digests: digests.slice(15), after: undefined })
  })
  run('B-16 list of a tenant with nothing is empty', async ({ store }) => {
    const page = await store.list('acme')
    api.expect({ blobs: page.data.length, after: page.after }).toEqual({ blobs: 0, after: undefined })
  })
  for (const [name, prefix] of BAD_PREFIXES) {
    run(`B-17 ${name} is store-argument-invalid`, async ({ store }) => {
      api.expect(await codeOf(store.list('acme', { prefix }))).toEqual(INVALID)
    })
  }
  for (const limit of [0, 201, 1.5]) {
    run(`B-17 a limit of ${limit} is store-argument-invalid`, async ({ store }) => {
      api.expect(await codeOf(store.list('acme', { limit }))).toEqual(INVALID)
    })
  }
  for (const [name, digest] of BAD_DIGESTS) {
    run(`B-18 ${name} is store-argument-invalid, and nothing is written`, async ({ store }) => {
      api
        .expect([
          await codeOf(store.put('acme', digest, HELLO)),
          await codeOf(store.get('acme', digest)),
          await codeOf(store.exists('acme', digest)),
          (await store.list('acme')).data.length,
        ])
        .toEqual([INVALID, INVALID, INVALID, 0])
    })
  }
  run('B-18 a bad tenant is store-argument-invalid', async ({ store }) => {
    const digest = digestHex(HELLO)
    api
      .expect([
        await codeOf(store.put('', digest, HELLO)),
        await codeOf(store.get('', digest)),
        await codeOf(store.exists('', digest)),
        await codeOf(store.list('')),
      ])
      .toEqual([INVALID, INVALID, INVALID, INVALID])
  })
  run('B-18 a body that is neither bytes nor a stream is store-argument-invalid', async ({ store }) => {
    api.expect(await codeOf(store.put('acme', digestHex(HELLO), 'hello, blob' as unknown as Uint8Array))).toEqual(INVALID)
  })
  run('B-25 a cursor that is no digest, or lies outside the prefix, is store-cursor-invalid', async ({ store }) => {
    const digest = await stored(store, 'hello, blob')
    const other = digest.startsWith('a') ? 'b' : 'a'
    api
      .expect([await codeOf(store.list('acme', { after: 'abc' })), await codeOf(store.list('acme', { after: digest, prefix: other }))])
      .toEqual(['store-cursor-invalid', 'store-cursor-invalid'])
  })
  run('B-25 a cursor inside the prefix is accepted', async ({ store }) => {
    const digest = await stored(store, 'hello, blob')
    api.expect((await store.list('acme', { after: digest, prefix: digest.slice(0, 2) })).data.length).toEqual(0)
  })
  run('B-25 a returned page, its list and its entries are frozen, and so is a blob', async ({ store }) => {
    const digest = await stored(store, 'hello, blob')
    const page = await store.list('acme')
    api
      .expect([isFrozen(page), isFrozen(page.data), isFrozen(page.data[0]), isFrozen(await store.get('acme', digest))])
      .toEqual([true, true, true, true])
  })
}

/**
 * Registers the conformance run of a blob store: one group named `BlobStore (<label>)` and one case per behaviour the interface promises.
 * It imports no test runner and never touches a clock, so an adapter in another repository runs it as a built-in does.
 *
 * @param api - The test functions of whoever runs it.
 * @param harness - The implementation under test.
 *
 * @example Running it against a built-in from a spec file
 * ```typescript
 * import { describe, expect, it } from '@hyperfrontend/testing'
 *
 * blobConformance({ describe, it, expect }, harness)
 * ```
 */
export function blobConformance(api: ConformanceApi, harness: BlobHarness): void {
  api.describe(`BlobStore (${harness.label})`, () => {
    bodyCases(api, harness)
    listCases(api, harness)
    blobMemberCases(api, harness)
  })
}
