import { describe, expect, it } from '@hyperfrontend/testing'
import { bytesText, storeProblem, tenantOptionProblem, textBytes } from './helper-support'
import { memoryKeyValueStore } from './kv-memory'

describe('storeProblem', () => {
  it('accepts a store that carries every operation asked of it', () => {
    expect(storeProblem(memoryKeyValueStore(), ['get', 'set', 'compareAndSet'])).toBeNull()
  })

  it('accepts a function that carries the operations', () => {
    expect(
      storeProblem(
        Object.assign(() => undefined, { get: async () => null }),
        ['get']
      )
    ).toBeNull()
  })

  for (const [label, store] of [
    ['null', null],
    ['undefined', undefined],
    ['a string', 'store'],
    ['an object without the operation', { get: async () => null }],
    ['an object whose operation is no function', { get: async () => null, compareAndSet: true }],
  ] as const) {
    it(`names the operations for ${label}`, () => {
      expect(storeProblem(store, ['get', 'compareAndSet'])).toBe('"store" must be a key-value store with "get", "compareAndSet".')
    })
  }

  it('names one operation alone', () => {
    expect(storeProblem({}, ['compareAndSet'])).toBe('"store" must be a key-value store with "compareAndSet".')
  })
})

describe('tenantOptionProblem', () => {
  it('accepts a tenant of 128 characters from "!" to "~"', () => {
    expect(tenantOptionProblem(`acme|eu#${'~'.repeat(120)}`)).toBeNull()
  })

  for (const tenant of ['', 'my service', 'a'.repeat(129), 'ténant', 7, null, undefined]) {
    it(`states the rule for the tenant ${JSON.stringify(tenant)?.slice(0, 20)}`, () => {
      expect(tenantOptionProblem(tenant)).toBe('"tenant" must be 1 to 128 characters from "!" to "~".')
    })
  }
})

describe('textBytes and bytesText', () => {
  it('encodes one byte per character', () => {
    expect([...textBytes('lease/a ~')]).toEqual([108, 101, 97, 115, 101, 47, 97, 32, 126])
  })

  it('gives bytes on a buffer of their own, as a plain Uint8Array', () => {
    const bytes = textBytes('held')
    expect({ plain: Object.getPrototypeOf(bytes) === Uint8Array.prototype, own: bytes.buffer.byteLength }).toEqual({ plain: true, own: 4 })
  })

  it('decodes every byte to one character, so nothing stored is lost', () => {
    expect(bytesText(new Uint8Array([0, 31, 65, 127, 255]))).toBe('\u0000\u001fA\u007fÿ')
  })

  it('decodes a view at an offset of a larger buffer by its own bytes', () => {
    expect(bytesText(new Uint8Array([120, 120, 104, 101, 108, 100, 120, 120]).subarray(2, 6))).toBe('held')
  })

  it('reads back what it wrote', () => {
    expect(bytesText(textBytes('598.5 1700000000000'))).toBe('598.5 1700000000000')
  })
})
