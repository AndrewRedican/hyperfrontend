import { describe, expect, it } from '@hyperfrontend/testing'
import {
  badgeImage,
  BADGE_ORIGINS,
  LIBRARY_BADGES,
  libraryBadgeBlock,
  libraryBadges,
  readBadge,
  sizePage,
  TOOLING_BADGES,
  TOOLING_PACKAGES,
  UNPUBLISHED_BADGES,
} from './badges'

/** The library of the cases. */
const NEXUS = { project: 'lib-nexus', packageName: '@hyperfrontend/nexus' }

describe('LIBRARY_BADGES', () => {
  it('lists the ten badges of a library README in the order of its two rows', () => {
    expect(LIBRARY_BADGES.map((badge) => badge.name)).toEqual([
      'Build badge',
      'Coverage badge',
      'npm version badge',
      'Size badge',
      'Contributors badge',
      'License badge',
      'npm downloads badge',
      'GitHub stars badge',
      'Node version badge',
      'Tree-shakeable badge',
    ])
  })

  it('draws each from one of the two services, naming the project, the package or the repository', () => {
    expect(LIBRARY_BADGES.map((badge) => badgeImage(badge, NEXUS))).toEqual([
      'https://runs.hyperfrontend.dev/v1/hyperfrontend/badge.svg?project=lib-nexus',
      'https://runs.hyperfrontend.dev/v1/hyperfrontend/coverage.svg?project=lib-nexus',
      'https://stats.hyperfrontend.dev/v1/badges/@hyperfrontend/nexus/version.svg',
      'https://stats.hyperfrontend.dev/v1/badges/@hyperfrontend/nexus/size.svg',
      'https://stats.hyperfrontend.dev/v1/repository/badges/contributors.svg',
      'https://stats.hyperfrontend.dev/v1/badges/@hyperfrontend/nexus/license.svg',
      'https://stats.hyperfrontend.dev/v1/badges/@hyperfrontend/nexus/downloads.svg',
      'https://stats.hyperfrontend.dev/v1/repository/badges/stars.svg',
      'https://stats.hyperfrontend.dev/v1/badges/@hyperfrontend/nexus/node.svg',
      'https://stats.hyperfrontend.dev/v1/badges/@hyperfrontend/nexus/tree-shaking.svg',
    ])
  })

  it('links the size and tree-shakeable badges to the size page and its exports, and the node badge nowhere', () => {
    expect(LIBRARY_BADGES.map((badge) => badge.link(NEXUS))).toEqual([
      'https://www.hyperfrontend.dev/docs/contributing/pipeline/',
      'https://www.hyperfrontend.dev/docs/contributing/pipeline/',
      'https://www.npmjs.com/package/@hyperfrontend/nexus',
      'https://www.hyperfrontend.dev/docs/sizes/nexus/',
      '#contributors',
      'https://github.com/AndrewRedican/hyperfrontend/blob/main/LICENSE.md',
      'https://www.npmjs.com/package/@hyperfrontend/nexus',
      'https://github.com/AndrewRedican/hyperfrontend',
      null,
      'https://www.hyperfrontend.dev/docs/sizes/nexus/#exports',
    ])
  })

  it('names every image origin among the two', () => {
    expect(LIBRARY_BADGES.every((badge) => BADGE_ORIGINS.some((origin) => badge.address[0].startsWith(`${origin}/`)))).toBe(true)
  })
})

describe('TOOLING_BADGES', () => {
  it("lists a library's badges, then the unpacked size", () => {
    expect(TOOLING_BADGES.map((badge) => badge.name)).toEqual([...LIBRARY_BADGES.map((badge) => badge.name), 'Unpacked size badge'])
  })

  it('draws the unpacked size from statistics and links it to the size page', () => {
    const unpacked = TOOLING_BADGES[TOOLING_BADGES.length - 1] as (typeof TOOLING_BADGES)[number]
    const builder = { project: 'lib-builder', packageName: '@hyperfrontend/builder' }
    expect({ image: badgeImage(unpacked, builder), link: unpacked.link(builder) }).toEqual({
      image: 'https://stats.hyperfrontend.dev/v1/badges/@hyperfrontend/builder/unpacked.svg',
      link: 'https://www.hyperfrontend.dev/docs/sizes/builder/',
    })
  })
})

describe('libraryBadges', () => {
  it('gives each tooling package the tooling badges', () => {
    expect(TOOLING_PACKAGES.filter((packageName) => libraryBadges(packageName) !== TOOLING_BADGES)).toEqual([])
  })

  it('gives any other package the library badges', () => {
    expect(libraryBadges('@hyperfrontend/nexus')).toBe(LIBRARY_BADGES)
  })

  it('closes the badges of an isomorphic package on the isomorphic badge', () => {
    expect([
      libraryBadges('@hyperfrontend/string-utils', true)
        .map((badge) => badge.name)
        .slice(-2),
      libraryBadges('@hyperfrontend/builder', true)
        .map((badge) => badge.name)
        .slice(-2),
    ]).toEqual([
      ['Tree-shakeable badge', 'Isomorphic badge'],
      ['Unpacked size badge', 'Isomorphic badge'],
    ])
  })
})

describe('badgeImage', () => {
  it("encodes a project's name in the query", () => {
    expect(badgeImage(LIBRARY_BADGES[0] as (typeof LIBRARY_BADGES)[number], { project: 'a/b', packageName: '@x/y' })).toBe(
      'https://runs.hyperfrontend.dev/v1/hyperfrontend/badge.svg?project=a%2Fb'
    )
  })
})

describe('sizePage', () => {
  it('addresses a package by its name without the scope', () => {
    expect(sizePage('@hyperfrontend/data-utils')).toBe('https://www.hyperfrontend.dev/docs/sizes/data-utils/')
  })
})

describe('readBadge', () => {
  it.each([
    ['https://runs.hyperfrontend.dev/v1/hyperfrontend/badge.svg?project=lib-nexus', 'Build badge', 'lib-nexus'],
    ['https://runs.hyperfrontend.dev/v1/hyperfrontend/coverage.svg?project=a%2Fb', 'Coverage badge', 'a/b'],
    ['https://stats.hyperfrontend.dev/v1/badges/@hyperfrontend/nexus/size.svg', 'Size badge', '@hyperfrontend/nexus'],
    ['https://stats.hyperfrontend.dev/v1/badges/@hyperfrontend/nexus/tree-shaking.svg', 'Tree-shakeable badge', '@hyperfrontend/nexus'],
    ['https://stats.hyperfrontend.dev/v1/badges/@hyperfrontend/builder/unpacked.svg', 'Unpacked size badge', '@hyperfrontend/builder'],
    ['https://stats.hyperfrontend.dev/v1/repository/badges/stars.svg', 'GitHub stars badge', null],
  ])('reads %s as the %s of %s', (source, name, subject) => {
    const read = readBadge(source)
    expect({ name: read?.badge.name, subject: read?.subject }).toEqual({ name, subject })
  })

  it.each([
    ['another host', 'https://img.shields.io/npm/v/@hyperfrontend/nexus'],
    ['a badge with a query', 'https://stats.hyperfrontend.dev/v1/badges/@hyperfrontend/nexus/size.svg?theme=dark'],
    ['a badge naming nothing', 'https://runs.hyperfrontend.dev/v1/hyperfrontend/badge.svg?project='],
    ['a repository badge with more after it', 'https://stats.hyperfrontend.dev/v1/repository/badges/stars.svg?theme=dark'],
  ])('reads %s as no badge', (_case, source) => {
    expect(readBadge(source)).toBeNull()
  })

  it('reads an address written with an escaped ampersand', () => {
    expect(readBadge('https://runs.hyperfrontend.dev/v1/hyperfrontend/badge.svg?project=lib-a&amp;x', UNPUBLISHED_BADGES)?.subject).toBe(
      'lib-a&x'
    )
  })
})

describe('libraryBadgeBlock', () => {
  it('writes two centred rows for a published package, the contributors badge between the bot markers', () => {
    expect(libraryBadgeBlock(NEXUS, true).split(/\r?\n/)).toEqual([
      '<p align="center">',
      '  <a href="https://www.hyperfrontend.dev/docs/contributing/pipeline/">',
      '    <img src="https://runs.hyperfrontend.dev/v1/hyperfrontend/badge.svg?project=lib-nexus" alt="Build">',
      '  </a>',
      '  <a href="https://www.hyperfrontend.dev/docs/contributing/pipeline/">',
      '    <img src="https://runs.hyperfrontend.dev/v1/hyperfrontend/coverage.svg?project=lib-nexus" alt="Coverage">',
      '  </a>',
      '  <a href="https://www.npmjs.com/package/@hyperfrontend/nexus">',
      '    <img src="https://stats.hyperfrontend.dev/v1/badges/@hyperfrontend/nexus/version.svg" alt="npm version">',
      '  </a>',
      '  <a href="https://www.hyperfrontend.dev/docs/sizes/nexus/">',
      '    <img src="https://stats.hyperfrontend.dev/v1/badges/@hyperfrontend/nexus/size.svg" alt="Size">',
      '  </a>',
      '</p>',
      '<p align="center">',
      '  <!-- ALL-CONTRIBUTORS-BADGE:START - Do not remove or modify this section -->',
      '  <a href="#contributors">',
      '    <img src="https://stats.hyperfrontend.dev/v1/repository/badges/contributors.svg" alt="All Contributors">',
      '  </a>',
      '  <!-- ALL-CONTRIBUTORS-BADGE:END -->',
      '  <a href="https://github.com/AndrewRedican/hyperfrontend/blob/main/LICENSE.md">',
      '    <img src="https://stats.hyperfrontend.dev/v1/badges/@hyperfrontend/nexus/license.svg" alt="License">',
      '  </a>',
      '  <a href="https://www.npmjs.com/package/@hyperfrontend/nexus">',
      '    <img src="https://stats.hyperfrontend.dev/v1/badges/@hyperfrontend/nexus/downloads.svg" alt="npm downloads">',
      '  </a>',
      '  <a href="https://github.com/AndrewRedican/hyperfrontend">',
      '    <img src="https://stats.hyperfrontend.dev/v1/repository/badges/stars.svg" alt="GitHub stars">',
      '  </a>',
      '  <img src="https://stats.hyperfrontend.dev/v1/badges/@hyperfrontend/nexus/node.svg" alt="Node Version">',
      '  <a href="https://www.hyperfrontend.dev/docs/sizes/nexus/#exports">',
      '    <img src="https://stats.hyperfrontend.dev/v1/badges/@hyperfrontend/nexus/tree-shaking.svg" alt="Tree Shakeable">',
      '  </a>',
      '</p>',
    ])
  })

  it("closes a tooling package's second row on the tree-shakeable badge and its unpacked size", () => {
    expect(libraryBadgeBlock({ project: 'lib-builder', packageName: '@hyperfrontend/builder' }, true).split(/\r?\n/).slice(-7)).toEqual([
      '  <a href="https://www.hyperfrontend.dev/docs/sizes/builder/#exports">',
      '    <img src="https://stats.hyperfrontend.dev/v1/badges/@hyperfrontend/builder/tree-shaking.svg" alt="Tree Shakeable">',
      '  </a>',
      '  <a href="https://www.hyperfrontend.dev/docs/sizes/builder/">',
      '    <img src="https://stats.hyperfrontend.dev/v1/badges/@hyperfrontend/builder/unpacked.svg" alt="Unpacked size">',
      '  </a>',
      '</p>',
    ])
  })

  it("closes an isomorphic package's second row on the isomorphic badge, which links nowhere", () => {
    expect(
      libraryBadgeBlock({ project: 'lib-string-utils', packageName: '@hyperfrontend/string-utils' }, true, true).split(/\r?\n/).slice(-3)
    ).toEqual([
      '  </a>',
      '  <img src="https://stats.hyperfrontend.dev/v1/badges/@hyperfrontend/string-utils/isomorphic.svg" alt="Isomorphic">',
      '</p>',
    ])
  })

  it('writes the build and coverage alone for a project npm has no package for', () => {
    expect(libraryBadgeBlock({ project: 'lib-badges', packageName: '@hyperfrontend/badges' }, false).split(/\r?\n/)).toEqual([
      '<p align="center">',
      '  <a href="https://www.hyperfrontend.dev/docs/contributing/pipeline/">',
      '    <img src="https://runs.hyperfrontend.dev/v1/hyperfrontend/badge.svg?project=lib-badges" alt="Build">',
      '  </a>',
      '  <a href="https://www.hyperfrontend.dev/docs/contributing/pipeline/">',
      '    <img src="https://runs.hyperfrontend.dev/v1/hyperfrontend/coverage.svg?project=lib-badges" alt="Coverage">',
      '  </a>',
      '</p>',
    ])
  })
})
