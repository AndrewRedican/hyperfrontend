import type { KeyValueStore } from '../contract'
import type { ConformanceApi, KeyValueHarness, Opened } from './conformance-api'
import { promiseAll } from '@hyperfrontend/immutable-api-utils/built-in-copy/promise'
import { withStore } from './conformance-api'
import { bytesOf, textOf } from './harness'

/** One case of the run, given a store of its own. */
type Case = (opened: Opened<KeyValueStore>) => Promise<void>

/**
 * Reads the text under a key of the tenant `acme`.
 *
 * @param store - The store under test.
 * @param key - The key to read.
 * @returns The value as text, or `null` when the store holds no live entry there.
 */
async function read(store: KeyValueStore, key: string): Promise<string | null> {
  const entry = await store.get('acme', key)
  return entry === null ? null : textOf(entry.value)
}

/**
 * Registers the compare-and-set cases of a key-value store, KV-23 to KV-34 and KV-50 to KV-53, inside the group `keyValueConformance` opens.
 *
 * @param api - The test functions of whoever runs it.
 * @param harness - The implementation under test.
 *
 * @example Registering them inside a run's group
 * ```typescript
 * api.describe(`KeyValueStore (${harness.label})`, () => {
 *   keyValueCompareAndSetCases(api, harness)
 * })
 * ```
 */
export function keyValueCompareAndSetCases(api: ConformanceApi, harness: KeyValueHarness): void {
  const { unitMs: unit } = harness
  const run = (name: string, body: Case): void => api.it(name, () => withStore(harness, body))

  run('KV-23 absent to value is true on no entry', async ({ store }) => {
    const answer = await store.compareAndSet('acme', 'claim', null, bytesOf('first'))
    api.expect({ answer, value: await read(store, 'claim') }).toEqual({ answer: true, value: 'first' })
  })
  run('KV-24 absent to value is false on a live entry, which is unchanged', async ({ store }) => {
    await store.set('acme', 'claim', bytesOf('first'))
    const answer = await store.compareAndSet('acme', 'claim', null, bytesOf('second'))
    api.expect({ answer, value: await read(store, 'claim') }).toEqual({ answer: false, value: 'first' })
  })
  run('KV-25 absent to value is true on an expired entry', async ({ store, pass }) => {
    await store.set('acme', 'claim', bytesOf('first'), { ttlMs: 2 * unit })
    await pass(4 * unit)
    const answer = await store.compareAndSet('acme', 'claim', null, bytesOf('second'))
    api.expect({ answer, value: await read(store, 'claim') }).toEqual({ answer: true, value: 'second' })
  })
  run('KV-26 value to value is true when the entry equals the expected bytes', async ({ store }) => {
    await store.set('acme', 'claim', bytesOf('first'))
    const answer = await store.compareAndSet('acme', 'claim', bytesOf('first'), bytesOf('second'))
    api.expect({ answer, value: await read(store, 'claim') }).toEqual({ answer: true, value: 'second' })
  })
  run('KV-27 value to value is false when the entry differs, and it is unchanged', async ({ store }) => {
    await store.set('acme', 'claim', bytesOf('first'))
    const answer = await store.compareAndSet('acme', 'claim', bytesOf('other'), bytesOf('second'))
    api.expect({ answer, value: await read(store, 'claim') }).toEqual({ answer: false, value: 'first' })
  })
  run('KV-28 value to value is false when the entry has expired', async ({ store, pass }) => {
    await store.set('acme', 'claim', bytesOf('first'), { ttlMs: 2 * unit })
    await pass(4 * unit)
    api.expect(await store.compareAndSet('acme', 'claim', bytesOf('first'), bytesOf('second'))).toEqual(false)
  })
  run('KV-29 value to absent is true when equal, and the entry is gone', async ({ store }) => {
    await store.set('acme', 'claim', bytesOf('first'))
    const answer = await store.compareAndSet('acme', 'claim', bytesOf('first'), null)
    api.expect({ answer, value: await read(store, 'claim') }).toEqual({ answer: true, value: null })
  })
  run('KV-30 value to absent is false when different, and the entry is kept', async ({ store }) => {
    await store.set('acme', 'claim', bytesOf('first'))
    const answer = await store.compareAndSet('acme', 'claim', bytesOf('other'), null)
    api.expect({ answer, value: await read(store, 'claim') }).toEqual({ answer: false, value: 'first' })
  })
  run('KV-31 absent to absent is true on no entry and false on a live one', async ({ store }) => {
    await store.set('acme', 'taken', bytesOf('first'))
    api
      .expect({
        free: await store.compareAndSet('acme', 'free', null, null),
        taken: await store.compareAndSet('acme', 'taken', null, null),
        written: await read(store, 'free'),
      })
      .toEqual({ free: true, taken: false, written: null })
  })
  run('KV-32 compareAndSet with ttlMs sets the expiry', async ({ store }) => {
    await store.compareAndSet('acme', 'claim', null, bytesOf('first'), { ttlMs: 10 * unit })
    const entry = await store.get('acme', 'claim')
    api.expect(entry === null ? null : (entry.expiresAt as number) - entry.createdAt).toEqual(10 * unit)
  })
  run('KV-33 the same value with a new ttlMs keeps the entry alive past its first expiry', async ({ store, pass }) => {
    await store.set('acme', 'claim', bytesOf('holder'), { ttlMs: 10 * unit })
    await pass(6 * unit)
    await store.compareAndSet('acme', 'claim', bytesOf('holder'), bytesOf('holder'), { ttlMs: 10 * unit })
    await pass(6 * unit)
    api.expect(await read(store, 'claim')).toEqual('holder')
  })
  run('KV-34 of ten compareAndSets from absent started together, exactly one is true', async ({ store }) => {
    const answers = await promiseAll(
      ['0', '1', '2', '3', '4', '5', '6', '7', '8', '9'].map((holder) => store.compareAndSet('acme', 'claim', null, bytesOf(holder)))
    )
    api.expect(answers.filter((answer) => answer).length).toEqual(1)
  })
  run('KV-50 value to value without ttlMs, over an entry that had one, leaves an entry without an expiry', async ({ store }) => {
    await store.set('acme', 'claim', bytesOf('first'), { ttlMs: 10 * unit })
    await store.compareAndSet('acme', 'claim', bytesOf('first'), bytesOf('second'))
    const entry = await store.get('acme', 'claim')
    api.expect(entry === null ? 'absent' : entry.expiresAt).toEqual(null)
  })
  run('KV-51 value to absent on an expired entry is false', async ({ store, pass }) => {
    await store.set('acme', 'claim', bytesOf('first'), { ttlMs: 2 * unit })
    await pass(4 * unit)
    api.expect(await store.compareAndSet('acme', 'claim', bytesOf('first'), null)).toEqual(false)
  })
  run('KV-52 absent to absent on an expired entry is true', async ({ store, pass }) => {
    await store.set('acme', 'claim', bytesOf('first'), { ttlMs: 2 * unit })
    await pass(4 * unit)
    api.expect(await store.compareAndSet('acme', 'claim', null, null)).toEqual(true)
  })
  run('KV-53 expected and a value given as a view at an offset of a larger buffer are read by the bytes of the view', async ({ store }) => {
    const larger = bytesOf('..first..other..')
    await store.set('acme', 'claim', larger.subarray(2, 7))
    const answer = await store.compareAndSet('acme', 'claim', bytesOf('..first').subarray(2), larger.subarray(9, 14))
    api.expect({ answer, value: await read(store, 'claim') }).toEqual({ answer: true, value: 'other' })
  })
}
