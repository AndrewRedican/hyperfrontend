import type { DownloadsSnapshot } from '../downloads'
import { describe, expect, it } from 'vitest'
import { dayNumber } from './calendar'
import { packDownloads, seriesOf, unpackPublications, unpackSnapshot } from './wire'

const snapshot: DownloadsSnapshot = {
  frontier: '2026-09-03',
  refreshedAt: '2026-09-04T08:00:00.000Z',
  total: 9,
  packages: [
    {
      package: '@x/y',
      total: 6,
      firstDay: '2026-09-01',
      lastDay: '2026-09-03',
      days: [
        { day: '2026-09-01', downloads: 1 },
        { day: '2026-09-02', downloads: 2 },
        { day: '2026-09-03', downloads: 3 },
      ],
    },
    { package: '@x/a', total: 3, firstDay: '2026-09-03', lastDay: '2026-09-03', days: [{ day: '2026-09-03', downloads: 3 }] },
  ],
}

const wire = packDownloads(snapshot, {
  revalidationDays: 7,
  linksOf: (name) => ({ docs: `/docs/${name}/`, changelog: name === '@x/y' ? '/releases/' : null }),
  publications: [
    { package: '@x/y', version: '1.0.0', publishedAt: '2026-09-01T10:00:00.000Z' },
    { package: '@x/untracked', version: '1.0.0', publishedAt: '2026-09-01T10:00:00.000Z' },
    { package: '@x/a', version: '0.1.0', publishedAt: '2026-09-03T10:00:00.000Z' },
  ],
  notesOf: (name) => (name === '@x/y' ? { breaking: true, features: 2, fixes: 1, other: 0 } : null),
})

describe('packDownloads', () => {
  it('sends a package as a bare run of counts', () => {
    expect(wire.packages[0]).toEqual({ name: '@x/y', first: '2026-09-01', counts: [1, 2, 3], docs: '/docs/@x/y/', changelog: '/releases/' })
  })

  it('names a release by the position of its package', () => {
    expect(wire.releases.map((release) => release.package)).toEqual([0, 1])
  })

  it('leaves out a publication of a package it does not track', () => {
    expect(wire.releases).toHaveLength(2)
  })

  it('counts a release note set into four numbers', () => {
    expect(wire.releases[0].notes).toEqual([1, 2, 1, 0])
  })

  it('carries the revision window', () => {
    expect(wire.revalidationDays).toBe(7)
  })
})

describe('unpackSnapshot', () => {
  it('restores the snapshot it was packed from', () => {
    expect(unpackSnapshot(wire)).toEqual(snapshot)
  })
})

describe('unpackPublications', () => {
  it('names each publication by its package again', () => {
    expect(unpackPublications(wire).publications.map((entry) => entry.package)).toEqual(['@x/y', '@x/a'])
  })

  it('restores the notes sent with a version', () => {
    expect(unpackPublications(wire).notes.get('@x/y@1.0.0')).toEqual({ breaking: true, features: 2, fixes: 1, other: 0 })
  })

  it('holds no notes for a version sent without any', () => {
    expect(unpackPublications(wire).notes.has('@x/a@0.1.0')).toBe(false)
  })

  it('skips a release that names a package it was not sent', () => {
    const broken = { ...wire, releases: [{ package: 9, version: '1.0.0', at: '2026-09-01T10:00:00.000Z', notes: null }] }
    expect(unpackPublications(broken).publications).toEqual([])
  })
})

describe('seriesOf', () => {
  it('numbers a package from its first day', () => {
    expect(seriesOf(snapshot)[1]).toEqual({ name: '@x/a', start: dayNumber('2026-09-03'), counts: [3] })
  })
})
