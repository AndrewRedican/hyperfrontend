import type { HandClock } from '../service/__test-utils__/hand-clock'
import type { KeyValueStore, KeyValueWriteOptions, TextStore } from './contract'
import { describe, expect, it } from '@hyperfrontend/testing'
import { handClock } from '../service/__test-utils__/hand-clock'
import { bytesOf, codeOf, textOf } from './__test-utils__/harness'
import { memoryKeyValueStore } from './kv-memory'
import { storeError } from './store-error'
import { tenantTextStore } from './text-store'

/** A text store bound to the tenant `my-service`, on a memory store and a hand clock. */
interface Bench {
  /** The clock the store reads. */
  readonly clock: HandClock
  /** The key-value store behind the text store, which accepts values of 64 bytes. */
  readonly store: KeyValueStore
  /** The text store under test. */
  readonly text: TextStore
}

/**
 * Builds a text store on a memory store that accepts values of 64 bytes.
 *
 * @returns The text store, the store behind it and its clock.
 */
const bench = (): Bench => {
  const clock = handClock()
  const store = memoryKeyValueStore({ maxValueBytes: 64 }, { now: clock.now })
  return { clock, store, text: tenantTextStore(store, 'my-service') }
}

/**
 * Builds a store that rejects every call, as one that cannot be reached does.
 *
 * @param error - What the store rejects with.
 * @returns The store.
 */
const unreachable = (error: unknown): KeyValueStore => {
  const reject = (): Promise<never> => Promise.reject(error)
  return { get: reject, set: reject, delete: reject, compareAndSet: reject, take: reject }
}

/**
 * Lists the lines of the error the factory throws for its arguments.
 *
 * @param store - What is handed over as the store.
 * @param tenant - What is handed over as the tenant.
 * @returns The lines of the thrown error's message, or an empty list when nothing was thrown.
 */
const refusedLines = (store: unknown, tenant: unknown): string[] => {
  try {
    tenantTextStore(store as KeyValueStore, tenant as string)
  } catch (error) {
    return error instanceof TypeError ? error.message.split(/\r?\n/) : ['not a TypeError']
  }
  return []
}

describe('tenantTextStore, its construction', () => {
  it('throws one TypeError for a store without its three operations and a tenant outside its rule', () => {
    expect(refusedLines({ get: async () => null, set: async () => undefined }, 'my service')).toEqual([
      'Invalid tenantTextStore options:',
      '  - "store" must be a key-value store with "get", "set", "compareAndSet".',
      '  - "tenant" must be 1 to 128 characters from "!" to "~".',
    ])
  })

  it('refuses a store that is no object', () => {
    expect(refusedLines(undefined, 'my-service')).toEqual([
      'Invalid tenantTextStore options:',
      '  - "store" must be a key-value store with "get", "set", "compareAndSet".',
    ])
  })

  it('refuses a tenant outside its rule', () => {
    expect(refusedLines(memoryKeyValueStore(), '')).toEqual([
      'Invalid tenantTextStore options:',
      '  - "tenant" must be 1 to 128 characters from "!" to "~".',
    ])
  })

  it('is frozen', () => {
    expect(Object.isFrozen(bench().text)).toBe(true)
  })
})

describe('tenantTextStore, reading and writing', () => {
  it('reads back the text it wrote', async () => {
    const { text } = bench()
    await text.set('identity:sid:41c2', 'revoked at 12:00 ~ by ops', { ttlMs: 60000 })
    expect(await text.get('identity:sid:41c2')).toBe('revoked at 12:00 ~ by ops')
  })

  it('answers null for a key that holds nothing', async () => {
    expect(await bench().text.get('identity:sid:none')).toBeNull()
  })

  it('keeps every entry under the tenant it was bound to, one byte per character', async () => {
    const { text, store } = bench()
    await text.set('identity:sid:41c2', '1')
    const entry = await store.get('my-service', 'identity:sid:41c2')
    expect(entry === null ? null : [...entry.value]).toEqual([49])
  })

  it('reads nothing of another tenant', async () => {
    const { text, store } = bench()
    await text.set('identity:sid:41c2', '1')
    expect(await tenantTextStore(store, 'other-service').get('identity:sid:41c2')).toBeNull()
  })

  it('resolves a write with nothing', async () => {
    expect(await bench().text.set('identity:sid:41c2', '1', { ttlMs: 60000 })).toBeUndefined()
  })

  it('writes the empty text as a value of no bytes', async () => {
    const { text } = bench()
    await text.set('identity:sid:41c2', '')
    expect(await text.get('identity:sid:41c2')).toBe('')
  })

  it('writes every character from U+0020 to U+007E', async () => {
    const { text } = bench()
    const all = Array.from({ length: 95 }, (_, offset) => String.fromCharCode(0x20 + offset)).join('')
    await text.set('first', all.slice(0, 48))
    await text.set('second', all.slice(48))
    expect(`${await text.get('first')}${await text.get('second')}`).toBe(all)
  })
})

describe('tenantTextStore, a lifetime', () => {
  it('passes the lifetime of a write through to the store', async () => {
    const { text, store, clock } = bench()
    await text.set('identity:sid:41c2', '1', { ttlMs: 2592060000 })
    expect(((await store.get('my-service', 'identity:sid:41c2'))?.expiresAt ?? 0) - clock.now()).toBe(2592060000)
  })

  it('reads an entry as absent once its lifetime has passed', async () => {
    const { text, clock } = bench()
    await text.set('identity:fwd:9a', '1', { ttlMs: 100000 })
    clock.shift(99999)
    const before = await text.get('identity:fwd:9a')
    clock.shift(1)
    expect({ before, after: await text.get('identity:fwd:9a') }).toEqual({ before: '1', after: null })
  })

  it('writes an entry without an expiry when no options are given', async () => {
    const { text, store } = bench()
    await text.set('identity:sid:41c2', '1')
    expect((await store.get('my-service', 'identity:sid:41c2'))?.expiresAt).toBeNull()
  })

  it('passes the lifetime of a compare-and-set through to the store', async () => {
    const { text, store, clock } = bench()
    await text.compareAndSet('identity:flow:7', null, '1', { ttlMs: 660000 })
    expect(((await store.get('my-service', 'identity:flow:7'))?.expiresAt ?? 0) - clock.now()).toBe(660000)
  })

  it('passes the refusal of a lifetime outside its rule on from the store', async () => {
    expect(await codeOf(bench().text.set('identity:sid:41c2', '1', { ttlMs: 0 }))).toBe('store-argument-invalid')
  })
})

describe('tenantTextStore, compare-and-set', () => {
  it('writes from absent once: of ten writes started together, one holds', async () => {
    const { text } = bench()
    const answers = await Promise.all(
      Array.from({ length: 10 }, (_, writer) => text.compareAndSet('identity:fwd:9a', null, `w${writer}`, { ttlMs: 100000 }))
    )
    expect({ held: answers.filter((answer) => answer).length, value: await text.get('identity:fwd:9a') }).toEqual({ held: 1, value: 'w0' })
  })

  it('answers false from absent when the key holds a value, and leaves it', async () => {
    const { text } = bench()
    await text.set('identity:fwd:9a', 'first')
    expect([await text.compareAndSet('identity:fwd:9a', null, 'second'), await text.get('identity:fwd:9a')]).toEqual([false, 'first'])
  })

  it('writes from absent again once the entry has expired', async () => {
    const { text, clock } = bench()
    await text.compareAndSet('identity:fwd:9a', null, '1', { ttlMs: 100000 })
    clock.shift(100000)
    expect(await text.compareAndSet('identity:fwd:9a', null, '1', { ttlMs: 100000 })).toBe(true)
  })

  it('replaces a value only when it is the one expected', async () => {
    const { text } = bench()
    await text.set('identity:gen:ab', 'epoch-1')
    expect([
      await text.compareAndSet('identity:gen:ab', 'epoch-0', 'epoch-2'),
      await text.compareAndSet('identity:gen:ab', 'epoch-1', 'epoch-2'),
      await text.get('identity:gen:ab'),
    ]).toEqual([false, true, 'epoch-2'])
  })

  it('removes a value, to absent, only when it is the one expected', async () => {
    const { text } = bench()
    await text.set('identity:gen:ab', 'epoch-1')
    expect([
      await text.compareAndSet('identity:gen:ab', 'epoch-0', null),
      await text.compareAndSet('identity:gen:ab', 'epoch-1', null),
      await text.get('identity:gen:ab'),
    ]).toEqual([false, true, null])
  })

  it('answers whether a key is free, from absent to absent', async () => {
    const { text } = bench()
    const free = await text.compareAndSet('identity:gen:ab', null, null)
    await text.set('identity:gen:ab', 'epoch-1')
    expect([free, await text.compareAndSet('identity:gen:ab', null, null)]).toEqual([true, false])
  })

  it('does not take the empty text for an absent entry', async () => {
    expect(await bench().text.compareAndSet('identity:gen:ab', '', 'epoch-1')).toBe(false)
  })
})

describe('tenantTextStore, text outside the encoding', () => {
  const refused: [label: string, value: unknown][] = [
    ['a character below U+0020', 'line\nfeed'],
    ['the character U+001F', '\u001f'],
    ['the character U+007F', '\u007f'],
    ['a character above U+007E', 'café'],
    ['a lone surrogate', '\ud83d'],
    ['a number', 7],
    ['undefined', undefined],
    ['bytes', new Uint8Array([49])],
  ]

  for (const [label, value] of refused) {
    it(`rejects a write of ${label} with store-argument-invalid, and writes nothing`, async () => {
      const { text, store } = bench()
      expect([await codeOf(text.set('key', value as string)), await store.get('my-service', 'key')]).toEqual([
        'store-argument-invalid',
        null,
      ])
    })

    it(`rejects a compare-and-set to ${label} with store-argument-invalid`, async () => {
      expect(await codeOf(bench().text.compareAndSet('key', null, value as string))).toBe('store-argument-invalid')
    })

    it(`rejects a compare-and-set from ${label} with store-argument-invalid`, async () => {
      expect(await codeOf(bench().text.compareAndSet('key', value as string, '1'))).toBe('store-argument-invalid')
    })
  }

  it('rejects a write of null with store-argument-invalid, though null is what a comparison calls absent', async () => {
    expect(await codeOf(bench().text.set('key', null as unknown as string))).toBe('store-argument-invalid')
  })

  it('accepts text of exactly the bound of the store, and passes on its refusal of one byte more', async () => {
    const { text } = bench()
    expect([await codeOf(text.set('key', 'v'.repeat(64))), await codeOf(text.set('key', 'v'.repeat(65)))]).toEqual([
      'resolved',
      'store-value-too-large',
    ])
  })

  it('passes the refusal of a key outside its rule on from the store', async () => {
    expect(await codeOf(bench().text.get('a key'))).toBe('store-argument-invalid')
  })

  it('passes on the refusal of write options with a member the store does not know, and writes nothing', async () => {
    const { text } = bench()
    const options = { ttl: 60000 } as KeyValueWriteOptions
    expect([
      await codeOf(text.set('revoked/7', '1', options)),
      await codeOf(text.compareAndSet('revoked/7', null, '1', options)),
      await text.get('revoked/7'),
    ]).toEqual(['store-argument-invalid', 'store-argument-invalid', null])
  })

  for (const [label, bytes] of [
    ['a byte below 0x20', new Uint8Array([0x31, 0x0a])],
    ['the byte 0x7F', new Uint8Array([0x7f])],
    ['a byte above 0x7E', bytesOf('café')],
    ['bytes that are no UTF-8', new Uint8Array([0xff, 0xfe])],
  ] as const) {
    it(`rejects the read of stored bytes with ${label} with store-value-invalid`, async () => {
      const { text, store } = bench()
      await store.set('my-service', 'key', bytes)
      expect(await codeOf(text.get('key'))).toBe('store-value-invalid')
    })
  }

  it('reads stored bytes at the two edges of the range', async () => {
    const { text, store } = bench()
    await store.set('my-service', 'key', new Uint8Array([0x20, 0x7e]))
    expect(await text.get('key')).toBe(' ~')
  })
})

describe('tenantTextStore, a store that cannot be reached', () => {
  it('passes the rejection of each member on as it is', async () => {
    const failure = storeError('store-unavailable')
    const text = tenantTextStore(unreachable(failure), 'my-service')
    const caught = [
      await text.get('key').catch((error: unknown) => error),
      await text.set('key', '1', { ttlMs: 1000 }).catch((error: unknown) => error),
      await text.compareAndSet('key', null, '1', { ttlMs: 1000 }).catch((error: unknown) => error),
    ]
    expect(caught.map((error) => error === failure)).toEqual([true, true, true])
  })

  it('sends one operation of the store for each of its three members', async () => {
    const calls: string[] = []
    const inner = memoryKeyValueStore()
    const counting = <Call extends unknown[], Result>(member: string, call: (...given: Call) => Result) => {
      return (...given: Call): Result => {
        calls.push(member)
        return call(...given)
      }
    }
    const text = tenantTextStore(
      {
        ...inner,
        get: counting('get', inner.get),
        set: counting('set', inner.set),
        compareAndSet: counting('compareAndSet', inner.compareAndSet),
      },
      'my-service'
    )
    await text.set('key', '1')
    await text.get('key')
    await text.compareAndSet('key', '1', '2')
    expect(calls).toEqual(['set', 'get', 'compareAndSet'])
  })

  it('hands the store the options object of a write as it is', async () => {
    const seen: unknown[] = []
    const inner = memoryKeyValueStore()
    const options = { ttlMs: 60000 }
    const text = tenantTextStore(
      {
        ...inner,
        set: (tenant, key, value, given) => {
          seen.push(given)
          return inner.set(tenant, key, value, given)
        },
        compareAndSet: (tenant, key, expected, next, given) => {
          seen.push(given)
          return inner.compareAndSet(tenant, key, expected, next, given)
        },
      },
      'my-service'
    )
    await text.set('key', '1', options)
    await text.compareAndSet('key', '1', '2', options)
    await text.set('key', '3')
    expect(seen.map((given) => given === options || given)).toEqual([true, true, undefined])
  })

  it('stores the text as its bytes, so another reader of the store sees the same text', async () => {
    const { text, store } = bench()
    await text.set('key', 'plain')
    const entry = await store.get('my-service', 'key')
    expect(entry === null ? null : textOf(entry.value)).toBe('plain')
  })
})
