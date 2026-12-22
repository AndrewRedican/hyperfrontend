import { describe, expect, it } from '@hyperfrontend/testing'
import { nameMark } from '../touchmark'
import { addressOf, ago, authorOf, countsOf, heatMark, note, plainAddress, sizeOf, timeOf, when } from './parts'

// note: Midnight of 9 December 2026 in UTC, in seconds and in milliseconds.
const THEN = 1796774400
const NOW = THEN * 1000

const MINUTE = 60
const HOUR = 3600
const DAY = 86400

describe('addressOf', () => {
  it('writes the repository, the word, the revision and the path', () => {
    expect(addressOf('/acme/widgets', 'tree', 'main', ['docs'])).toBe('/acme/widgets/tree/main/docs')
  })

  it('writes the root of a revision without a path', () => {
    expect(addressOf('/acme/widgets', 'commits', 'main', [])).toBe('/acme/widgets/commits/main')
  })

  it("keeps a revision's slashes and encodes every segment", () => {
    expect(addressOf('/acme/widgets', 'blob', 'feature/a#b', ['first steps?.md', '100%.txt'])).toBe(
      '/acme/widgets/blob/feature/a%23b/first%20steps%3F.md/100%25.txt'
    )
  })

  it('escapes what an attribute cannot hold', () => {
    expect(addressOf('/acme/widgets', 'blob', 'main', [`it's.md`])).toBe('/acme/widgets/blob/main/it&#39;s.md')
  })

  it('encodes what would end an attribute or start an element in a segment of the path', () => {
    expect(addressOf('/acme/widgets', 'blob', 'main', ['a<b>&"c".md'])).toBe('/acme/widgets/blob/main/a%3Cb%3E%26%22c%22.md')
  })

  it('encodes the same in a segment of the revision', () => {
    expect(addressOf('/acme/widgets', 'tree', 'a<b>&"c"/d', [])).toBe('/acme/widgets/tree/a%3Cb%3E%26%22c%22/d')
  })

  it('escapes the path of the repository, which it does not encode', () => {
    expect(addressOf('/acme/a&b', 'tree', 'main', [])).toBe('/acme/a&amp;b/tree/main')
  })
})

describe('plainAddress', () => {
  it('writes what follows the origin for a directory on a branch', () => {
    expect(plainAddress('/acme/widgets', 'tree', 'main', ['docs'])).toBe('/acme/widgets/tree/main/docs')
  })

  it("keeps a revision's slashes and encodes every segment", () => {
    expect(plainAddress('/acme/widgets', 'blob', 'feature/pages', ['docs', 'first steps.md'])).toBe(
      '/acme/widgets/blob/feature/pages/docs/first%20steps.md'
    )
  })

  it('escapes nothing, as a header holds an address', () => {
    expect(plainAddress('/acme/widgets', 'blob', 'main', [`it's&co.md`])).toBe("/acme/widgets/blob/main/it's%26co.md")
  })

  it('encodes a slash inside a segment of the path, which is one name', () => {
    expect(plainAddress('/acme/widgets', 'raw', 'main', ['a/b'])).toBe('/acme/widgets/raw/main/a%2Fb')
  })
})

describe('when', () => {
  it('writes a time in UTC to the minute', () => {
    expect(when(THEN)).toBe('2026-12-09 00:00 UTC')
  })

  it('leaves the seconds of a time out', () => {
    expect(when(THEN + 16 * HOUR + 5 * MINUTE + 59)).toBe('2026-12-09 16:05 UTC')
  })

  it('writes nothing for no time', () => {
    expect(when(null)).toBe('')
  })

  it('writes the start of the epoch as a date', () => {
    expect(when(0)).toBe('1970-01-01 00:00 UTC')
  })

  it('writes the seconds of a time past the year 9999, which no date holds', () => {
    expect(when(9000000000000)).toBe('9000000000000 s after the epoch')
  })

  it('writes the seconds of a time before the year 0', () => {
    expect(when(-62167219201)).toBe('-62167219201 s after the epoch')
  })

  it('writes the first second of the year 0 as a date', () => {
    expect(when(-62167219200)).toBe('0000-01-01 00:00 UTC')
  })

  it('writes the last second of the year 9999 as a date', () => {
    expect(when(253402300799)).toBe('9999-12-31 23:59 UTC')
  })

  it('writes the seconds of the first second of the year 10000', () => {
    expect(when(253402300800)).toBe('253402300800 s after the epoch')
  })
})

describe('note', () => {
  it('writes a line of the class note, as it is given', () => {
    expect(note('Cut <b>here</b>.')).toBe('<p class="note">Cut <b>here</b>.</p>')
  })
})

describe('ago', () => {
  it.each([
    ['the present', 0, 'just now'],
    ['a time 59 seconds back', 59, 'just now'],
    ['a time one minute back', MINUTE, '1 minute ago'],
    ['a time just short of two minutes back', 2 * MINUTE - 1, '1 minute ago'],
    ['a time 59 minutes back', HOUR - 1, '59 minutes ago'],
    ['a time one hour back', HOUR, '1 hour ago'],
    ['a time three hours back', 3 * HOUR, '3 hours ago'],
    ['a time just short of a day back', DAY - 1, '23 hours ago'],
    ['a time one day back', DAY, '1 day ago'],
    ['a time just short of 30 days back', 30 * DAY - 1, '29 days ago'],
    ['a time 30 days back', 30 * DAY, '2026-11-09'],
    ['a time a year back', 365 * DAY, '2025-12-09'],
    ['a time that is yet to come', -1, '2026-12-09'],
    ['a time a day ahead', -DAY, '2026-12-10'],
  ])('says %s as it reads', (_what, past, said) => {
    expect(ago(THEN - past, NOW)).toBe(said)
  })

  it('counts from the whole second the present is in', () => {
    expect(ago(THEN - MINUTE, NOW + 999)).toBe('1 minute ago')
  })
})

describe('timeOf', () => {
  it('writes how long ago a time was, with the time itself for a machine and for a pointer', () => {
    expect(timeOf(THEN - 3 * HOUR, NOW)).toBe('<time datetime="2026-12-08T21:00:00.000Z" title="2026-12-08 21:00 UTC">3 hours ago</time>')
  })

  it('writes the date of a time long past inside the element', () => {
    expect(timeOf(0, NOW)).toBe('<time datetime="1970-01-01T00:00:00.000Z" title="1970-01-01 00:00 UTC">1970-01-01</time>')
  })

  it('writes a time past the year 9999 as plain text, which no date holds', () => {
    expect(timeOf(9000000000000, NOW)).toBe('9000000000000 s after the epoch')
  })

  it('writes a time before the year 0 as plain text', () => {
    expect(timeOf(-62167219201, NOW)).toBe('-62167219201 s after the epoch')
  })
})

describe('sizeOf', () => {
  it.each([
    [0, '0 B'],
    [999, '999 B'],
    [1000, '1.0 kB'],
    [15360, '15.4 kB'],
    [999499, '999.5 kB'],
    [1000000, '1.0 MB'],
    [2560000, '2.6 MB'],
    [1500000000, '1500.0 MB'],
  ])('writes %i bytes as %s', (bytes, said) => {
    expect(sizeOf(bytes)).toBe(said)
  })
})

describe('authorOf', () => {
  it('writes the mark of the name in outline, and the name', () => {
    expect(authorOf('Ada Okafor')).toBe(`<span class="who">${nameMark('Ada Okafor')}<span>Ada Okafor</span></span>`)
  })

  it('escapes the name, which a commit holds as its author wrote it', () => {
    expect(authorOf('<img src=x onerror=alert(1)>')).toContain('<span>&lt;img src=x onerror=alert(1)&gt;</span>')
  })

  it('never writes the name as markup anywhere in the mark', () => {
    expect(authorOf('<b>Ada</b>')).not.toContain('<b>')
  })
})

describe('heatMark', () => {
  it('writes nothing for an entry the latest changeset left alone', () => {
    expect(heatMark('none')).toBe('')
  })

  it.each([1, 2, 3] as const)('writes a solid mark of strength %i that says aloud what it means', (heat) => {
    expect(heatMark(heat)).toBe(
      `<span class="heat heat-${heat}" role="img" aria-label="Changed in the latest changeset" title="Changed in the latest changeset"></span>`
    )
  })

  it('writes a hollow mark for a directory that holds what changed', () => {
    expect(heatMark('in')).toBe(
      '<span class="heat heat-in" role="img" aria-label="Holds what the latest changeset changed" title="Holds what the latest changeset changed"></span>'
    )
  })
})

describe('countsOf', () => {
  it('writes the lines added and removed with their signs', () => {
    expect(countsOf(13, 5)).toBe('<span class="plus">+13</span> <span class="minus">−5</span>')
  })

  it('writes both counts of a change that added and removed nothing', () => {
    expect(countsOf(0, 0)).toBe('<span class="plus">+0</span> <span class="minus">−0</span>')
  })

  it.each([
    ['neither count', null, null],
    ['no count of lines added', null, 5],
    ['no count of lines removed', 5, null],
  ])('writes a file with %s as binary', (_what, added, removed) => {
    expect(countsOf(added, removed)).toBe('binary')
  })
})
