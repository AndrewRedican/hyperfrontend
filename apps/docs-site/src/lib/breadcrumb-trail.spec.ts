import { dirname, join } from 'node:path'
import { globSync } from 'glob'
import { describe, expect, it } from 'vitest'
import { createMap } from '@hyperfrontend/immutable-api-utils/built-in-copy/map'
import { createSet } from '@hyperfrontend/immutable-api-utils/built-in-copy/set'
import { breadcrumbTrail } from './breadcrumb-trail'

/** Every route a page file defines, without its trailing slash; a folder of entry points with no page file defines none. */
const PAGE_ROUTES = createSet(
  globSync('**/page.tsx', { cwd: join(__dirname, '../app') })
    .filter((file) => !file.includes('[') && file !== 'page.tsx')
    .map((file) => `/${dirname(file)}`)
)

describe('breadcrumbTrail', () => {
  const pages = createMap([
    ['/docs', 'Documentation'],
    ['/docs/libraries', 'Libraries'],
    ['/docs/libraries/features', '@hyperfrontend/features'],
    ['/docs/libraries/features/nx/executors', 'executors'],
  ])

  it('names every step and links each one a page answers at', () => {
    expect(breadcrumbTrail('/docs/libraries/features/nx/executors/', pages)).toEqual([
      { label: 'Documentation', href: '/docs/' },
      { label: 'Libraries', href: '/docs/libraries/' },
      { label: '@hyperfrontend/features', href: '/docs/libraries/features/' },
      { label: 'nx' },
      { label: 'executors', href: '/docs/libraries/features/nx/executors/' },
    ])
  })

  it('links and names the page being read even when no list names it', () => {
    expect(breadcrumbTrail('/docs/libraries/features/releases', pages).at(-1)).toEqual({
      label: 'Changelog',
      href: '/docs/libraries/features/releases/',
    })
  })

  it('names an unlisted page after its slug', () => {
    expect(breadcrumbTrail('/docs/guides/build-a-json-api/', pages).at(-1)?.label).toBe('Build a json api')
  })

  it('is empty on the home page', () => {
    expect(breadcrumbTrail('/', pages)).toEqual([])
  })

  it('links no step that no page file answers at', () => {
    const wrong = [...PAGE_ROUTES].flatMap((route) =>
      breadcrumbTrail(route)
        .map((crumb) => crumb.href?.slice(0, -1))
        .filter((step): step is string => step !== undefined && !PAGE_ROUTES.has(step))
        .map((step) => `${route}: ${step}`)
    )
    expect(wrong).toEqual([])
  })
})
