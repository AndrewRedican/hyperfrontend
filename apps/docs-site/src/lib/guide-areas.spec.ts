import type { GuideIndexEntry } from '../../scripts/generate-guides.types'
import { readdirSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { createSet } from '@hyperfrontend/immutable-api-utils/built-in-copy/set'
import { LIBRARIES } from './content'
import {
  areaOfPackage,
  GUIDE_AREA_OVERRIDES,
  GUIDE_AREAS,
  groupGuidesByArea,
  guideAreas,
  isGuideAreaId,
  orderWithinArea,
  primaryGuideArea,
} from './guide-areas'

/** Every authored guide's slug, read from the source directories the compiler reads. */
const AUTHORED_SLUGS = readdirSync(join(process.cwd(), 'content/guides'), { withFileTypes: true })
  .filter((entry) => entry.isDirectory())
  .map((entry) => entry.name)

/**
 * Build a guide with the fields grouping reads.
 *
 * @param slug - Identifier an override can name
 * @param packages - Packages the guide involves, the one it is about first
 * @param type - Diátaxis quadrant, which orders an area's guides
 * @param priority - Editorial weight, the second ordering key
 * @returns An index entry carrying just enough shape
 */
function guide(
  slug: string,
  packages: string[],
  type: GuideIndexEntry['type'] = 'how-to',
  priority: GuideIndexEntry['priority'] = 'P1'
): GuideIndexEntry {
  return { slug, packages, type, priority, title: slug } as GuideIndexEntry
}

describe('GUIDE_AREAS', () => {
  const named = GUIDE_AREAS.flatMap((area) => area.packages)

  it('names every documented package', () => {
    for (const library of LIBRARIES) expect(named).toContain(library.packageName)
  })

  it('names each package in one area only', () => {
    expect(named.length).toBe(createSet(named).size)
  })

  it('names no package the site does not document', () => {
    const documented = createSet(LIBRARIES.map((library) => library.packageName))
    for (const packageName of named) expect(documented.has(packageName)).toBe(true)
  })

  it('carries a distinct identifier per area', () => {
    expect(createSet(GUIDE_AREAS.map((area) => area.id)).size).toBe(GUIDE_AREAS.length)
  })
})

describe('GUIDE_AREA_OVERRIDES', () => {
  it('names only guides that exist', () => {
    for (const slug of Object.keys(GUIDE_AREA_OVERRIDES)) expect(AUTHORED_SLUGS).toContain(slug)
  })

  it('names only declared areas', () => {
    for (const override of Object.values(GUIDE_AREA_OVERRIDES)) {
      for (const area of [...(override.area ? [override.area] : []), ...(override.also ?? [])]) expect(isGuideAreaId(area)).toBe(true)
    }
  })
})

describe('primaryGuideArea', () => {
  it('groups a guide by the package it is primarily about', () => {
    expect(primaryGuideArea(guide('x', ['@hyperfrontend/forge', '@hyperfrontend/workspace']))).toBe('hosting')
  })

  it('groups a guide about an unnamed package with the building blocks rather than losing it', () => {
    expect(areaOfPackage('@hyperfrontend/newcomer')).toBe('building-blocks')
  })
})

describe('guideAreas', () => {
  it('adds an override’s areas after the guide’s own', () => {
    expect(guideAreas(guide('open-a-pull-request-when-you-push', ['@hyperfrontend/workspace']))).toEqual(['release', 'hosting'])
  })

  it('gives a guide no override names its own area alone', () => {
    expect(guideAreas(guide('x', ['@hyperfrontend/server']))).toEqual(['services'])
  })
})

describe('groupGuidesByArea', () => {
  const spread = [
    guide('a', ['@hyperfrontend/server']),
    guide('open-a-pull-request-when-you-push', ['@hyperfrontend/workspace']),
    guide('c', ['@hyperfrontend/forge']),
  ]

  it('orders the groups as the areas are declared', () => {
    expect(groupGuidesByArea(spread).map((group) => group.area.id)).toEqual(['release', 'hosting', 'services'])
  })

  it('lists a guide an override also files elsewhere only once', () => {
    expect(groupGuidesByArea(spread).flatMap((group) => group.guides).length).toBe(spread.length)
  })

  it('drops an area no guide lands in', () => {
    expect(groupGuidesByArea([guide('a', ['@hyperfrontend/server'])]).map((group) => group.area.id)).toEqual(['services'])
  })
})

describe('orderWithinArea', () => {
  it('puts tutorials first, then priority, then title', () => {
    const ordered = orderWithinArea([
      guide('b', [], 'how-to', 'P0'),
      guide('c', [], 'tutorial', 'P2'),
      guide('a', [], 'how-to', 'P0'),
      guide('d', [], 'how-to', 'P2'),
    ])

    expect(ordered.map((entry) => entry.slug)).toEqual(['c', 'a', 'b', 'd'])
  })
})
