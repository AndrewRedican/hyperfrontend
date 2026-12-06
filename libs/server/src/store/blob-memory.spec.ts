import type { BlobMemoryOptions } from './contract'
import { describe, expect, it } from '@hyperfrontend/testing'
import { handClock } from '../service/__test-utils__/hand-clock'
import { blobConformance } from './__test-utils__/conformance-blob'
import { bytesOf, codeOf, digestHex, memoryBlobHarness, textOf } from './__test-utils__/harness'
import { memoryBlobStore } from './blob-memory'

blobConformance({ describe, it, expect }, memoryBlobHarness())
blobConformance({ describe, it, expect }, memoryBlobHarness(true))

const FIVE = bytesOf('12345')
const SIX = bytesOf('abcdef')

/**
 * Lists the lines of the error a factory throws for its options.
 *
 * @param build - Calls the factory.
 * @returns The lines of the thrown error's message, or an empty list when nothing was thrown.
 */
const refusedLines = (build: () => unknown): string[] => {
  try {
    build()
  } catch (error) {
    return error instanceof TypeError ? error.message.split(/\r?\n/) : ['not a TypeError']
  }
  return []
}

describe('memoryBlobStore', () => {
  it('ME-3 names each bad option on one line of one TypeError', () => {
    expect(refusedLines(() => memoryBlobStore({ maxBytes: 0, maxTotalBytes: 1.5 }))).toEqual([
      'Invalid memoryBlobStore options:',
      '  - "maxBytes" must be an integer between 1 and 9007199254740991.',
      '  - "maxTotalBytes" must be an integer between 1 and 9007199254740991.',
    ])
  })

  it('refuses an option it does not know by its name', () => {
    expect(refusedLines(() => memoryBlobStore({ maxTotalByte: 1024 } as BlobMemoryOptions))).toEqual([
      'Invalid memoryBlobStore options:',
      '  - "maxTotalByte" is not an option.',
    ])
  })

  it('accepts each option at the edges of its range', () => {
    expect(
      refusedLines(() => [
        memoryBlobStore({ maxBytes: 1, maxTotalBytes: 1 }),
        memoryBlobStore({ maxBytes: Number.MAX_SAFE_INTEGER, maxTotalBytes: Number.MAX_SAFE_INTEGER }),
      ])
    ).toEqual([])
  })

  it('ME-5 at maxTotalBytes, the put that would pass the bound is store-full', async () => {
    const store = memoryBlobStore({ maxTotalBytes: 10 }, { now: handClock().now })
    await store.put('acme', digestHex(FIVE), FIVE)
    expect(await codeOf(store.put('globex', digestHex(SIX), SIX))).toBe('store-full')
  })

  it('ME-5 reads as before after a put that was refused for the bound', async () => {
    const store = memoryBlobStore({ maxTotalBytes: 10 }, { now: handClock().now })
    await store.put('acme', digestHex(FIVE), FIVE)
    await codeOf(store.put('globex', digestHex(SIX), SIX))
    expect([
      await store.exists('acme', digestHex(FIVE)),
      await store.exists('globex', digestHex(SIX)),
      (await store.list('globex')).data,
    ]).toEqual([true, false, []])
  })

  it('holds blobs up to exactly maxTotalBytes', async () => {
    const store = memoryBlobStore({ maxTotalBytes: 10 }, { now: handClock().now })
    await store.put('acme', digestHex(FIVE), FIVE)
    expect(await codeOf(store.put('globex', digestHex(FIVE), FIVE))).toBe('resolved')
  })

  it('counts a blob that is already there once', async () => {
    const store = memoryBlobStore({ maxTotalBytes: 6 }, { now: handClock().now })
    await store.put('acme', digestHex(SIX), SIX)
    expect(await codeOf(store.put('acme', digestHex(SIX), SIX))).toBe('resolved')
  })

  it('keeps its own copy of the bytes it was given', async () => {
    const store = memoryBlobStore({}, { now: handClock().now })
    const given = bytesOf('first')
    const digest = digestHex(given)
    await store.put('acme', digest, given)
    given.fill(0x78)
    expect(textOf(await ((await store.get('acme', digest))?.bytes(16) ?? given))).toBe('first')
  })

  it('hands out a copy of the bytes it keeps', async () => {
    const store = memoryBlobStore({}, { now: handClock().now })
    const digest = digestHex(FIVE)
    await store.put('acme', digest, FIVE)
    const blob = await store.get('acme', digest)
    ;(await blob?.bytes(16))?.fill(0x78)
    expect(textOf((await blob?.bytes(16)) ?? SIX)).toBe('12345')
  })

  it('ME-7 with no dependencies, stamps a blob between two readings of Date.now', async () => {
    const before = Date.now()
    const { createdAt } = await memoryBlobStore().put('acme', digestHex(FIVE), FIVE)
    expect(createdAt >= before && createdAt <= Date.now()).toBe(true)
  })

  it('is frozen', () => {
    expect(Object.isFrozen(memoryBlobStore())).toBe(true)
  })
})
