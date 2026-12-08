import type { Drawn } from './cache'
import { createMap } from '@hyperfrontend/immutable-api-utils/built-in-copy/map'
import { drawn } from './cache'

/** The images a service drew from its store, by what they show. */
export interface BadgeCache {
  /** The image under a key: the one held while it is fresh, else one drawn now and kept. */
  get(key: string, draw: () => Promise<string>): Promise<Drawn>
  /** How many images are held. */
  size(): number
}

/** An image a cache holds, and when it was drawn. */
interface Kept {
  /** The image and its tag. */
  readonly drawn: Drawn
  /** When it was drawn, on the cache's clock. */
  readonly drawnAt: number
}

/** What a cache is held to. */
export interface BadgeCacheOptions {
  /** The service's clock, in milliseconds since the epoch. */
  readonly now: () => number
  /** How long an image stands before it is drawn again, in milliseconds. */
  readonly redrawMs: number
  /** The most images it holds; the one drawn longest ago goes first. */
  readonly most: number
}

/**
 * Keeps the badges a service draws from its store: each stands for `redrawMs` and is then drawn again, and past `most` images the one
 * drawn longest ago is dropped. A service keys it by kind, tenant, project and look, so it holds at most four images a held name and four
 * of each tenant's repository.
 *
 * @param options - The clock, how long an image stands, and the most images held.
 * @returns The cache, empty.
 *
 * @example An image drawn once and then answered from memory
 * ```typescript
 * const cache = badgeCache({ now: Date.now, redrawMs: 30000, most: 4096 })
 * await cache.get('build|acme-app|lib-forge|plain', async () => '<svg xmlns="http://www.w3.org/2000/svg"/>')
 * cache.size() // => 1
 * ```
 */
export function badgeCache(options: BadgeCacheOptions): BadgeCache {
  const held = createMap<string, Kept>()
  return {
    get: async (key, draw) => {
      const now = options.now()
      const hit = held.get(key)
      if (hit !== undefined && now - hit.drawnAt < options.redrawMs) return hit.drawn
      const image = drawn(await draw())
      held.delete(key)
      held.set(key, { drawn: image, drawnAt: now })
      for (const oldest of held.keys()) {
        if (held.size <= options.most) break
        held.delete(oldest)
      }
      return image
    },
    size: () => held.size,
  }
}
