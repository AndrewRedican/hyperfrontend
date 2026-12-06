import type { KeyValueEntry, KeyValueStore } from '../contract'
import type { ConformanceApi, KeyValueHarness, Opened } from './conformance-api'
import { createError } from '@hyperfrontend/immutable-api-utils/built-in-copy/error'
import { isInteger, NUMBER_NaN } from '@hyperfrontend/immutable-api-utils/built-in-copy/number'
import { isFrozen } from '@hyperfrontend/immutable-api-utils/built-in-copy/object'
import { promiseAll } from '@hyperfrontend/immutable-api-utils/built-in-copy/promise'
import { createArrayBuffer, createUint8Array } from '@hyperfrontend/immutable-api-utils/built-in-copy/typed-arrays'
import { isHttpError } from '../../service/http-error'
import { isStoreError } from '../store-error'
import { withStore } from './conformance-api'
import { keyValueCompareAndSetCases } from './conformance-kv-cas'
import { keyValueMemberCases } from './conformance-members'
import { bytesOf, codeOf, textOf } from './harness'

/** One case of the run, given a store of its own. */
type Case = (opened: Opened<KeyValueStore>) => Promise<void>

const INVALID = 'store-argument-invalid'

// note: The longest lifetime a write accepts: ten years of milliseconds.
const TEN_YEARS_MS = 315360000000

const BAD_TENANTS: readonly (readonly [string, string])[] = [
  ['an empty tenant', ''],
  ['a tenant of 129 characters', 'a'.repeat(129)],
  ['a tenant with a space', 'ac me'],
  ['a tenant with a non-ASCII letter', 'acmé'],
  ['a tenant with a control character', 'ac\u0001me'],
]

const BAD_KEYS: readonly (readonly [string, string])[] = [
  ['an empty key', ''],
  ['a key of 257 characters', 'k'.repeat(257)],
  ['a key with a space', 'a key'],
  ['a key with a non-ASCII letter', 'clé'],
  ['a key with a control character', 'k\u0001'],
]

const BAD_LIFETIMES: readonly number[] = [0, -1, 1.5, NUMBER_NaN, TEN_YEARS_MS + 1]

/**
 * Reads the text under a key.
 *
 * @param store - The store under test.
 * @param tenant - The tenant to read in.
 * @param key - Which entry of the tenant to read.
 * @returns The value as text, or `null` when the store holds no live entry there.
 */
async function read(store: KeyValueStore, tenant: string, key: string): Promise<string | null> {
  const entry = await store.get(tenant, key)
  return entry === null ? null : textOf(entry.value)
}

/**
 * Reads the entry a case just wrote.
 *
 * @param store - The store under test.
 * @param key - Which entry of the tenant `acme` to read.
 * @returns What `get` resolved, which is never `null` here.
 * @throws {Error} When the store holds no live entry under it, which fails the case.
 */
async function entryAt(store: KeyValueStore, key: string): Promise<KeyValueEntry> {
  const entry = await store.get('acme', key)
  if (entry === null) {
    throw createError(`The store holds no entry under "${key}".`)
  }
  return entry
}

/**
 * Collects the codes the five members reject with for one tenant and one key.
 *
 * @param store - The store under test.
 * @param tenant - The tenant to pass.
 * @param key - The key to pass.
 * @returns The code of each member's rejection, in the order of the interface.
 */
function codesOfEveryMember(store: KeyValueStore, tenant: string, key: string): Promise<string[]> {
  return promiseAll([
    codeOf(store.get(tenant, key)),
    codeOf(store.set(tenant, key, bytesOf('value'))),
    codeOf(store.delete(tenant, key)),
    codeOf(store.compareAndSet(tenant, key, null, bytesOf('value'))),
    codeOf(store.take(tenant, key)),
  ])
}

/**
 * Registers the cases of reading, writing and expiry: KV-1 to KV-12.
 *
 * @param api - The test functions of whoever runs it.
 * @param harness - The implementation under test.
 */
function lifetimeCases(api: ConformanceApi, harness: KeyValueHarness): void {
  const { unitMs: unit } = harness
  const run = (name: string, body: Case): void => api.it(name, () => withStore(harness, body))

  run('KV-1 get of a key never written is null', async ({ store }) => {
    api.expect(await store.get('acme', 'missing')).toEqual(null)
  })
  run('KV-2 get after set returns the bytes', async ({ store }) => {
    await store.set('acme', 'greeting', bytesOf('hello'))
    api.expect(await read(store, 'acme', 'greeting')).toEqual('hello')
  })
  run('KV-3 the entry names its tenant and its key', async ({ store }) => {
    await store.set('acme', 'greeting', bytesOf('hello'))
    const entry = await entryAt(store, 'greeting')
    api.expect({ tenant: entry.tenant, key: entry.key }).toEqual({ tenant: 'acme', key: 'greeting' })
  })
  run('KV-5 expiresAt is null for a write without ttlMs', async ({ store }) => {
    await store.set('acme', 'kept', bytesOf('value'))
    api.expect((await entryAt(store, 'kept')).expiresAt).toEqual(null)
  })
  if (harness.exact) {
    run('KV-4 createdAt is the clock at the write', async ({ store, pass }) => {
      await store.set('acme', 'first', bytesOf('value'))
      await pass(7)
      await store.set('acme', 'second', bytesOf('value'))
      api.expect((await entryAt(store, 'second')).createdAt - (await entryAt(store, 'first')).createdAt).toEqual(7)
    })
    run('KV-6 expiresAt is the clock plus ttlMs', async ({ store, pass }) => {
      await store.set('acme', 'first', bytesOf('value'))
      await pass(5)
      await store.set('acme', 'second', bytesOf('value'), { ttlMs: 10 })
      api.expect(((await entryAt(store, 'second')).expiresAt as number) - (await entryAt(store, 'first')).createdAt).toEqual(15)
    })
    run('KV-10 an entry is absent at exactly expiresAt', async ({ store, pass }) => {
      await store.set('acme', 'brief', bytesOf('value'), { ttlMs: 10 })
      await pass(10)
      api.expect(await store.get('acme', 'brief')).toEqual(null)
    })
    run('KV-11 an entry is present one millisecond before expiresAt', async ({ store, pass }) => {
      await store.set('acme', 'brief', bytesOf('value'), { ttlMs: 10 })
      await pass(9)
      api.expect(await read(store, 'acme', 'brief')).toEqual('value')
    })
  } else {
    run('KV-4r and KV-6r expiresAt minus createdAt is ttlMs, and createdAt is a positive integer', async ({ store }) => {
      await store.set('acme', 'brief', bytesOf('value'), { ttlMs: 10 * unit })
      const entry = await entryAt(store, 'brief')
      api
        .expect({ lifetime: (entry.expiresAt as number) - entry.createdAt, created: isInteger(entry.createdAt) && entry.createdAt > 0 })
        .toEqual({ lifetime: 10 * unit, created: true })
    })
    run('KV-10r an entry is absent one unit after its lifetime', async ({ store, pass }) => {
      await store.set('acme', 'brief', bytesOf('value'), { ttlMs: 10 * unit })
      await pass(11 * unit)
      api.expect(await store.get('acme', 'brief')).toEqual(null)
    })
    run('KV-11r an entry is present one unit before the end of its lifetime', async ({ store, pass }) => {
      await store.set('acme', 'brief', bytesOf('value'), { ttlMs: 10 * unit })
      await pass(9 * unit)
      api.expect(await read(store, 'acme', 'brief')).toEqual('value')
    })
  }
  run('KV-7 a second set replaces the value', async ({ store }) => {
    await store.set('acme', 'greeting', bytesOf('first'))
    await store.set('acme', 'greeting', bytesOf('second'))
    api.expect(await read(store, 'acme', 'greeting')).toEqual('second')
  })
  run('KV-8 set without ttlMs over an entry with one leaves no expiry', async ({ store }) => {
    await store.set('acme', 'kept', bytesOf('first'), { ttlMs: 10 * unit })
    await store.set('acme', 'kept', bytesOf('second'))
    api.expect((await entryAt(store, 'kept')).expiresAt).toEqual(null)
  })
  run('KV-9 set with ttlMs over an entry counts from the new write', async ({ store, pass }) => {
    await store.set('acme', 'renewed', bytesOf('first'), { ttlMs: 10 * unit })
    await pass(6 * unit)
    await store.set('acme', 'renewed', bytesOf('second'), { ttlMs: 10 * unit })
    await pass(6 * unit)
    api.expect(await read(store, 'acme', 'renewed')).toEqual('second')
  })
  run('KV-12 an expired entry is absent although no sweep and no write has run since', async ({ store, pass }) => {
    await store.set('acme', 'brief', bytesOf('value'), { ttlMs: 2 * unit })
    await pass(20 * unit)
    api.expect(await store.get('acme', 'brief')).toEqual(null)
  })
}

/**
 * Registers the cases of tenants, `delete` and `take`: KV-13 to KV-22.
 *
 * @param api - The test functions of whoever runs it.
 * @param harness - The implementation under test.
 */
function removalCases(api: ConformanceApi, harness: KeyValueHarness): void {
  const { unitMs: unit } = harness
  const run = (name: string, body: Case): void => api.it(name, () => withStore(harness, body))

  run('KV-13 one key in two tenants holds two values', async ({ store }) => {
    await store.set('acme', 'shared', bytesOf('of acme'))
    await store.set('globex', 'shared', bytesOf('of globex'))
    api.expect([await read(store, 'acme', 'shared'), await read(store, 'globex', 'shared')]).toEqual(['of acme', 'of globex'])
  })
  run('KV-14 delete in one tenant leaves the entry of the other', async ({ store }) => {
    await store.set('acme', 'shared', bytesOf('of acme'))
    await store.set('globex', 'shared', bytesOf('of globex'))
    await store.delete('acme', 'shared')
    api.expect(await read(store, 'globex', 'shared')).toEqual('of globex')
  })
  run('KV-15 delete answers true for a live entry', async ({ store }) => {
    await store.set('acme', 'doomed', bytesOf('value'))
    api.expect(await store.delete('acme', 'doomed')).toEqual(true)
  })
  run('KV-16 delete answers false for no entry', async ({ store }) => {
    api.expect(await store.delete('acme', 'missing')).toEqual(false)
  })
  run('KV-17 delete answers false for an expired entry', async ({ store, pass }) => {
    await store.set('acme', 'brief', bytesOf('value'), { ttlMs: 2 * unit })
    await pass(4 * unit)
    api.expect(await store.delete('acme', 'brief')).toEqual(false)
  })
  run('KV-18 get after delete is null', async ({ store }) => {
    await store.set('acme', 'doomed', bytesOf('value'))
    await store.delete('acme', 'doomed')
    api.expect(await store.get('acme', 'doomed')).toEqual(null)
  })
  run('KV-19 take returns the entry', async ({ store }) => {
    await store.set('acme', 'code', bytesOf('sealed'))
    const taken = await store.take('acme', 'code')
    api.expect(taken === null ? null : textOf(taken.value)).toEqual('sealed')
  })
  run('KV-20 a second take is null', async ({ store }) => {
    await store.set('acme', 'code', bytesOf('sealed'))
    await store.take('acme', 'code')
    api.expect(await store.take('acme', 'code')).toEqual(null)
  })
  run('KV-21 take of an expired entry is null', async ({ store, pass }) => {
    await store.set('acme', 'code', bytesOf('sealed'), { ttlMs: 2 * unit })
    await pass(4 * unit)
    api.expect(await store.take('acme', 'code')).toEqual(null)
  })
  run('KV-22 of two takes started together, exactly one gets the entry', async ({ store }) => {
    await store.set('acme', 'code', bytesOf('sealed'))
    const taken = await promiseAll([store.take('acme', 'code'), store.take('acme', 'code')])
    api.expect(taken.filter((entry) => entry !== null).length).toEqual(1)
  })
}

/**
 * Registers the cases of values and arguments: KV-35 to KV-54.
 *
 * @param api - The test functions of whoever runs it.
 * @param harness - The implementation under test.
 */
function valueCases(api: ConformanceApi, harness: KeyValueHarness): void {
  const { unitMs: unit, maxValueBytes } = harness
  const run = (name: string, body: Case): void => api.it(name, () => withStore(harness, body))

  run('KV-35 changing the array after set does not change what is stored', async ({ store }) => {
    const given = bytesOf('first')
    await store.set('acme', 'copied', given)
    given.fill(0x78)
    api.expect(await read(store, 'acme', 'copied')).toEqual('first')
  })
  run('KV-36 changing a returned value does not change what is stored', async ({ store }) => {
    await store.set('acme', 'copied', bytesOf('first'))
    ;(await entryAt(store, 'copied')).value.fill(0x78)
    api.expect(await read(store, 'acme', 'copied')).toEqual('first')
  })
  run('KV-37 a value of zero bytes is read back as zero bytes and does not match an absent entry', async ({ store }) => {
    await store.set('acme', 'empty', createUint8Array(0))
    api
      .expect({
        length: (await entryAt(store, 'empty')).value.byteLength,
        matchedAbsent: await store.compareAndSet('acme', 'missing', createUint8Array(0), bytesOf('next')),
      })
      .toEqual({ length: 0, matchedAbsent: false })
  })
  run('KV-38 a value of maxValueBytes is accepted', async ({ store }) => {
    await store.set('acme', 'largest', createUint8Array(maxValueBytes))
    api.expect((await entryAt(store, 'largest')).value.byteLength).toEqual(maxValueBytes)
  })
  run('KV-39 a value one byte over maxValueBytes is store-value-too-large', async ({ store }) => {
    api.expect(await codeOf(store.set('acme', 'largest', createUint8Array(maxValueBytes + 1)))).toEqual('store-value-too-large')
  })
  for (const [name, tenant] of BAD_TENANTS) {
    run(`KV-40 ${name} is store-argument-invalid`, async ({ store }) => {
      api.expect(await codesOfEveryMember(store, tenant, 'key')).toEqual([INVALID, INVALID, INVALID, INVALID, INVALID])
    })
  }
  for (const mark of ['|', '#', ',', '%', '!', "'", '(']) {
    run(`KV-40b a tenant that holds ${mark} is accepted and its entry is read back`, async ({ store }) => {
      await store.set(`acme${mark}eu`, 'greeting', bytesOf('hello'))
      api.expect(await read(store, `acme${mark}eu`, 'greeting')).toEqual('hello')
    })
  }
  for (const [name, key] of BAD_KEYS) {
    run(`KV-41 ${name} is store-argument-invalid`, async ({ store }) => {
      api.expect(await codesOfEveryMember(store, 'acme', key)).toEqual([INVALID, INVALID, INVALID, INVALID, INVALID])
    })
  }
  for (const ttlMs of BAD_LIFETIMES) {
    run(`KV-42 a ttlMs of ${ttlMs} is store-argument-invalid`, async ({ store }) => {
      api
        .expect([
          await codeOf(store.set('acme', 'key', bytesOf('value'), { ttlMs })),
          await codeOf(store.compareAndSet('acme', 'key', null, bytesOf('value'), { ttlMs })),
        ])
        .toEqual([INVALID, INVALID])
    })
  }
  run('KV-43 ttlMs with next: null is store-argument-invalid', async ({ store }) => {
    await store.set('acme', 'key', bytesOf('value'))
    api.expect(await codeOf(store.compareAndSet('acme', 'key', bytesOf('value'), null, { ttlMs: 10 * unit }))).toEqual(INVALID)
  })
  for (const [name, value] of [
    ['a string', 'text'],
    ['an ArrayBuffer', createArrayBuffer(4)],
    ['undefined', undefined],
  ] as const) {
    run(`KV-44 ${name} as a value is store-argument-invalid`, async ({ store }) => {
      api.expect(await codeOf(store.set('acme', 'key', value as unknown as Uint8Array))).toEqual(INVALID)
    })
  }
  run('KV-45 a Buffer is accepted', async ({ store }) => {
    await store.set('acme', 'buffered', Buffer.from('from a buffer'))
    api.expect(await read(store, 'acme', 'buffered')).toEqual('from a buffer')
  })
  run('KV-46 two keys that differ only in case are two entries', async ({ store }) => {
    await store.set('acme', 'Key', bytesOf('upper'))
    await store.set('acme', 'key', bytesOf('lower'))
    api.expect([await read(store, 'acme', 'Key'), await read(store, 'acme', 'key')]).toEqual(['upper', 'lower'])
  })
  run('KV-47 a returned entry is frozen', async ({ store }) => {
    await store.set('acme', 'greeting', bytesOf('hello'))
    api.expect(isFrozen(await entryAt(store, 'greeting'))).toEqual(true)
  })
  if (harness.exact) {
    run('KV-48 an entry without an expiry is present after ten years have passed', async ({ store, pass }) => {
      await store.set('acme', 'kept', bytesOf('value'))
      await pass(TEN_YEARS_MS)
      api.expect(await read(store, 'acme', 'kept')).toEqual('value')
    })
  }
  run('KV-49 every rejection passes isStoreError and isHttpError', async ({ store }) => {
    const rejections = await promiseAll(
      [
        store.get('', 'key'),
        store.set('acme', 'key', createUint8Array(maxValueBytes + 1)),
        store.set('acme', 'key', bytesOf('value'), { ttlMs: 0 }),
        store.compareAndSet('acme', 'key', null, null, { ttlMs: unit }),
      ].map((operation) =>
        operation.then(
          () => null,
          (error: unknown) => error
        )
      )
    )
    api.expect(rejections.map((error) => isStoreError(error) && isHttpError(error))).toEqual([true, true, true, true])
  })
  run('KV-54 a ttlMs of ten years is accepted', async ({ store }) => {
    await store.set('acme', 'long', bytesOf('value'), { ttlMs: TEN_YEARS_MS })
    const entry = await entryAt(store, 'long')
    api.expect((entry.expiresAt as number) - entry.createdAt).toEqual(TEN_YEARS_MS)
  })
}

/**
 * Registers the conformance run of a key-value store: one group named `KeyValueStore (<label>)` and one case per behaviour the interface promises.
 * It imports no test runner and never touches a clock, so an adapter in another repository runs it as a built-in does.
 *
 * @param api - The test functions of whoever runs it.
 * @param harness - The implementation under test.
 *
 * @example Running it against a built-in from a spec file
 * ```typescript
 * import { describe, expect, it } from '@hyperfrontend/testing'
 *
 * keyValueConformance({ describe, it, expect }, harness)
 * ```
 */
export function keyValueConformance(api: ConformanceApi, harness: KeyValueHarness): void {
  api.describe(`KeyValueStore (${harness.label})`, () => {
    lifetimeCases(api, harness)
    removalCases(api, harness)
    keyValueCompareAndSetCases(api, harness)
    valueCases(api, harness)
    keyValueMemberCases(api, harness)
  })
}
