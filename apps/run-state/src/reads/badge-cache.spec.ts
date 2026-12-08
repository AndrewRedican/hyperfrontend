import { describe, expect, it } from '@hyperfrontend/testing'
import { badgeCache } from './badge-cache'

/**
 * A cache on a clock a spec moves by hand, and a count of the images it drew.
 *
 * @param most - The most images it holds.
 * @returns The cache, its clock and what it drew.
 */
function cacheOn(most = 3): { readonly cache: ReturnType<typeof badgeCache>; readonly clock: { now: number }; readonly drawn: string[] } {
  const clock = { now: 0 }
  const drawn: string[] = []
  const cache = badgeCache({ now: () => clock.now, redrawMs: 30_000, most })
  return { cache, clock, drawn }
}

/**
 * Draws an image that names its key, and counts the drawing.
 *
 * @param drawn - Where each drawing is counted.
 * @param key - What the image is kept under, written into it.
 * @returns A function that draws the image when the cache asks.
 */
function drawing(drawn: string[], key: string): () => Promise<string> {
  return async () => {
    drawn.push(key)
    return `<svg>${key} ${drawn.length}</svg>`
  }
}

describe('badgeCache', () => {
  it('answers a fresh image from memory, drawn once', async () => {
    const { cache, clock, drawn } = cacheOn()
    await cache.get('a', drawing(drawn, 'a'))
    clock.now += 29_999
    await cache.get('a', drawing(drawn, 'a'))
    expect(drawn).toEqual(['a'])
  })

  it('draws an image again once it has stood 30 seconds', async () => {
    const { cache, clock, drawn } = cacheOn()
    const first = await cache.get('a', drawing(drawn, 'a'))
    clock.now += 30_000
    const second = await cache.get('a', drawing(drawn, 'a'))
    expect({ drawn, changed: first.tag !== second.tag }).toEqual({ drawn: ['a', 'a'], changed: true })
  })

  it('holds no more than its bound, dropping the image drawn longest ago', async () => {
    const { cache, drawn } = cacheOn(2)
    await cache.get('a', drawing(drawn, 'a'))
    await cache.get('b', drawing(drawn, 'b'))
    await cache.get('c', drawing(drawn, 'c'))
    await cache.get('b', drawing(drawn, 'b'))
    await cache.get('a', drawing(drawn, 'a'))
    expect({ size: cache.size(), drawn }).toEqual({ size: 2, drawn: ['a', 'b', 'c', 'a'] })
  })

  it('pairs each image with the weak entity tag of its text', async () => {
    const { cache, drawn } = cacheOn()
    expect(await cache.get('a', drawing(drawn, 'a'))).toEqual({
      image: '<svg>a 1</svg>',
      tag: expect.stringMatching(/^W\/"[0-9a-f]{32}"$/),
    })
  })
})
