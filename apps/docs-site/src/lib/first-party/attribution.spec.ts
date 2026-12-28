import type { DailySeries } from '../download-analytics/series'
import type { AttributionWire, OwnSeries, WireOwn } from './attribution'
import type { FirstPartyEvent, Ledger } from './model'
import { describe, expect, it } from 'vitest'
import { dayNumber } from '../download-analytics/calendar'
import { attributeBetween, coveredFrom, coveredThrough, eventsOn, ownByPeriod, ownSeries, packAttribution, spanDays } from './attribution'

const FEATURES = '@hyperfrontend/features'
const LOGGING = '@hyperfrontend/logging'
const FORGE = '@hyperfrontend/forge'

const coverage: AttributionWire['coverage'] = {
  ci: [['2026-12-08', '2026-12-28']],
  railway: [['2026-07-05', '2026-12-28']],
  size: [],
  local: [],
}
const nothing = { events: 0, fetches: 0, ceiling: 0 }

const installed: FirstPartyEvent = {
  id: 'ci:52373986735/1/windows/installs',
  at: '2026-12-08T03:53:14.308Z',
  source: 'ci',
  evidence: 'inferred',
  fetches: { [FEATURES]: [1, 2], [LOGGING]: [0, 1] },
}
const cached: FirstPartyEvent = {
  id: 'local:devcontainer/@hyperfrontend/features@0.15.3/1796774399999',
  at: '2026-12-08T23:59:59.999Z',
  source: 'local',
  evidence: 'observed',
  fetches: { [FEATURES]: [1, 1] },
}
const untracked: FirstPartyEvent = {
  id: 'ci:52373986735/1/windows/root',
  at: '2026-12-09T03:47:30.934Z',
  source: 'ci',
  evidence: 'inferred',
  fetches: { '@hyperfrontend/versioning': [1, 1] },
}
const started: FirstPartyEvent = {
  id: 'railway:0bce9215-e6db-4753-8a3a-b5bf854551f8',
  at: '2026-12-10T00:00:00.000Z',
  source: 'railway',
  evidence: 'inferred',
  fetches: { [FEATURES]: [1, 1] },
}
const measured: FirstPartyEvent = {
  id: 'size:@hyperfrontend/features@0.15.3',
  at: '2026-12-12T09:00:00.000Z',
  source: 'size',
  evidence: 'inferred',
  fetches: { [FEATURES]: [1, 1] },
}
const ledger: Ledger = {
  events: [installed, cached, untracked, started, measured],
  manifest: { schema: 1, collectedAt: '2026-12-28T20:00:00.000Z', coverage },
}
const tracked = [FEATURES, LOGGING, FORGE]

const START = dayNumber('2026-12-08')

/**
 * One package's figures in a packed ledger.
 *
 * @param name - The package's full name
 * @param observed - Its observed fetches, a figure a day
 * @param inferred - Its inferred fetches, a figure a day
 * @param ceiling - The most its records allow, a figure a day; where left out, the two above together
 * @returns The package as the wire carries it
 */
function own(name: string, observed: readonly number[], inferred: readonly number[], ceiling?: readonly number[]): WireOwn {
  return { name, observed, inferred, ceiling: ceiling ?? observed.map((seen, index) => seen + inferred[index]) }
}

/**
 * A packed ledger that starts on 2026-12-08 and holds some packages.
 *
 * @param packages - The packages with a fetch on record
 * @returns The wire, with every source's total left at nothing
 */
function wireOf(packages: readonly WireOwn[]): AttributionWire {
  const sources = { ci: nothing, railway: nothing, size: nothing, local: nothing }
  return { collectedAt: '2026-12-28T20:00:00.000Z', start: '2026-12-08', coverage, sources, packages }
}

/**
 * npm's counts for one package.
 *
 * @param name - The package's full name
 * @param counts - One count a day
 * @param start - The day of the first count; where left out, the day the packed ledger starts on
 * @returns The series the analysis reads
 */
function npm(name: string, counts: readonly number[], start = START): DailySeries {
  return { name, start, counts }
}

describe('packAttribution', () => {
  const packed = packAttribution(ledger, tracked, '2026-12-11')

  it('starts on the day of the first event counted', () => {
    expect(packed.start).toBe('2026-12-08')
  })

  it('runs every figure from that day to the frontier', () => {
    expect(packed.packages.map((entry) => [entry.observed.length, entry.inferred.length, entry.ceiling.length])).toEqual([
      [4, 4, 4],
      [4, 4, 4],
    ])
  })

  it('counts an observed fetch on its UTC day, to the last millisecond of it', () => {
    expect(packed.packages[0].observed).toEqual([1, 0, 0, 0])
  })

  it('counts an inferred fetch on its UTC day, from the first millisecond of it', () => {
    expect(packed.packages[0].inferred).toEqual([1, 0, 1, 0])
  })

  it('adds up the ceiling of every event of a day, whatever its evidence', () => {
    expect(packed.packages[0].ceiling).toEqual([3, 0, 1, 0])
  })

  it('keeps a package whose records allow a fetch and support none', () => {
    expect(packed.packages[1]).toEqual({ name: LOGGING, observed: [0, 0, 0, 0], inferred: [0, 0, 0, 0], ceiling: [1, 0, 0, 0] })
  })

  it('leaves out an untracked package, and a tracked one with nothing on record', () => {
    expect(packed.packages.map((entry) => entry.name)).toEqual([FEATURES, LOGGING])
  })

  it('lists the packages in the order they are tracked', () => {
    expect(packAttribution(ledger, [LOGGING, FORGE, FEATURES], '2026-12-11').packages.map((entry) => entry.name)).toEqual([
      LOGGING,
      FEATURES,
    ])
  })

  it('leaves out an event after the frontier', () => {
    expect(packed.packages[0].inferred.reduce((sum, count) => sum + count, 0)).toBe(2)
  })

  it('counts an event on the frontier day', () => {
    expect(packAttribution(ledger, tracked, '2026-12-12').packages[0].inferred).toEqual([1, 0, 1, 0, 1])
  })

  it('starts on a later day when the earlier events are not handed to it', () => {
    expect(packAttribution({ ...ledger, events: [started, measured] }, tracked, '2026-12-12').start).toBe('2026-12-10')
  })

  it('carries when the ledger was last extended', () => {
    expect(packed.collectedAt).toBe('2026-12-28T20:00:00.000Z')
  })

  it('carries how far each source reaches', () => {
    expect(packed.coverage).toEqual(coverage)
  })

  it('totals what each source has on record up to the frontier', () => {
    expect(packed.sources).toEqual({
      ci: { events: 1, fetches: 1, ceiling: 3 },
      railway: { events: 1, fetches: 1, ceiling: 1 },
      size: nothing,
      local: { events: 1, fetches: 1, ceiling: 1 },
    })
  })

  it('counts an event that names two tracked packages once for its source', () => {
    expect(packAttribution({ ...ledger, events: [installed] }, tracked, '2026-12-11').sources.ci.events).toBe(1)
  })

  it('leaves an event of untracked packages out of its source', () => {
    expect(packAttribution({ ...ledger, events: [untracked] }, tracked, '2026-12-11').sources.ci).toEqual(nothing)
  })

  it('totals only the tracked packages of an event', () => {
    expect(packAttribution(ledger, [LOGGING], '2026-12-11').sources.ci).toEqual({ events: 1, fetches: 0, ceiling: 1 })
  })

  it('adds an event to its source once the frontier reaches it', () => {
    expect(packAttribution(ledger, tracked, '2026-12-12').sources.size).toEqual({ events: 1, fetches: 1, ceiling: 1 })
  })

  it('has no start for a ledger with no events', () => {
    expect(packAttribution({ ...ledger, events: [] }, tracked, '2026-12-11').start).toBeNull()
  })

  it('has no packages for a ledger with no events', () => {
    expect(packAttribution({ ...ledger, events: [] }, tracked, '2026-12-11').packages).toEqual([])
  })

  it('has no start when every event is after the frontier', () => {
    expect(packAttribution(ledger, tracked, '2026-12-07').start).toBeNull()
  })

  it('totals nothing for any source when every event is after the frontier', () => {
    expect(packAttribution(ledger, tracked, '2026-12-07').sources).toEqual({ ci: nothing, railway: nothing, size: nothing, local: nothing })
  })

  it('still carries the coverage of a ledger with no events', () => {
    expect(packAttribution({ ...ledger, events: [] }, tracked, '2026-12-11').coverage).toEqual(coverage)
  })
})

describe('ownSeries', () => {
  it('is null for a ledger with no events', () => {
    expect(ownSeries({ ...wireOf([]), start: null }, [npm(FEATURES, [5])])).toBeNull()
  })

  it('is null when the ledger holds nothing for the packages in scope', () => {
    expect(ownSeries(wireOf([own(LOGGING, [1], [1])]), [npm(FEATURES, [5])])).toBeNull()
  })

  it('is null for a scope of no packages', () => {
    expect(ownSeries(wireOf([own(FEATURES, [1], [1])]), [])).toBeNull()
  })

  it('starts on the day the packed ledger starts on', () => {
    expect(ownSeries(wireOf([own(FEATURES, [1], [1])]), [npm(FEATURES, [5])])?.start).toBe(dayNumber('2026-12-08'))
  })

  it('has a figure a day for as long as the packed ledger runs', () => {
    const reconciled = ownSeries(wireOf([own(FEATURES, [1, 0, 0], [0, 0, 1])]), [npm(FEATURES, [5])])
    expect([reconciled?.observed.length, reconciled?.inferred.length, reconciled?.ceiling.length, reconciled?.excess.length]).toEqual([
      3, 3, 3, 3,
    ])
  })

  it('takes the records whole where npm counted more', () => {
    expect(ownSeries(wireOf([own(FEATURES, [2], [1], [4])]), [npm(FEATURES, [9])])).toEqual({
      start: START,
      observed: [2],
      inferred: [1],
      ceiling: [4],
      excess: [0],
    })
  })

  it('holds the observed fetches to what npm counted', () => {
    expect(ownSeries(wireOf([own(FEATURES, [5], [0])]), [npm(FEATURES, [3])])?.observed).toEqual([3])
  })

  it('takes the observed fetches before the inferred ones', () => {
    expect(ownSeries(wireOf([own(FEATURES, [2], [4])]), [npm(FEATURES, [3])])?.observed).toEqual([2])
  })

  it('holds the inferred fetches to what npm counted beyond the observed', () => {
    expect(ownSeries(wireOf([own(FEATURES, [2], [4])]), [npm(FEATURES, [3])])?.inferred).toEqual([1])
  })

  it('takes no inferred fetch once the observed ones fill what npm counted', () => {
    expect(ownSeries(wireOf([own(FEATURES, [3], [4])]), [npm(FEATURES, [3])])?.inferred).toEqual([0])
  })

  it('keeps what the records say beyond the count apart as excess', () => {
    expect(ownSeries(wireOf([own(FEATURES, [2], [4])]), [npm(FEATURES, [3])])?.excess).toEqual([3])
  })

  it('counts the observed fetches beyond the count as excess too', () => {
    expect(ownSeries(wireOf([own(FEATURES, [5], [4])]), [npm(FEATURES, [3])])?.excess).toEqual([6])
  })

  it('never attributes more in a day than npm counted', () => {
    const counts = [0, 1, 2, 3, 4, 5, 6]
    const reconciled = ownSeries(wireOf([own(FEATURES, [3, 3, 3, 3, 3, 3, 3], [2, 2, 2, 2, 2, 2, 2])]), [
      npm(FEATURES, counts),
    ]) as OwnSeries
    expect(counts.map((count, index) => count - reconciled.observed[index] - reconciled.inferred[index])).toEqual([0, 0, 0, 0, 0, 0, 1])
  })

  it('accounts for every fetch on record as attributed or as excess', () => {
    const reconciled = ownSeries(wireOf([own(FEATURES, [3, 3, 3, 3, 3, 3, 3], [2, 2, 2, 2, 2, 2, 2])]), [
      npm(FEATURES, [0, 1, 2, 3, 4, 5, 6]),
    ]) as OwnSeries
    expect(reconciled.excess.map((over, index) => over + reconciled.observed[index] + reconciled.inferred[index])).toEqual([
      5, 5, 5, 5, 5, 5, 5,
    ])
  })

  it('holds the ceiling to what npm counted', () => {
    expect(ownSeries(wireOf([own(FEATURES, [1], [1], [10])]), [npm(FEATURES, [3])])?.ceiling).toEqual([3])
  })

  it('keeps a ceiling between what is attributed and what npm counted', () => {
    expect(ownSeries(wireOf([own(FEATURES, [1], [1], [4])]), [npm(FEATURES, [5])])?.ceiling).toEqual([4])
  })

  it('raises a ceiling below what is attributed up to it', () => {
    expect(ownSeries(wireOf([own(FEATURES, [1], [1], [0])]), [npm(FEATURES, [5])])?.ceiling).toEqual([2])
  })

  it('brings the ceiling down with the figures npm cuts short', () => {
    expect(ownSeries(wireOf([own(FEATURES, [5], [4], [12])]), [npm(FEATURES, [3])])?.ceiling).toEqual([3])
  })

  it('attributes nothing on a day before npm first counted the package', () => {
    expect(ownSeries(wireOf([own(FEATURES, [2, 2], [0, 0])]), [npm(FEATURES, [5], START + 1)])?.observed).toEqual([0, 2])
  })

  it('keeps the fetches of a day before npm first counted the package as excess', () => {
    expect(ownSeries(wireOf([own(FEATURES, [2, 2], [0, 0])]), [npm(FEATURES, [5], START + 1)])?.excess).toEqual([2, 0])
  })

  it('attributes nothing on a day past the last npm has counted', () => {
    expect(ownSeries(wireOf([own(FEATURES, [1, 1], [1, 1])]), [npm(FEATURES, [5])])?.inferred).toEqual([1, 0])
  })

  it('allows nothing on a day past the last npm has counted', () => {
    expect(ownSeries(wireOf([own(FEATURES, [1, 1], [1, 1], [4, 4])]), [npm(FEATURES, [5])])?.ceiling).toEqual([4, 0])
  })

  it('sets each day against the count of the same day when npm counted the package earlier', () => {
    expect(ownSeries(wireOf([own(FEATURES, [3, 3], [0, 0])]), [npm(FEATURES, [9, 9, 1, 4], START - 2)])?.observed).toEqual([1, 3])
  })

  it('holds each package to its own count before adding them together', () => {
    const wire = wireOf([own(FEATURES, [5], [0]), own(LOGGING, [1], [0])])
    expect(ownSeries(wire, [npm(FEATURES, [3]), npm(LOGGING, [10])])?.observed).toEqual([4])
  })

  it('adds the excess of each package together', () => {
    const wire = wireOf([own(FEATURES, [5], [0]), own(LOGGING, [1], [12])])
    expect(ownSeries(wire, [npm(FEATURES, [3]), npm(LOGGING, [10])])?.excess).toEqual([5])
  })

  it('adds the ceiling of each package, each held to its own count', () => {
    const wire = wireOf([own(FEATURES, [1], [0], [8]), own(LOGGING, [1], [0], [2])])
    expect(ownSeries(wire, [npm(FEATURES, [3]), npm(LOGGING, [10])])?.ceiling).toEqual([5])
  })

  it('leaves out a package on record that is not in scope', () => {
    const wire = wireOf([own(FEATURES, [2], [1]), own(LOGGING, [4], [4])])
    expect(ownSeries(wire, [npm(FEATURES, [9])])?.observed).toEqual([2])
  })

  it('leaves out a package in scope with nothing on record', () => {
    expect(ownSeries(wireOf([own(FEATURES, [2], [1])]), [npm(FEATURES, [9]), npm(FORGE, [40])])?.inferred).toEqual([1])
  })
})

describe('coveredFrom', () => {
  it('is the first day of the source that reaches back furthest', () => {
    expect(coveredFrom(coverage)).toBe(dayNumber('2026-07-05'))
  })

  it('is null when no source covers any day', () => {
    expect(coveredFrom({ ci: [], railway: [], size: [], local: [] })).toBeNull()
  })

  it('is the first day of the only source that covers any', () => {
    expect(coveredFrom({ ci: [], railway: [], size: [], local: [['2026-12-15', '2026-12-28']] })).toBe(dayNumber('2026-12-15'))
  })

  it('finds the earliest span of a source wherever it is listed', () => {
    const spans: AttributionWire['coverage']['ci'] = [
      ['2026-12-20', '2026-12-28'],
      ['2026-12-08', '2026-12-10'],
    ]
    expect(coveredFrom({ ci: spans, railway: [], size: [], local: [['2026-12-15', '2026-12-28']] })).toBe(dayNumber('2026-12-08'))
  })
})

describe('coveredThrough', () => {
  it('is the last day of the recurring source that was read least recently', () => {
    expect(coveredThrough({ ci: [['2026-12-08', '2026-12-28']], railway: [['2026-07-05', '2026-12-20']], size: [], local: [] })).toBe(
      dayNumber('2026-12-20')
    )
  })

  it('takes the latest span of a source wherever it is listed', () => {
    const spans: AttributionWire['coverage']['ci'] = [
      ['2026-12-20', '2026-12-28'],
      ['2026-12-08', '2026-12-10'],
    ]
    expect(coveredThrough({ ci: spans, railway: [], size: [], local: [] })).toBe(dayNumber('2026-12-28'))
  })

  it('is not held back by a source read by hand', () => {
    expect(coveredThrough({ ci: [['2026-12-08', '2026-12-28']], railway: [], size: [], local: [['2026-12-15', '2026-12-16']] })).toBe(
      dayNumber('2026-12-28')
    )
  })

  it('is null when no recurring source covers any day', () => {
    expect(coveredThrough({ ci: [], railway: [], size: [], local: [['2026-12-15', '2026-12-28']] })).toBeNull()
  })
})

describe('attributeBetween', () => {
  const day = dayNumber('2026-12-06')
  const sum: DailySeries = { name: 'every package', start: day, counts: [10, 20, 30, 40, 50] }
  const reconciled: OwnSeries = { start: day + 1, observed: [1, 2, 3], inferred: [4, 5, 6], ceiling: [7, 8, 9], excess: [0, 1, 0] }
  const covered = day + 2
  const whole = attributeBetween(sum, reconciled, covered, day, day + 4)

  it('reports the downloads of the days before any record apart, as unknown', () => {
    expect(whole.unknown).toBe(30)
  })

  it('counts the downloads of the covered days alone', () => {
    expect(whole.counted).toBe(120)
  })

  it('attributes no observed fetch of a day before any record', () => {
    expect(whole.observed).toBe(5)
  })

  it('attributes no inferred fetch of a day before any record', () => {
    expect(whole.inferred).toBe(11)
  })

  it('allows nothing on a day before any record', () => {
    expect(whole.ceiling).toBe(17)
  })

  it('adds up the excess of the covered days', () => {
    expect(whole.excess).toBe(1)
  })

  it('leaves as the remainder what was counted less the observed and the inferred', () => {
    expect(whole.remainder).toBe(104)
  })

  it('names the first covered day of the span', () => {
    expect(whole.from).toBe(day + 2)
  })

  it('names the first day of a span that starts after the records do', () => {
    expect(attributeBetween(sum, reconciled, covered, day + 3, day + 4).from).toBe(day + 3)
  })

  it('takes the figures of the span alone', () => {
    expect(attributeBetween(sum, reconciled, covered, day + 3, day + 3)).toEqual({
      counted: 40,
      observed: 3,
      inferred: 6,
      ceiling: 9,
      remainder: 31,
      unknown: 0,
      excess: 0,
      from: day + 3,
      to: day + 3,
    })
  })

  it('takes both ends of the span', () => {
    expect(attributeBetween(sum, reconciled, covered, day + 2, day + 3).counted).toBe(70)
  })

  it('still counts the covered days when nothing is on record as ours', () => {
    expect(attributeBetween(sum, null, covered, day, day + 4)).toEqual({
      counted: 120,
      observed: 0,
      inferred: 0,
      ceiling: 0,
      remainder: 120,
      unknown: 30,
      excess: 0,
      from: day + 2,
      to: day + 4,
    })
  })

  it('reports every download as unknown when no source covers any day', () => {
    expect(attributeBetween(sum, reconciled, null, day, day + 4)).toEqual({
      counted: 0,
      observed: 0,
      inferred: 0,
      ceiling: 0,
      remainder: 0,
      unknown: 150,
      excess: 0,
      from: null,
      to: null,
    })
  })

  it('reports every download as unknown for a span wholly before any record', () => {
    expect(attributeBetween(sum, reconciled, covered, day, day + 1)).toMatchObject({ counted: 0, unknown: 30, from: null })
  })

  it('counts a covered day the ledger starts after, attributing nothing on it', () => {
    expect(attributeBetween(sum, reconciled, day, day, day)).toMatchObject({
      counted: 10,
      observed: 0,
      inferred: 0,
      remainder: 10,
      unknown: 0,
    })
  })

  it('counts a covered day the ledger stops before, attributing nothing on it', () => {
    expect(attributeBetween(sum, reconciled, day, day + 4, day + 4)).toMatchObject({ counted: 50, observed: 0, inferred: 0, remainder: 50 })
  })

  it('clips a span wider than the series to the days npm has counted', () => {
    expect(attributeBetween(sum, reconciled, covered, day - 30, day + 30)).toEqual(whole)
  })

  it('names the first day of the series when the span and the records both start before it', () => {
    expect(attributeBetween(sum, reconciled, day - 100, day - 30, day + 30).from).toBe(day)
  })

  it('holds nothing for a span that misses the series', () => {
    expect(attributeBetween(sum, reconciled, covered, day + 5, day + 30)).toEqual({
      counted: 0,
      observed: 0,
      inferred: 0,
      ceiling: 0,
      remainder: 0,
      unknown: 0,
      excess: 0,
      from: null,
      to: null,
    })
  })

  it('reports the downloads of the days after the last collection as unknown too', () => {
    expect(attributeBetween(sum, reconciled, covered, day, day + 4, day + 3).unknown).toBe(80)
  })

  it('attributes nothing on a day after the last collection', () => {
    expect(attributeBetween(sum, reconciled, covered, day, day + 4, day + 2)).toMatchObject({ counted: 30, observed: 2, inferred: 5 })
  })

  it('names the last covered day of the span', () => {
    expect(attributeBetween(sum, reconciled, covered, day, day + 4, day + 3).to).toBe(day + 3)
  })

  it('holds nothing for a span that ends before it starts', () => {
    expect(attributeBetween(sum, reconciled, covered, day + 4, day + 2)).toMatchObject({ counted: 0, unknown: 0, from: null })
  })
})

describe('ownByPeriod', () => {
  const day = dayNumber('2026-12-08')
  const reconciled: OwnSeries = { start: day, observed: [1, 2, 3], inferred: [4, 5, 6], ceiling: [7, 8, 9], excess: [0, 1, 0] }

  it('is null for a period wholly before any record', () => {
    expect(ownByPeriod(reconciled, day, [{ start: day - 7, end: day - 1 }])).toEqual([null])
  })

  it('leaves out the days of a period that fall before the first record', () => {
    expect(ownByPeriod(reconciled, day + 1, [{ start: day, end: day + 2 }])).toEqual([16])
  })

  it('is null for a period wholly after the last collection', () => {
    expect(ownByPeriod(reconciled, day, [{ start: day + 2, end: day + 8 }], day + 1)).toEqual([null])
  })

  it('leaves out the days of a period that fall after the last collection', () => {
    expect(ownByPeriod(reconciled, day, [{ start: day, end: day + 2 }], day + 1)).toEqual([12])
  })

  it('is a figure for a period that ends on the first covered day', () => {
    expect(ownByPeriod(reconciled, day, [{ start: day - 6, end: day }])).toEqual([5])
  })

  it('adds the observed and the inferred fetches of every day of the period', () => {
    expect(ownByPeriod(reconciled, day, [{ start: day + 1, end: day + 2 }])).toEqual([16])
  })

  it('takes the part of a period the ledger has figures for', () => {
    expect(ownByPeriod(reconciled, day - 100, [{ start: day - 30, end: day + 30 }])).toEqual([21])
  })

  it('is zero for a covered period past the last figure', () => {
    expect(ownByPeriod(reconciled, day, [{ start: day + 3, end: day + 9 }])).toEqual([0])
  })

  it('is zero for a covered period before the first figure', () => {
    expect(ownByPeriod(reconciled, day - 100, [{ start: day - 14, end: day - 8 }])).toEqual([0])
  })

  it('is zero for a covered period when nothing is on record as ours', () => {
    expect(ownByPeriod(null, day, [{ start: day, end: day + 6 }])).toEqual([0])
  })

  it('is null for a period before any record even when nothing is on record as ours', () => {
    expect(ownByPeriod(null, day, [{ start: day - 7, end: day - 1 }])).toEqual([null])
  })

  it('is null for every period when no source covers any day', () => {
    expect(
      ownByPeriod(reconciled, null, [
        { start: day - 7, end: day - 1 },
        { start: day, end: day + 6 },
      ])
    ).toEqual([null, null])
  })

  it('answers for each period in the order drawn', () => {
    const periods = [day - 2, day, day + 2, day + 4].map((start) => ({ start, end: start + 1 }))
    expect(ownByPeriod(reconciled, day, periods)).toEqual([null, 12, 9, 0])
  })

  it('answers nothing for no periods', () => {
    expect(ownByPeriod(reconciled, day, [])).toEqual([])
  })
})

describe('spanDays', () => {
  it('gives each span its two ends as day numbers', () => {
    expect(spanDays([['2026-12-08', '2026-12-28']])).toEqual([[20795, 20815]])
  })

  it('keeps the spans in the order given', () => {
    expect(
      spanDays([
        ['2026-12-08', '2026-12-10'],
        ['2026-07-05', '2026-07-05'],
      ])
    ).toEqual([
      [dayNumber('2026-12-08'), dayNumber('2026-12-10')],
      [dayNumber('2026-07-05'), dayNumber('2026-07-05')],
    ])
  })

  it('gives nothing for a source that covers no day', () => {
    expect(spanDays([])).toEqual([])
  })
})

describe('eventsOn', () => {
  it('finds the events of a day, from its first moment to its last', () => {
    expect(eventsOn(ledger, '2026-12-08')).toEqual([installed, cached])
  })

  it('files an event of midnight under the day that begins', () => {
    expect(eventsOn(ledger, '2026-12-10')).toEqual([started])
  })

  it('finds the events of every package, tracked by the page or not', () => {
    expect(eventsOn(ledger, '2026-12-09')).toEqual([untracked])
  })

  it('finds nothing on a day with no event', () => {
    expect(eventsOn(ledger, '2026-12-11')).toEqual([])
  })

  it('passes over an event that names no package', () => {
    expect(eventsOn({ ...ledger, events: [{ ...started, fetches: {} }] }, '2026-12-10')).toEqual([])
  })
})
