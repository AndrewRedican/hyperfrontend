import type { Collected } from './ledger'
import type { DaySpan, FirstPartyEvent, Ledger, LedgerManifest } from './model'
import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { commitLedger, EMPTY_LEDGER, extendLedger, joinSpans, parseEvents, parseManifest, readLedger, serializeEvents } from './ledger'
import { EVENTS_FILE, MANIFEST_FILE } from './model'

const root: FirstPartyEvent = {
  id: 'ci:52373986735/1/windows/root',
  at: '2026-12-08T03:47:30.934Z',
  source: 'ci',
  evidence: 'inferred',
  fetches: { '@hyperfrontend/versioning': [1, 1] },
}
const started: FirstPartyEvent = {
  id: 'railway:0bce9215-e6db-4753-8a3a-b5bf854551f8',
  at: '2026-12-09T10:59:27.195Z',
  source: 'railway',
  evidence: 'inferred',
  fetches: { '@hyperfrontend/features': [1, 1] },
}
const stored: FirstPartyEvent = {
  id: 'local:devcontainer/@hyperfrontend/logging@1.0.6/1798057092760',
  at: '2026-12-23T20:18:12.760Z',
  source: 'local',
  evidence: 'observed',
  fetches: { '@hyperfrontend/logging': [1, 1] },
}
const manifest: LedgerManifest = {
  schema: 1,
  collectedAt: '2026-12-28T20:00:00.000Z',
  coverage: { ci: [['2026-12-08', '2026-12-28']], railway: [['2026-07-05', '2026-12-28']], size: [], local: [] },
}
const held: Ledger = { events: [root, started], manifest }

/**
 * One line of the events file: a sound event with some of its fields replaced.
 *
 * @param fields - The replacements, each under the field's name; an undefined one takes the field away
 * @returns The line, with no newline after it
 */
function lineWith(fields: Record<string, unknown>): string {
  return JSON.stringify({ ...root, ...fields })
}

/**
 * The text of a sound manifest with some of its fields replaced.
 *
 * @param fields - The replacements, each under the field's name; an undefined one takes the field away
 * @returns The manifest file's text
 */
function manifestWith(fields: Record<string, unknown>): string {
  return JSON.stringify({ ...manifest, ...fields })
}

/**
 * What one collection read, at a fixed time.
 *
 * @param events - The events the sources gave
 * @param covered - The days each source that answered was read for
 * @returns The collection
 */
function collected(events: readonly FirstPartyEvent[], covered: Collected['covered'] = {}): Collected {
  return { events, covered, at: '2026-12-30T08:00:00.000Z' }
}

describe('serializeEvents', () => {
  it('writes one event a line, each line ended', () => {
    expect(serializeEvents([root])).toBe(
      '{"id":"ci:52373986735/1/windows/root","at":"2026-12-08T03:47:30.934Z","source":"ci","evidence":"inferred","fetches":{"@hyperfrontend/versioning":[1,1]}}\n'
    )
  })

  it('writes nothing for no events', () => {
    expect(serializeEvents([])).toBe('')
  })

  it('writes the oldest event first', () => {
    expect(parseEvents(serializeEvents([stored, root, started]), 'f').map((event) => event.id)).toEqual([root.id, started.id, stored.id])
  })

  it('orders two events of the same moment by id', () => {
    const twin = { ...root, id: 'ci:52373986735/1/linux/root' }
    expect(parseEvents(serializeEvents([root, twin]), 'f').map((event) => event.id)).toEqual([twin.id, root.id])
  })

  it('writes the packages of an event in name order', () => {
    const several = { ...root, fetches: { '@hyperfrontend/logging': [1, 1], '@hyperfrontend/features': [0, 2] } } satisfies FirstPartyEvent
    expect(serializeEvents([several])).toContain('"fetches":{"@hyperfrontend/features":[0,2],"@hyperfrontend/logging":[1,1]}')
  })

  it('leaves the events it is given in the order they came', () => {
    const given = [stored, root]
    serializeEvents(given)
    expect(given).toEqual([stored, root])
  })
})

describe('parseEvents', () => {
  it('round-trips what it serializes', () => {
    expect(parseEvents(serializeEvents([root, started, stored]), EVENTS_FILE)).toEqual([root, started, stored])
  })

  it('reads the events in the order the file holds them', () => {
    expect(parseEvents(`${lineWith({ id: 'later', at: stored.at })}\n${lineWith({})}\n`, 'f').map((event) => event.id)).toEqual([
      'later',
      root.id,
    ])
  })

  it('reads a count below its ceiling', () => {
    expect(parseEvents(lineWith({ fetches: { '@hyperfrontend/features': [0, 3] } }), 'f')[0].fetches).toEqual({
      '@hyperfrontend/features': [0, 3],
    })
  })

  it('reads a file of nothing as no events', () => {
    expect(parseEvents('', 'f')).toEqual([])
  })

  it('passes over a blank line', () => {
    expect(parseEvents(`\n${serializeEvents([root])}  \n${serializeEvents([started])}\n`, 'f')).toEqual([root, started])
  })

  it('counts a blank line when it names the line at fault', () => {
    expect(() => parseEvents('\n\nnope\n', 'f')).toThrow('first-party ledger: f:3 is not JSON')
  })

  it('names the file and the line of a fault after sound lines', () => {
    expect(() => parseEvents(`${serializeEvents([root])}nope\n`, EVENTS_FILE)).toThrow('first-party ledger: events.ndjson:2 is not JSON')
  })

  it('refuses a line that is not JSON', () => {
    expect(() => parseEvents('{"id":\n', EVENTS_FILE)).toThrow('first-party ledger: events.ndjson:1 is not JSON')
  })

  it('refuses a line that is a list', () => {
    expect(() => parseEvents('[]\n', EVENTS_FILE)).toThrow('first-party ledger: events.ndjson:1 is not a record')
  })

  it('refuses a line that is null', () => {
    expect(() => parseEvents('null\n', EVENTS_FILE)).toThrow('first-party ledger: events.ndjson:1 is not a record')
  })

  it('refuses a line that is a bare figure', () => {
    expect(() => parseEvents('7\n', EVENTS_FILE)).toThrow('first-party ledger: events.ndjson:1 is not a record')
  })

  it('refuses a record with no id', () => {
    expect(() => parseEvents(lineWith({ id: undefined }), EVENTS_FILE)).toThrow('first-party ledger: events.ndjson:1 carries no id')
  })

  it('refuses an empty id', () => {
    expect(() => parseEvents(lineWith({ id: '' }), EVENTS_FILE)).toThrow('events.ndjson:1 carries no id')
  })

  it('refuses an id that is not text', () => {
    expect(() => parseEvents(lineWith({ id: 7 }), EVENTS_FILE)).toThrow('events.ndjson:1 carries no id')
  })

  it('refuses a record with no time', () => {
    expect(() => parseEvents(lineWith({ at: undefined }), EVENTS_FILE)).toThrow(
      'first-party ledger: events.ndjson:1 carries no UTC time to the millisecond'
    )
  })

  it('refuses a time that cannot be read', () => {
    expect(() => parseEvents(lineWith({ at: 'yesterday' }), EVENTS_FILE)).toThrow('events.ndjson:1 carries no UTC time to the millisecond')
  })

  it('refuses a time in milliseconds', () => {
    expect(() => parseEvents(lineWith({ at: 1796701650934 }), EVENTS_FILE)).toThrow(
      'events.ndjson:1 carries no UTC time to the millisecond'
    )
  })

  it('refuses a time that does not start with its day', () => {
    expect(() => parseEvents(lineWith({ at: 'Tue, 08 Dec 2026 03:47:30 GMT' }), EVENTS_FILE)).toThrow(
      'events.ndjson:1 carries no UTC time to the millisecond'
    )
  })

  it('refuses a time in another zone, whose day is not the day npm counted the fetch on', () => {
    expect(() => parseEvents(lineWith({ at: '2026-12-08T23:30:00.000-05:00' }), EVENTS_FILE)).toThrow(
      'carries no UTC time to the millisecond'
    )
  })

  it('refuses a time without its milliseconds, which would sort out of place', () => {
    expect(() => parseEvents(lineWith({ at: '2026-12-08T03:47:30Z' }), EVENTS_FILE)).toThrow('carries no UTC time to the millisecond')
  })

  it('refuses a bare day', () => {
    expect(() => parseEvents(lineWith({ at: '2026-12-08' }), EVENTS_FILE)).toThrow('carries no UTC time to the millisecond')
  })

  it('refuses a time on a day that does not exist', () => {
    expect(() => parseEvents(lineWith({ at: '2026-02-30T03:47:30.934Z' }), EVENTS_FILE)).toThrow(
      'events.ndjson:1 carries no UTC time to the millisecond'
    )
  })

  it('refuses a source it does not know', () => {
    expect(() => parseEvents(lineWith({ source: 'github' }), EVENTS_FILE)).toThrow(
      'first-party ledger: events.ndjson:1 names an unknown source: github'
    )
  })

  it('refuses a record with no source', () => {
    expect(() => parseEvents(lineWith({ source: undefined }), EVENTS_FILE)).toThrow('events.ndjson:1 names an unknown source: undefined')
  })

  it('refuses a kind of evidence it does not know', () => {
    expect(() => parseEvents(lineWith({ evidence: 'estimated' }), EVENTS_FILE)).toThrow(
      'first-party ledger: events.ndjson:1 names an unknown kind of evidence: estimated'
    )
  })

  it('refuses a record with no evidence', () => {
    expect(() => parseEvents(lineWith({ evidence: undefined }), EVENTS_FILE)).toThrow(
      'events.ndjson:1 names an unknown kind of evidence: undefined'
    )
  })

  it('refuses an id listed twice, naming both lines', () => {
    expect(() => parseEvents(serializeEvents([root]) + serializeEvents([root]), EVENTS_FILE)).toThrow(
      `first-party ledger: events.ndjson:2 repeats ${root.id}, already on line 1`
    )
  })

  it('refuses an id listed twice even where the two records differ', () => {
    expect(() => parseEvents(`${lineWith({})}\n\n${lineWith({ at: stored.at, source: 'local' })}\n`, 'f')).toThrow(
      `f:3 repeats ${root.id}, already on line 1`
    )
  })

  it('refuses a record with no packages', () => {
    expect(() => parseEvents(lineWith({ fetches: undefined }), EVENTS_FILE)).toThrow(
      'first-party ledger: events.ndjson:1 names no packages'
    )
  })

  it('refuses a record whose packages are empty', () => {
    expect(() => parseEvents(lineWith({ fetches: {} }), EVENTS_FILE)).toThrow('events.ndjson:1 names no packages')
  })

  it('refuses packages given as a list', () => {
    expect(() => parseEvents(lineWith({ fetches: [['@hyperfrontend/features', 1, 1]] }), EVENTS_FILE)).toThrow(
      'events.ndjson:1 names no packages'
    )
  })

  it('refuses packages given as null', () => {
    expect(() => parseEvents(lineWith({ fetches: null }), EVENTS_FILE)).toThrow('events.ndjson:1 names no packages')
  })

  it('refuses a package with a lone figure', () => {
    expect(() => parseEvents(lineWith({ fetches: { '@hyperfrontend/features': 1 } }), EVENTS_FILE)).toThrow(
      'first-party ledger: events.ndjson:1 carries no count and ceiling for @hyperfrontend/features'
    )
  })

  it('refuses a package with a count and no ceiling', () => {
    expect(() => parseEvents(lineWith({ fetches: { '@hyperfrontend/features': [1] } }), EVENTS_FILE)).toThrow(
      'events.ndjson:1 carries no count and ceiling for @hyperfrontend/features'
    )
  })

  it('refuses a package with a third figure', () => {
    expect(() => parseEvents(lineWith({ fetches: { '@hyperfrontend/features': [1, 1, 1] } }), EVENTS_FILE)).toThrow(
      'events.ndjson:1 carries no count and ceiling for @hyperfrontend/features'
    )
  })

  it('refuses a ceiling below its count', () => {
    expect(() => parseEvents(lineWith({ fetches: { '@hyperfrontend/features': [2, 1] } }), EVENTS_FILE)).toThrow(
      'first-party ledger: events.ndjson:1 carries figures for @hyperfrontend/features that are not a count and a ceiling at least as large'
    )
  })

  it('refuses a negative count', () => {
    expect(() => parseEvents(lineWith({ fetches: { '@hyperfrontend/features': [-1, 1] } }), EVENTS_FILE)).toThrow(
      'events.ndjson:1 carries figures for @hyperfrontend/features'
    )
  })

  it('refuses a count that is not whole', () => {
    expect(() => parseEvents(lineWith({ fetches: { '@hyperfrontend/features': [0.5, 1] } }), EVENTS_FILE)).toThrow(
      'events.ndjson:1 carries figures for @hyperfrontend/features'
    )
  })

  it('refuses a ceiling that is not whole', () => {
    expect(() => parseEvents(lineWith({ fetches: { '@hyperfrontend/features': [1, 1.5] } }), EVENTS_FILE)).toThrow(
      'events.ndjson:1 carries figures for @hyperfrontend/features'
    )
  })

  it('refuses a count written as text', () => {
    expect(() => parseEvents(lineWith({ fetches: { '@hyperfrontend/features': ['1', 1] } }), EVENTS_FILE)).toThrow(
      'events.ndjson:1 carries figures for @hyperfrontend/features'
    )
  })

  it('refuses a ceiling that is missing', () => {
    expect(() => parseEvents(lineWith({ fetches: { '@hyperfrontend/features': [1, null] } }), EVENTS_FILE)).toThrow(
      'events.ndjson:1 carries figures for @hyperfrontend/features'
    )
  })

  it('names the package at fault among sound ones', () => {
    expect(() =>
      parseEvents(lineWith({ fetches: { '@hyperfrontend/features': [1, 1], '@hyperfrontend/logging': [3, 2] } }), EVENTS_FILE)
    ).toThrow('events.ndjson:1 carries figures for @hyperfrontend/logging')
  })
})

describe('parseManifest', () => {
  it('reads the manifest it is given', () => {
    expect(parseManifest(manifestWith({}))).toEqual(manifest)
  })

  it('reads a span of one day', () => {
    const coverage = { ...manifest.coverage, size: [['2026-12-08', '2026-12-08']] }
    expect(parseManifest(manifestWith({ coverage })).coverage.size).toEqual([['2026-12-08', '2026-12-08']])
  })

  it('reads several spans of one source', () => {
    const spans = [
      ['2026-12-08', '2026-12-10'],
      ['2026-12-15', '2026-12-28'],
    ]
    expect(parseManifest(manifestWith({ coverage: { ...manifest.coverage, local: spans } })).coverage.local).toEqual(spans)
  })

  it('refuses text that is not JSON', () => {
    expect(() => parseManifest('nope')).toThrow('first-party ledger: manifest.json is not JSON')
  })

  it('refuses a manifest that is a list', () => {
    expect(() => parseManifest('[]')).toThrow('first-party ledger: manifest.json is not a record')
  })

  it('refuses a manifest that is null', () => {
    expect(() => parseManifest('null')).toThrow('manifest.json is not a record')
  })

  it('refuses a manifest of another schema', () => {
    expect(() => parseManifest(manifestWith({ schema: 2 }))).toThrow('first-party ledger: manifest.json is schema 2, this site reads 1')
  })

  it('refuses a manifest with no schema', () => {
    expect(() => parseManifest(manifestWith({ schema: undefined }))).toThrow('manifest.json is schema undefined, this site reads 1')
  })

  it('refuses a manifest with no collection time', () => {
    expect(() => parseManifest(manifestWith({ collectedAt: undefined }))).toThrow(
      'first-party ledger: manifest.json carries no collection time'
    )
  })

  it('refuses a collection time that cannot be read', () => {
    expect(() => parseManifest(manifestWith({ collectedAt: 'yesterday' }))).toThrow('manifest.json carries no collection time')
  })

  it('refuses a manifest with no coverage', () => {
    expect(() => parseManifest(manifestWith({ coverage: undefined }))).toThrow('first-party ledger: manifest.json carries no coverage')
  })

  it('refuses coverage that is null', () => {
    expect(() => parseManifest(manifestWith({ coverage: null }))).toThrow('manifest.json carries no coverage')
  })

  it('refuses coverage that leaves a source out', () => {
    expect(() => parseManifest(manifestWith({ coverage: { ...manifest.coverage, local: undefined } }))).toThrow(
      'first-party ledger: manifest.json carries no coverage for local'
    )
  })

  it('refuses coverage that is not a list of spans', () => {
    expect(() => parseManifest(manifestWith({ coverage: { ...manifest.coverage, ci: '2026-12-08' } }))).toThrow(
      'manifest.json carries no coverage for ci'
    )
  })

  it('refuses a span that ends before it starts', () => {
    expect(() => parseManifest(manifestWith({ coverage: { ...manifest.coverage, ci: [['2026-12-28', '2026-12-08']] } }))).toThrow(
      'first-party ledger: manifest.json carries a span for ci that is not two days in order'
    )
  })

  it('refuses a span with one end', () => {
    expect(() => parseManifest(manifestWith({ coverage: { ...manifest.coverage, railway: [['2026-12-08']] } }))).toThrow(
      'manifest.json carries a span for railway that is not two days in order'
    )
  })

  it('refuses a span that is not a pair', () => {
    expect(() => parseManifest(manifestWith({ coverage: { ...manifest.coverage, size: ['2026-12-08'] } }))).toThrow(
      'manifest.json carries a span for size that is not two days in order'
    )
  })

  it('refuses a span whose end is not a day', () => {
    expect(() => parseManifest(manifestWith({ coverage: { ...manifest.coverage, local: [['2026-12-08', '2026-12-32']] } }))).toThrow(
      'manifest.json carries a span for local that is not two days in order'
    )
  })

  it('refuses a span whose start is a time', () => {
    expect(() =>
      parseManifest(manifestWith({ coverage: { ...manifest.coverage, ci: [['2026-12-08T00:00:00.000Z', '2026-12-28']] } }))
    ).toThrow('manifest.json carries a span for ci that is not two days in order')
  })
})

describe('joinSpans', () => {
  it('joins a span that starts the day after one ends', () => {
    expect(joinSpans([['2026-12-08', '2026-12-20']], ['2026-12-21', '2026-12-28'])).toEqual([['2026-12-08', '2026-12-28']])
  })

  it('joins two spans that touch across the end of a month', () => {
    expect(joinSpans([['2026-11-10', '2026-11-30']], ['2026-12-01', '2026-12-05'])).toEqual([['2026-11-10', '2026-12-05']])
  })

  it('joins a span that overlaps one held', () => {
    expect(joinSpans([['2026-12-08', '2026-12-20']], ['2026-12-15', '2026-12-28'])).toEqual([['2026-12-08', '2026-12-28']])
  })

  it('joins a span that starts before one held and reaches into it', () => {
    expect(joinSpans([['2026-12-08', '2026-12-20']], ['2026-12-01', '2026-12-08'])).toEqual([['2026-12-01', '2026-12-20']])
  })

  it('keeps the reach of a span that holds the one added', () => {
    expect(joinSpans([['2026-12-01', '2026-12-28']], ['2026-12-10', '2026-12-12'])).toEqual([['2026-12-01', '2026-12-28']])
  })

  it('keeps two spans apart with a day between them', () => {
    expect(joinSpans([['2026-12-08', '2026-12-20']], ['2026-12-22', '2026-12-28'])).toEqual([
      ['2026-12-08', '2026-12-20'],
      ['2026-12-22', '2026-12-28'],
    ])
  })

  it('puts the spans oldest first whatever order they are held in', () => {
    const spans: DaySpan[] = [
      ['2026-12-20', '2026-12-22'],
      ['2026-11-01', '2026-11-05'],
    ]
    expect(joinSpans(spans, ['2026-12-01', '2026-12-03'])).toEqual([
      ['2026-11-01', '2026-11-05'],
      ['2026-12-01', '2026-12-03'],
      ['2026-12-20', '2026-12-22'],
    ])
  })

  it('joins two spans held apart once the days between them are added', () => {
    const spans: DaySpan[] = [
      ['2026-12-20', '2026-12-28'],
      ['2026-12-01', '2026-12-10'],
    ]
    expect(joinSpans(spans, ['2026-12-11', '2026-12-19'])).toEqual([['2026-12-01', '2026-12-28']])
  })

  it('holds the one span added to none', () => {
    expect(joinSpans([], ['2026-12-08', '2026-12-28'])).toEqual([['2026-12-08', '2026-12-28']])
  })

  it('leaves the spans it is given as they were', () => {
    const spans: DaySpan[] = [['2026-12-08', '2026-12-20']]
    joinSpans(spans, ['2026-12-21', '2026-12-28'])
    expect(spans).toEqual([['2026-12-08', '2026-12-20']])
  })
})

describe('extendLedger', () => {
  it('adds an event the ledger does not hold', () => {
    expect(extendLedger(held, collected([stored])).events).toEqual([root, started, stored])
  })

  it('keeps the events oldest first when an older one is collected late', () => {
    const older = { ...stored, at: '2026-12-01T00:00:00.000Z' }
    expect(extendLedger(held, collected([older])).events.map((event) => event.id)).toEqual([stored.id, root.id, started.id])
  })

  it('keeps an event already held exactly as it was first written', () => {
    const revised = {
      ...root,
      evidence: 'observed',
      fetches: { '@hyperfrontend/versioning': [0, 4], '@hyperfrontend/features': [1, 1] },
    } satisfies FirstPartyEvent
    expect(extendLedger(held, collected([revised])).events).toEqual([root, started])
  })

  it('keeps the time of an event already held when the source now gives another', () => {
    const moved = { ...root, at: '2026-12-20T00:00:00.000Z' }
    expect(extendLedger(held, collected([moved])).events).toEqual([root, started])
  })

  it('adds nothing when the same events are collected twice', () => {
    const once = extendLedger(held, collected([root, stored], { ci: ['2026-12-08', '2026-12-30'] }))
    expect(extendLedger(once, collected([root, stored], { ci: ['2026-12-08', '2026-12-30'] }))).toEqual(once)
  })

  it('adds nothing when every collected event is already held', () => {
    expect(extendLedger(held, collected([started, root])).events).toEqual(held.events)
  })

  it('keeps the first of two collected events that share an id', () => {
    const second = { ...stored, fetches: { '@hyperfrontend/logging': [0, 9] } } satisfies FirstPartyEvent
    expect(extendLedger(held, collected([stored, second])).events).toEqual([root, started, stored])
  })

  it('leaves the coverage of a source that did not answer where it was', () => {
    expect(extendLedger(held, collected([], { ci: ['2026-12-29', '2026-12-30'] })).manifest.coverage.railway).toEqual([
      ['2026-07-05', '2026-12-28'],
    ])
  })

  it('joins the days a source was read for onto the days it covers', () => {
    expect(extendLedger(held, collected([], { ci: ['2026-12-29', '2026-12-30'] })).manifest.coverage.ci).toEqual([
      ['2026-12-08', '2026-12-30'],
    ])
  })

  it('keeps a gap between two reads of a source', () => {
    expect(extendLedger(held, collected([], { railway: ['2027-01-05', '2027-01-06'] })).manifest.coverage.railway).toEqual([
      ['2026-07-05', '2026-12-28'],
      ['2027-01-05', '2027-01-06'],
    ])
  })

  it('starts the coverage of a source read for the first time', () => {
    expect(extendLedger(held, collected([], { local: ['2026-12-15', '2026-12-30'] })).manifest.coverage.local).toEqual([
      ['2026-12-15', '2026-12-30'],
    ])
  })

  it('leaves every coverage where it was when no source answered', () => {
    expect(extendLedger(held, collected([stored])).manifest.coverage).toEqual(manifest.coverage)
  })

  it('records when the collection ran', () => {
    expect(extendLedger(held, collected([])).manifest.collectedAt).toBe('2026-12-30T08:00:00.000Z')
  })

  it('leaves the ledger it extends as it was', () => {
    extendLedger(EMPTY_LEDGER, collected([root], { ci: ['2026-12-08', '2026-12-30'] }))
    expect(EMPTY_LEDGER).toEqual({
      events: [],
      manifest: { schema: 1, collectedAt: '1970-01-01T00:00:00.000Z', coverage: { ci: [], railway: [], size: [], local: [] } },
    })
  })
})

describe('the committed ledger', () => {
  let dir = ''

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'first-party-'))
  })

  afterEach(() => {
    rmSync(dir, { recursive: true, force: true })
  })

  it('reads as the empty ledger for a directory that does not exist', () => {
    expect(readLedger(join(dir, 'missing'))).toEqual(EMPTY_LEDGER)
  })

  it('reads as the empty ledger for a directory that holds nothing', () => {
    expect(readLedger(dir)).toEqual(EMPTY_LEDGER)
  })

  it('refuses events that are there without their manifest, which read as empty would be written over', () => {
    writeFileSync(join(dir, EVENTS_FILE), serializeEvents([root]))
    expect(() => readLedger(dir)).toThrow('first-party ledger: manifest.json is missing beside its events')
  })

  it('refuses a manifest that is there without its events', () => {
    commitLedger(dir, held)
    rmSync(join(dir, EVENTS_FILE))
    expect(() => readLedger(dir)).toThrow('first-party ledger: events.ndjson is missing beside its manifest')
  })

  it('reads back the events that were committed, oldest first', () => {
    commitLedger(dir, { events: [started, root], manifest })
    expect(readLedger(dir).events).toEqual([root, started])
  })

  it('reads back the manifest that was committed', () => {
    commitLedger(dir, held)
    expect(readLedger(dir).manifest).toEqual(manifest)
  })

  it('makes the directory it commits to', () => {
    commitLedger(join(dir, 'data', 'first-party'), held)
    expect(readLedger(join(dir, 'data', 'first-party'))).toEqual(held)
  })

  it('keeps the events as the lines serializeEvents writes', () => {
    commitLedger(dir, held)
    expect(readFileSync(join(dir, EVENTS_FILE), 'utf8')).toBe(serializeEvents(held.events))
  })

  it('reports the first write as a change', () => {
    expect(commitLedger(dir, held)).toBe(true)
  })

  it('reports no change when the events are the ones already there', () => {
    commitLedger(dir, held)
    expect(commitLedger(dir, held)).toBe(false)
  })

  it('reports no change when the same events come in another order', () => {
    commitLedger(dir, held)
    expect(commitLedger(dir, { events: [started, root], manifest })).toBe(false)
  })

  it('reports no change when the manifest alone differs', () => {
    commitLedger(dir, held)
    expect(commitLedger(dir, extendLedger(held, collected([], { ci: ['2026-12-29', '2026-12-30'] })))).toBe(false)
  })

  it('writes the manifest even when the events did not change', () => {
    commitLedger(dir, held)
    commitLedger(dir, extendLedger(held, collected([], { ci: ['2026-12-29', '2026-12-30'] })))
    expect(readLedger(dir).manifest.coverage.ci).toEqual([['2026-12-08', '2026-12-30']])
  })

  it('reports a change when an event was added', () => {
    commitLedger(dir, held)
    expect(commitLedger(dir, extendLedger(held, collected([stored])))).toBe(true)
  })

  it('reports no change when a second collection of the same records is committed', () => {
    commitLedger(dir, extendLedger(readLedger(dir), collected([root, started, stored])))
    expect(commitLedger(dir, extendLedger(readLedger(dir), collected([stored, started, root])))).toBe(false)
  })

  it('leaves no staging file behind', () => {
    commitLedger(dir, held)
    expect(readdirSync(dir).sort()).toEqual([EVENTS_FILE, MANIFEST_FILE])
  })

  it('refuses an events file that is corrupt, naming it and the line', () => {
    commitLedger(dir, held)
    writeFileSync(join(dir, EVENTS_FILE), `${serializeEvents([root])}nope\n`)
    expect(() => readLedger(dir)).toThrow('first-party ledger: events.ndjson:2 is not JSON')
  })

  it('refuses a manifest that is corrupt', () => {
    commitLedger(dir, held)
    writeFileSync(join(dir, MANIFEST_FILE), manifestWith({ schema: 2 }))
    expect(() => readLedger(dir)).toThrow('first-party ledger: manifest.json is schema 2, this site reads 1')
  })
})
