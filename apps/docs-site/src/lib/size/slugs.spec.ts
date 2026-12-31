import { describe, expect, it } from 'vitest'
import { getSizeRoutes, sizeRouteOf, sizeSlugs } from './slugs'

describe('sizeSlugs', () => {
  it('gives every published package one single-segment slug, its name without the scope, and none for a package the site does not list', () => {
    const slugs = sizeSlugs().map((entry) => entry.slug)
    expect({
      count: slugs.length,
      segments: slugs.filter((slug) => slug.includes('/')),
      webWorker: slugs.includes('web-worker'),
      data: slugs.includes('data-utils'),
    }).toEqual({
      count: 24,
      segments: [],
      webWorker: false,
      data: true,
    })
  })
})

describe('sizeRouteOf', () => {
  it('routes a published package to its page and an unlisted one nowhere', () => {
    expect([sizeRouteOf('@hyperfrontend/data-utils'), sizeRouteOf('@hyperfrontend/web-worker')]).toEqual(['/docs/sizes/data-utils', null])
  })
})

describe('getSizeRoutes', () => {
  it('lists the index and every size page for the sitemap', () => {
    expect(getSizeRoutes().slice(0, 2)).toEqual(['/docs/sizes', '/docs/sizes/nexus'])
  })
})
