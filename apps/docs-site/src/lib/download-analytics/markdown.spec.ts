import type { DownloadsSnapshot, PackageDownloads } from '../downloads'
import type { DownloadsLinks } from './markdown'
import { describe, expect, it } from 'vitest'
import { addDays } from '../npm-downloads/dates'
import { downloadsMarkdown } from './markdown'
import { packDownloads } from './wire'

/**
 * A package's history: a steady count a day over a run of days.
 *
 * @param name - The package's full name
 * @param firstDay - The day its history starts on
 * @param days - How many days it runs for
 * @param downloads - What every one of those days counted
 * @returns The history as the build reads it
 */
function steady(name: string, firstDay: string, days: number, downloads: number): PackageDownloads {
  const history = Array.from({ length: days }, (_, index) => ({ day: addDays(firstDay, index), downloads }))
  return { package: name, total: days * downloads, firstDay, lastDay: history[history.length - 1].day, days: history }
}

const packages = [steady('@x/busy', '2026-09-01', 91, 10), steady('@x/quiet', '2026-10-01', 61, 2)]

const snapshot: DownloadsSnapshot = { frontier: '2026-11-30', refreshedAt: '2026-12-01T08:00:00.000Z', total: 1032, packages }

const wire = packDownloads(snapshot, {
  revalidationDays: 9,
  linksOf: () => ({ docs: null, changelog: null }),
  publications: [
    { package: '@x/busy', version: '1.0.0', publishedAt: '2026-09-01T10:00:00.000Z' },
    { package: '@x/busy', version: '1.1.0', publishedAt: '2026-10-15T10:00:00.000Z' },
    { package: '@x/quiet', version: '0.1.0', publishedAt: '2026-10-01T10:00:00.000Z' },
  ],
  notesOf: () => null,
})

const links: DownloadsLinks = {
  site: 'https://site.example',
  route: '/docs/downloads',
  dataset: 'https://code.example/data',
  releases: 'https://code.example/releases',
  collector: 'https://code.example/collector',
  service: 'https://stats.example',
}

const document = downloadsMarkdown(wire, links)

/**
 * The second-level headings of a document, in the order written.
 *
 * @param markdown - The document's text
 * @returns Each heading without its marker
 */
function headings(markdown: string): string[] {
  return markdown
    .split('\n')
    .filter((line) => line.startsWith('## '))
    .map((line) => line.slice(3))
}

describe('downloadsMarkdown', () => {
  it('opens with the page title', () => {
    expect(document.startsWith('# Downloads\n')).toBe(true)
  })

  it('ends with a single line feed', () => {
    expect(document.endsWith('\n') && !document.endsWith('\n\n')).toBe(true)
  })

  it('says what a download is before any figure', () => {
    expect(document.indexOf('not a user, and not an installation')).toBeLessThan(document.indexOf('## Totals'))
  })

  it('names the day the history is counted through', () => {
    expect(document).toContain('counted through Nov 30, 2026')
  })

  it('points at the interactive page', () => {
    expect(document).toContain('https://site.example/docs/downloads/')
  })

  it('documents the link parameters the page reads', () => {
    expect(document).toContain('`?package=`')
  })

  it('writes the figures first and the method after them', () => {
    expect(headings(document).slice(0, 6)).toEqual([
      'Totals',
      'Growth',
      'Packages',
      'By month',
      'Releases',
      'How these numbers are calculated',
    ])
  })

  it('keeps the limits the page itself leaves out', () => {
    expect(headings(document)).toContain('What the numbers cannot tell you')
  })

  it('keeps the sources a reader audits the figures against', () => {
    expect(document).toContain('https://code.example/data')
  })

  it('keeps the acknowledgement of the write-up the method owes to', () => {
    expect(document).toContain('https://tanstack.com/blog/npm-stats-the-right-way')
  })

  it('states the total of every package and day', () => {
    expect(document).toContain('| All time, 2 packages, since Sep 1, 2026 | 1,032 |')
  })

  it('states the last thirty days against the thirty before', () => {
    expect(document).toMatch(/\| Last 30 days \| 360 \| [^|]+ \|/)
  })

  it('ranks the packages by their last thirty days', () => {
    expect(document.indexOf('`@x/busy`')).toBeLessThan(document.indexOf('`@x/quiet`'))
  })

  it('gives each package the day it was first counted', () => {
    expect(document).toMatch(/\| 2 \| `@x\/quiet` \| Oct 1, 2026 \|/)
  })

  it('writes a row for every month of the history', () => {
    expect(document.split('\n').filter((line) => /^\| (September|October|November) 2026 \|/.test(line))).toHaveLength(3)
  })

  it('counts the versions published and the packages they belong to', () => {
    expect(document).toContain('3 versions were published across 2 packages')
  })

  it('states how many trailing days may still be revised', () => {
    expect(document).toContain('most recent 9 days')
  })

  it('sets an added section after the figures and before the method', () => {
    const added = downloadsMarkdown(wire, links, [['## Added', '', 'A line.']])
    expect(headings(added).slice(4, 7)).toEqual(['Releases', 'Added', 'How these numbers are calculated'])
  })

  it('writes nothing in place of a section that was not added', () => {
    expect(document).not.toContain('\n\n\n')
  })
})
