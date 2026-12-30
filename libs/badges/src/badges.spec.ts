import { describe, expect, it } from '@hyperfrontend/testing'
import { GOLDEN } from './__test-utils__/golden'
import {
  buildBadge,
  contributorsBadge,
  coverageBadge,
  downloadsBadge,
  isomorphicBadge,
  licenseBadge,
  nodeBadge,
  sizeBadge,
  starsBadge,
  treeShakingBadge,
  unpackedBadge,
  versionBadge,
} from './badges'
import { MARKS } from './marks'

/**
 * The title and the value's ground of an image, which together name what it shows.
 *
 * @param image - A badge.
 * @returns Its title and the fill of its second rectangle.
 */
function shown(image: string): { title: string; ground: string } {
  return {
    title: /<title>(.*)<\/title>/.exec(image)?.[1] ?? '',
    ground: /<rect x="[\d.]+" width="[\d.]+" height="20" fill="([^"]+)"/.exec(image)?.[1] ?? '',
  }
}

describe('the drawn images', () => {
  const cases: Readonly<Record<string, () => string>> = {
    build: () => buildBadge('passing', 'plain'),
    buildDark: () => buildBadge('failing', 'dark'),
    coverage: () => coverageBadge({ covered: 9839, total: 10000 }, 'plain'),
    version: () => versionBadge('@hyperfrontend/nexus', '3.0.6', 'plain'),
    versionDark: () => versionBadge('@hyperfrontend/features', '0.14.3', 'dark'),
    downloads: () => downloadsBadge(1150, 'plain'),
    license: () => licenseBadge('MIT', 'dark'),
    node: () => nodeBadge('>=18.0.0', 'plain'),
    treeShaking: () => treeShakingBadge(true, 'plain'),
    size: () => sizeBadge({ kind: 'min', bytes: 52418, smallest: null }, 'plain'),
    stars: () => starsBadge(12, 'plain'),
    contributors: () => contributorsBadge(4, 'plain'),
  }

  it('draws every badge byte for byte as recorded', () => {
    expect(Object.fromEntries(Object.entries(cases).map(([name, draw]) => [name, draw()]))).toEqual(GOLDEN)
  })
})

describe('buildBadge', () => {
  it('shows each status on its ground', () => {
    expect((['passing', 'failing', 'unknown'] as const).map((status) => shown(buildBadge(status, 'plain')))).toEqual([
      { title: 'build: passing', ground: '#4b0' },
      { title: 'build: failing', ground: '#dd4343' },
      { title: 'build: no status', ground: '#939393' },
    ])
  })

  it("carries GitHub's mark in both looks", () => {
    expect([buildBadge('passing', 'plain'), buildBadge('passing', 'dark')].every((image) => image.includes(MARKS.github))).toBe(true)
  })
})

describe('coverageBadge', () => {
  it('shows the floored share on its band', () => {
    expect([shown(coverageBadge({ covered: 49, total: 100 }, 'plain')), shown(coverageBadge({ covered: 10, total: 10 }, 'dark'))]).toEqual([
      { title: 'coverage: 49.0%', ground: '#dd4343' },
      { title: 'coverage: 100%', ground: '#4b0' },
    ])
  })

  it('shows no data where nothing is held or no line was found', () => {
    expect([shown(coverageBadge(null, 'plain')), shown(coverageBadge({ covered: 0, total: 0 }, 'plain'))]).toEqual([
      { title: 'coverage: no data', ground: '#939393' },
      { title: 'coverage: no data', ground: '#939393' },
    ])
  })

  it('carries no mark', () => {
    expect(coverageBadge(null, 'dark').includes('<path')).toBe(false)
  })
})

describe('versionBadge', () => {
  it('labels the version npm, with no mark, on blue', () => {
    expect({
      ...shown(versionBadge('@hyperfrontend/nexus', '3.0.6-rc.1+b.2', 'plain')),
      mark: versionBadge('@a/b', '1.0.0', 'plain').includes('<path'),
    }).toEqual({
      title: 'npm: v3.0.6-rc.1+b.2',
      ground: '#007ec6',
      mark: false,
    })
  })

  it("labels the version with the package's name and npm's mark on light blue in the dark look", () => {
    expect({
      ...shown(versionBadge('@hyperfrontend/features', '0.14.3', 'dark')),
      mark: versionBadge('@a/b', '1.0.0', 'dark').includes(MARKS.npm),
    }).toEqual({
      title: '@hyperfrontend/features: v0.14.3',
      ground: '#7db8ff',
      mark: true,
    })
  })

  it('shows pending while no version is known and invalid for one out of shape', () => {
    expect([
      shown(versionBadge('@a/b', null, 'plain')),
      shown(versionBadge('@a/b', '1.0', 'plain')),
      shown(versionBadge('@a/b', '<svg>', 'dark')),
    ]).toEqual([
      { title: 'npm: pending', ground: '#939393' },
      { title: 'npm: invalid', ground: '#939393' },
      { title: '@a/b: invalid', ground: '#939393' },
    ])
  })
})

describe('downloadsBadge', () => {
  it('shows a month of downloads on green', () => {
    expect(shown(downloadsBadge(1_200_000, 'dark'))).toEqual({ title: 'downloads: 1.2M/month', ground: '#4b0' })
  })

  it('shows pending while none are known and invalid for a count out of shape', () => {
    expect([null, -1, 1.5, 2 ** 53].map((count) => shown(downloadsBadge(count, 'plain')))).toEqual([
      { title: 'downloads: pending', ground: '#939393' },
      { title: 'downloads: invalid', ground: '#939393' },
      { title: 'downloads: invalid', ground: '#939393' },
      { title: 'downloads: invalid', ground: '#939393' },
    ])
  })
})

describe('licenseBadge', () => {
  it('shows a licence on blue, light in the dark look', () => {
    expect([shown(licenseBadge('(MIT OR Apache-2.0)', 'plain')), shown(licenseBadge('MIT', 'dark'))]).toEqual([
      { title: 'license: (MIT OR Apache-2.0)', ground: '#007ec6' },
      { title: 'license: MIT', ground: '#7db8ff' },
    ])
  })

  it('shows invalid for a licence out of shape', () => {
    expect(
      [licenseBadge('<a>', 'plain'), licenseBadge('x'.repeat(41), 'plain'), licenseBadge('', 'plain')].map((image) => shown(image).title)
    ).toEqual(['license: invalid', 'license: invalid', 'license: invalid'])
  })
})

describe('nodeBadge', () => {
  it("shows a range on green with Node.js's mark", () => {
    expect({ ...shown(nodeBadge('^18 || >=20.x', 'plain')), mark: nodeBadge('>=18', 'dark').includes(MARKS.node) }).toEqual({
      title: 'node: ^18 || &gt;=20.x',
      ground: '#4b0',
      mark: true,
    })
  })

  it('shows pending while no range is known and invalid for one out of shape', () => {
    expect([shown(nodeBadge(null, 'plain')).title, shown(nodeBadge('>=18; rm', 'plain')).title]).toEqual(['node: pending', 'node: invalid'])
  })
})

describe('isomorphicBadge', () => {
  it('shows a check mark on green, no on grey, and pending while unknown', () => {
    expect([true, false, null].map((isomorphic) => shown(isomorphicBadge(isomorphic, 'plain')))).toEqual([
      { title: 'isomorphic: ✓', ground: '#4b0' },
      { title: 'isomorphic: no', ground: '#939393' },
      { title: 'isomorphic: pending', ground: '#939393' },
    ])
  })
})

describe('treeShakingBadge', () => {
  it('shows a check mark on green, no on grey, and pending while unknown', () => {
    expect([true, false, null].map((free) => shown(treeShakingBadge(free, 'dark')))).toEqual([
      { title: 'tree shakeable: ✓', ground: '#4b0' },
      { title: 'tree shakeable: no', ground: '#939393' },
      { title: 'tree shakeable: pending', ground: '#939393' },
    ])
  })
})

describe('sizeBadge', () => {
  it('labels each kind of headline and draws it in decimal units on blue', () => {
    expect([
      shown(sizeBadge({ kind: 'min', bytes: 52418, smallest: null }, 'plain')),
      shown(sizeBadge({ kind: 'packed', bytes: 29_140_327, smallest: null }, 'dark')),
    ]).toEqual([
      { title: 'size: 52.4 kB', ground: '#007ec6' },
      { title: 'packed: 29.1 MB', ground: '#007ec6' },
    ])
  })

  it('draws the entries of a package of several from the smallest to the largest', () => {
    expect(shown(sizeBadge({ kind: 'min', bytes: 326_997, smallest: 715 }, 'plain'))).toEqual({
      title: 'size: 715 B–327 kB',
      ground: '#007ec6',
    })
  })

  it('shows pending while no report is held and invalid for a figure out of shape', () => {
    expect([
      shown(sizeBadge(null, 'plain')),
      shown(sizeBadge({ kind: 'packed', bytes: -3, smallest: null }, 'plain')),
      shown(sizeBadge({ kind: 'min', bytes: 900, smallest: 1.5 }, 'plain')),
    ]).toEqual([
      { title: 'size: pending', ground: '#939393' },
      { title: 'packed: invalid', ground: '#939393' },
      { title: 'size: invalid', ground: '#939393' },
    ])
  })
})

describe('unpackedBadge', () => {
  it('draws the unpacked size in decimal units on blue', () => {
    expect(shown(unpackedBadge(1_532_774, 'plain'))).toEqual({ title: 'unpacked: 1.53 MB', ground: '#007ec6' })
  })

  it('shows pending while no report is held and invalid for a figure out of shape', () => {
    expect([shown(unpackedBadge(null, 'plain')), shown(unpackedBadge(-3, 'plain')), shown(unpackedBadge(1.5, 'dark'))]).toEqual([
      { title: 'unpacked: pending', ground: '#939393' },
      { title: 'unpacked: invalid', ground: '#939393' },
      { title: 'unpacked: invalid', ground: '#939393' },
    ])
  })
})

describe('starsBadge', () => {
  it('shows the stars on blue and pending while unknown', () => {
    expect([shown(starsBadge(12_000, 'plain')), shown(starsBadge(null, 'plain'))]).toEqual([
      { title: 'stars: 12k', ground: '#007ec6' },
      { title: 'stars: pending', ground: '#939393' },
    ])
  })
})

describe('contributorsBadge', () => {
  it('shows the contributors on orange and invalid for a count out of shape', () => {
    expect([shown(contributorsBadge(4, 'dark')), shown(contributorsBadge(Number.NaN, 'plain'))]).toEqual([
      { title: 'all contributors: 4', ground: '#ee8449' },
      { title: 'all contributors: invalid', ground: '#939393' },
    ])
  })
})
