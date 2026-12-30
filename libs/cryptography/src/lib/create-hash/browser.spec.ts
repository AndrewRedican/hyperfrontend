/* lint-disable typescript/no-explicit-any */
import { afterEach } from 'node:test'
import { describe, expect, it, jest } from '@hyperfrontend/testing'
import { createHash } from './browser'

describe('createHash (browser)', () => {
  const testData = 'Hello, world!'
  const expectedNodeHash = '315f5bdb76d078c43b8ac0064e4a0164612b1fce77c869345bfc94c75894edd3'

  it('generates correct hash', async () => {
    const hash = await createHash(testData, 'SHA-256')
    expect(hash).toBe(expectedNodeHash)
  })

  it('throws error for unsupported algorithm', async () => {
    await expect(createHash(testData, 'unsupported-algorithm' as any)).rejects.toThrow('Error creating hash')
  })

  it('throws error for data that is not a string', async () => {
    await expect(createHash(42 as any)).rejects.toThrow('Error creating hash')
  })

  describe('without a crypto global', () => {
    afterEach(() => {
      jest.restoreAllMocks()
    })

    it('rejects with the descriptive error of a runtime without Web Crypto', async () => {
      jest.stubGlobal('crypto', undefined)
      await expect(createHash(testData)).rejects.toThrow('Web Crypto is unavailable')
    })
  })
})
