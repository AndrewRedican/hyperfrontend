import type { QuerySource } from './route'
import { describe, expect, it } from 'vitest'
import { createURLSearchParams } from '@hyperfrontend/immutable-api-utils/built-in-copy/url'
import { readSizeRoute, sizeRouteHref } from './route'

/**
 * The query parameters of an address.
 *
 * @param values - Each parameter by name
 * @returns A source that answers for those and no other
 */
function query(values: Readonly<Record<string, string>>): QuerySource {
  return { get: (name) => values[name] ?? null }
}

describe('readSizeRoute', () => {
  it('reads the page as it first loads from a link that names nothing', () => {
    expect(readSizeRoute(query({}))).toEqual({ version: null, compression: 'none', entry: null })
  })

  it('reads the version, the compression and the open entry point', () => {
    expect(readSizeRoute(query({ v: '0.6.0', c: 'gzip', entry: './service' }))).toEqual({
      version: '0.6.0',
      compression: 'gzip',
      entry: './service',
    })
  })

  it('reads a compression it does not know as none', () => {
    expect(readSizeRoute(query({ c: 'zstd' })).compression).toBe('none')
  })
})

describe('sizeRouteHref', () => {
  it('is the bare path for the page as it first loads', () => {
    expect(sizeRouteHref('/docs/sizes/forge/', { version: null, compression: 'none', entry: null })).toBe('/docs/sizes/forge/')
  })

  it('names only what differs from the page as it first loads', () => {
    expect(sizeRouteHref('/docs/sizes/forge/', { version: null, compression: 'gzip', entry: './service' })).toBe(
      '/docs/sizes/forge/?c=gzip&entry=.%2Fservice'
    )
  })

  it('names the version first', () => {
    expect(sizeRouteHref('/docs/sizes/forge/', { version: '0.6.0', compression: 'brotli', entry: null })).toBe(
      '/docs/sizes/forge/?v=0.6.0&c=brotli'
    )
  })

  it('is read back as the view it was written from', () => {
    const state = { version: '1.0.0-rc.1+build', compression: 'brotli', entry: './a b' } as const
    const params = createURLSearchParams(sizeRouteHref('/docs/sizes/forge/', state).split('?')[1])
    expect(readSizeRoute(params)).toEqual(state)
  })
})
