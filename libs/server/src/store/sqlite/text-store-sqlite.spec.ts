import type { TextStore } from '../contract'
import type { TempStores } from './__test-utils__/temp-stores'
import { describe, expect, it } from '@hyperfrontend/testing'
import { useTempDir } from '@hyperfrontend/testing/fs'
import { bytesOf, codeOf } from '../__test-utils__/harness'
import { tenantTextStore } from '../text-store'
import { engine, openTempStores, withHandle } from './__test-utils__/temp-stores'

const directory = useTempDir({ prefix: 'hf-sqlite-text-' })

/** A text store bound to the tenant `my-service`, on the key-value store of a SQLite file and a hand clock. */
interface Bench extends TempStores {
  /** The text store under test. */
  readonly text: TextStore
}

/**
 * Opens the stores of a file in the directory of the running test and binds a text store to their key-value store.
 *
 * @returns The text store, with the stores behind it, their clock and the path of their file.
 */
const bench = (): Bench => {
  const opened = openTempStores(directory.path)
  return { ...opened, text: tenantTextStore(opened.stores.keyValue, 'my-service') }
}

describe('tenantTextStore on the SQLite key-value store', () => {
  it('runs on a Node.js that provides node:sqlite', () => {
    expect(engine()).toBeDefined()
  })

  it('reads back the text it wrote, as one byte per character in the file', async () => {
    const { text, stores, path } = bench()
    await text.set('identity:sid:41c2', 'revoked at 12:00 ~ by ops', { ttlMs: 60000 })
    const read = await text.get('identity:sid:41c2')
    const rows = withHandle(path, (handle) => handle.prepare('SELECT tenant, key, length(value) AS bytes FROM kv').all())
    await stores.close()
    expect({ read, rows }).toEqual({
      read: 'revoked at 12:00 ~ by ops',
      rows: [{ tenant: 'my-service', key: 'identity:sid:41c2', bytes: 25 }],
    })
  })

  it('reads the text it wrote after the file was closed and opened again', async () => {
    const first = bench()
    await first.text.set('identity:gen:ab', 'epoch-1')
    await first.stores.close()
    const { text, stores } = bench()
    const read = await text.get('identity:gen:ab')
    await stores.close()
    expect(read).toBe('epoch-1')
  })

  it('reads an entry as absent once its lifetime has passed on the clock of the stores', async () => {
    const { text, stores, clock } = bench()
    await text.set('identity:fwd:9a', '1', { ttlMs: 100000 })
    clock.shift(99999)
    const before = await text.get('identity:fwd:9a')
    clock.shift(1)
    const after = await text.get('identity:fwd:9a')
    await stores.close()
    expect({ before, after }).toEqual({ before: '1', after: null })
  })

  it('writes from absent once: of ten writes started together, one holds', async () => {
    const { text, stores } = bench()
    const answers = await Promise.all(
      Array.from({ length: 10 }, (_, writer) => text.compareAndSet('identity:fwd:9a', null, `w${writer}`, { ttlMs: 100000 }))
    )
    const value = await text.get('identity:fwd:9a')
    await stores.close()
    expect({ held: answers.filter((answer) => answer).length, value }).toEqual({ held: 1, value: 'w0' })
  })

  it('writes from absent again once the entry has expired, over the row no sweep has removed', async () => {
    const { text, stores, clock } = bench()
    await text.compareAndSet('identity:fwd:9a', null, 'first', { ttlMs: 100000 })
    clock.shift(100000)
    const answer = await text.compareAndSet('identity:fwd:9a', null, 'second', { ttlMs: 100000 })
    const value = await text.get('identity:fwd:9a')
    await stores.close()
    expect({ answer, value }).toEqual({ answer: true, value: 'second' })
  })

  it('removes a value, to absent, only when it is the one expected', async () => {
    const { text, stores } = bench()
    await text.set('identity:gen:ab', 'epoch-1')
    const answers = {
      unexpected: await text.compareAndSet('identity:gen:ab', 'epoch-0', null),
      expected: await text.compareAndSet('identity:gen:ab', 'epoch-1', null),
      left: await text.get('identity:gen:ab'),
    }
    await stores.close()
    expect(answers).toEqual({ unexpected: false, expected: true, left: null })
  })

  for (const [label, bytes] of [
    ['a byte below 0x20', new Uint8Array([0x31, 0x0a])],
    ['the byte 0x7F', new Uint8Array([0x7f])],
    ['a byte above 0x7E', bytesOf('café')],
    ['bytes that are no UTF-8', new Uint8Array([0xff, 0xfe])],
  ] as const) {
    it(`rejects the read of stored bytes with ${label} with store-value-invalid`, async () => {
      const { text, stores } = bench()
      await stores.keyValue.set('my-service', 'key', bytes)
      const code = await codeOf(text.get('key'))
      await stores.close()
      expect(code).toBe('store-value-invalid')
    })
  }

  it('reads nothing of another tenant, and another tenant reads nothing of it', async () => {
    const { text, stores } = bench()
    const other = tenantTextStore(stores.keyValue, 'other-service')
    await text.set('identity:sid:41c2', 'mine')
    await other.set('identity:sid:77aa', 'theirs')
    const seen = { otherReadsMine: await other.get('identity:sid:41c2'), mineReadsOther: await text.get('identity:sid:77aa') }
    await stores.close()
    expect(seen).toEqual({ otherReadsMine: null, mineReadsOther: null })
  })
})
