import type { DemoManifestEntry } from './demo-manifest'
import { describe, expect, it } from 'vitest'
import {
  catalogueShelves,
  legacyHashTarget,
  matchesDemo,
  moreLiveDemos,
  offeredCapabilities,
  readFilter,
  writeFilter,
} from './demo-catalogue'

/**
 * A manifest entry with only what a test is about filled in.
 *
 * @param slug - Identifies the fixture, and doubles as its title unless the fields name one
 * @param fields - The fields the test cares about
 * @returns The entry
 */
function demo(slug: string, fields: Partial<DemoManifestEntry> = {}): DemoManifestEntry {
  return {
    slug,
    title: slug,
    summary: '',
    description: '',
    boundary: 'cross-site',
    stack: '',
    frameworks: [],
    shows: ['contracts'],
    ...fields,
  }
}

const pond = demo('pond', {
  title: 'Pond',
  summary: 'Eight apps composed into one scene.',
  featureUrl: 'https://pond.example/',
  frameworks: ['React', 'Svelte'],
  shows: ['composition', 'nesting'],
  featured: true,
})
const clock = demo('clock', { title: 'Clock', featureUrl: 'https://clock.example/', frameworks: ['Vue'], shows: ['contracts', 'liveness'] })
const heart = demo('heart', { title: 'Heart', featureUrl: 'https://heart.example/', shows: ['liveness'] })
const chess = demo('chess', { title: 'Chess', summary: 'Shared state.', shows: ['shared-state'] })
const ENTRIES = [clock, heart, pond, chess]

describe('matching a demo', () => {
  it('finds a demo by a framework one of its apps is written in', () => {
    expect(matchesDemo(pond, { query: 'svelte' })).toBe(true)
  })

  it('finds a demo by the name of a capability it shows', () => {
    expect(matchesDemo(pond, { query: 'nested hosts' })).toBe(true)
  })

  it('ignores case and the order of the words', () => {
    expect(matchesDemo(pond, { query: 'SCENE eight' })).toBe(true)
  })

  it('needs every word to appear', () => {
    expect(matchesDemo(pond, { query: 'scene vue' })).toBe(false)
  })

  it('shows every demo for a blank query', () => {
    expect(ENTRIES.filter((entry) => !matchesDemo(entry, { query: '  ' }))).toEqual([])
  })

  it('keeps only the demos that show the chosen capability', () => {
    expect(ENTRIES.filter((entry) => matchesDemo(entry, { query: '', shows: 'liveness' }))).toEqual([clock, heart])
  })
})

describe('the catalogue shelves', () => {
  it('lead with the featured demo and keep the rest in manifest order', () => {
    expect(catalogueShelves(ENTRIES, { query: '' })).toEqual({ featured: pond, live: [clock, heart], planned: [chess] })
  })

  it('leave the featured place empty when the filter excludes the featured demo', () => {
    expect(catalogueShelves(ENTRIES, { query: '', shows: 'liveness' })).toEqual({ live: [clock, heart], planned: [] })
  })

  it('never feature a demo with nothing running', () => {
    expect(catalogueShelves([demo('soon', { featured: true })], { query: '' })).toEqual({
      live: [],
      planned: [demo('soon', { featured: true })],
    })
  })
})

describe('the capability filters offered', () => {
  it('offer only what some demo shows, in label order', () => {
    expect(offeredCapabilities(ENTRIES)).toEqual(['composition', 'contracts', 'liveness', 'nesting', 'shared-state'])
  })
})

describe('a filter in the address', () => {
  it('is read back as it was written', () => {
    expect(readFilter(writeFilter({ query: 'web components', shows: 'nesting' }))).toEqual({ query: 'web components', shows: 'nesting' })
  })

  it('is left out of the address of the unfiltered catalogue', () => {
    expect(writeFilter({ query: '   ' })).toBe('')
  })

  it('ignores a capability the catalogue does not know', () => {
    expect(readFilter('?shows=teleportation&q=pond')).toEqual({ query: 'pond' })
  })

  it('ignores a key inherited by every object rather than offered as a capability', () => {
    expect(readFilter('?shows=toString')).toEqual({ query: '' })
  })
})

describe('an old carousel link', () => {
  it('forwards to the page of the live demo it names', () => {
    expect(legacyHashTarget(ENTRIES, '#pond')).toBe('/demos/pond/')
  })

  it('stays on the catalogue for a demo in planning, whose card answers it', () => {
    expect(legacyHashTarget(ENTRIES, '#chess')).toBeNull()
  })

  it('stays on the catalogue for a fragment naming no demo', () => {
    expect(legacyHashTarget(ENTRIES, '#nothing')).toBeNull()
  })

  it('stays on the catalogue for a fragment that cannot be decoded', () => {
    expect(legacyHashTarget(ENTRIES, '#%E0%A4%A')).toBeNull()
  })

  it('reads a fragment given without its hash', () => {
    expect(legacyHashTarget(ENTRIES, 'clock')).toBe('/demos/clock/')
  })
})

describe('the demos a demo page offers next', () => {
  it('start after the demo shown and wrap round to the ones before it', () => {
    expect(moreLiveDemos(ENTRIES, 'heart', 3)).toEqual([pond, clock])
  })

  it('stop at the limit', () => {
    expect(moreLiveDemos(ENTRIES, 'clock', 1)).toEqual([heart])
  })

  it('leave out demos with nothing running', () => {
    expect(moreLiveDemos(ENTRIES, 'pond', 3)).toEqual([clock, heart])
  })

  it('are none for a demo with nothing running', () => {
    expect(moreLiveDemos(ENTRIES, 'chess', 3)).toEqual([])
  })
})
