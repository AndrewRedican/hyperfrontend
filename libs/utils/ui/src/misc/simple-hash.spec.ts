import { createSet } from '@hyperfrontend/immutable-api-utils/built-in-copy/set'
import { describe, expect, it } from '@hyperfrontend/testing'
import { simpleHash } from './simple-hash'

describe('simpleHash function', () => {
  it('produces the same hash for the same input', () => {
    expect(simpleHash('Hello, world!')).toBe(simpleHash('Hello, world!'))
  })

  it('produces six lowercase base-36 characters', () => {
    const inputs = ['', 'a', 'Hello, world!', 'user@example.com', '-', 'x'.repeat(1000)]
    expect(inputs.filter((input) => !/^[0-9a-z]{6}$/.test(simpleHash(input)))).toEqual([])
  })

  it('produces different hashes for different inputs', () => {
    expect(simpleHash('Hello, world!')).not.toBe(simpleHash('Hello, OpenAI!'))
  })

  it('keeps inputs that differ only in their last character apart', () => {
    const hashes = createSet<string>()
    for (let i = 0; i < 2000; i++) hashes.add(simpleHash(`user-${i}`))
    expect(hashes.size).toBe(2000)
  })

  it('returns the documented value', () => {
    expect([simpleHash('user-1'), simpleHash('user-2')]).toEqual(['x69b70', 'e3z26p'])
  })
})
