import type { DaySpan, Evidence, Fetches, FirstPartyEvent, FirstPartySource, Ledger, LedgerManifest } from './model'
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { isArray } from '@hyperfrontend/immutable-api-utils/built-in-copy/array'
import { createDate, dateParse } from '@hyperfrontend/immutable-api-utils/built-in-copy/date'
import { createError } from '@hyperfrontend/immutable-api-utils/built-in-copy/error'
import { parse, stringify } from '@hyperfrontend/immutable-api-utils/built-in-copy/json'
import { createMap } from '@hyperfrontend/immutable-api-utils/built-in-copy/map'
import { isInteger, isNaN as isNotANumber } from '@hyperfrontend/immutable-api-utils/built-in-copy/number'
import { entries, fromEntries, keys } from '@hyperfrontend/immutable-api-utils/built-in-copy/object'
import { addDays, isDay } from '../npm-downloads/dates'
import { EVENTS_FILE, FIRST_PARTY_SOURCES, LEDGER_SCHEMA, MANIFEST_FILE } from './model'

/** A ledger with nothing in it, for a directory that holds none yet. */
export const EMPTY_LEDGER: Ledger = {
  events: [],
  manifest: { schema: LEDGER_SCHEMA, collectedAt: '1970-01-01T00:00:00.000Z', coverage: { ci: [], railway: [], size: [], local: [] } },
}

/**
 * Says a stored file is not what this site wrote.
 *
 * @param where - The file, and the line where there is one
 * @param problem - What is wrong with it
 * @returns The error to throw
 */
function corrupt(where: string, problem: string): Error {
  return createError(`first-party ledger: ${where} ${problem}`)
}

/**
 * Orders events by time, then by id, so the file reads as a history and diffs as one.
 *
 * @param a - One event
 * @param b - Another
 * @returns Negative when `a` comes first
 */
function byTimeThenId(a: FirstPartyEvent, b: FirstPartyEvent): number {
  if (a.at !== b.at) return a.at < b.at ? -1 : 1
  return a.id < b.id ? -1 : a.id > b.id ? 1 : 0
}

/**
 * The events as the file holds them: one a line, oldest first, packages in name order.
 *
 * @param events - The events to write
 * @returns The file's text
 *
 * @example
 * ```typescript
 * serializeEvents([event]).endsWith('\n') // true
 * ```
 */
export function serializeEvents(events: readonly FirstPartyEvent[]): string {
  return [...events]
    .sort(byTimeThenId)
    .map((event) => {
      const fetches = fromEntries(
        keys(event.fetches)
          .sort()
          .map((name): [string, Fetches] => [name, event.fetches[name]])
      )
      return stringify({ id: event.id, at: event.at, source: event.source, evidence: event.evidence, fetches }) + '\n'
    })
    .join('')
}

/**
 * Reads one event's packages, checking every figure.
 *
 * @param value - What the line carries as its packages
 * @param where - The file and line, for the error
 * @returns The packages
 * @throws {Error} When a package's figures are not a count and a ceiling at least as large
 */
function readFetches(value: unknown, where: string): Record<string, Fetches> {
  if (typeof value !== 'object' || value === null || isArray(value)) throw corrupt(where, 'names no packages')
  const fetches: Record<string, Fetches> = {}
  for (const [name, figures] of entries(value as Record<string, unknown>)) {
    if (!isArray(figures) || figures.length !== 2) throw corrupt(where, `carries no count and ceiling for ${name}`)
    const [count, ceiling] = figures as unknown[]
    if (
      typeof count !== 'number' ||
      typeof ceiling !== 'number' ||
      !isInteger(count) ||
      !isInteger(ceiling) ||
      count < 0 ||
      ceiling < count
    ) {
      throw corrupt(where, `carries figures for ${name} that are not a count and a ceiling at least as large`)
    }
    fetches[name] = [count, ceiling]
  }
  if (keys(fetches).length === 0) throw corrupt(where, 'names no packages')
  return fetches
}

/**
 * Reads the events file.
 *
 * @param text - The file's text
 * @param source - What to call the file in an error
 * @returns The events, in file order
 * @throws {Error} When a line is not an event this site wrote, or repeats an id
 *
 * @example
 * ```typescript
 * parseEvents(serializeEvents(events), 'events.ndjson') // the same events, oldest first
 * ```
 */
export function parseEvents(text: string, source: string): FirstPartyEvent[] {
  const events: FirstPartyEvent[] = []
  const seen = createMap<string, number>()
  const lines = text.split('\n')
  for (let index = 0; index < lines.length; index += 1) {
    if (lines[index].trim() === '') continue
    const where = `${source}:${index + 1}`
    let value: unknown
    try {
      value = parse(lines[index])
    } catch {
      throw corrupt(where, 'is not JSON')
    }
    if (typeof value !== 'object' || value === null || isArray(value)) throw corrupt(where, 'is not a record')
    const { id, at, source: from, evidence, fetches } = value as Record<string, unknown>
    if (typeof id !== 'string' || id === '') throw corrupt(where, 'carries no id')
    // why: the day npm counts a fetch on is read off the front of the time, and the file is ordered by comparing times as text, so one spelling is held to: UTC, to the millisecond
    if (
      typeof at !== 'string' ||
      !isDay(at.slice(0, 10)) ||
      isNotANumber(dateParse(at)) ||
      createDate(dateParse(at)).toISOString() !== at
    ) {
      throw corrupt(where, 'carries no UTC time to the millisecond')
    }
    if (!FIRST_PARTY_SOURCES.includes(from as FirstPartySource)) throw corrupt(where, `names an unknown source: ${String(from)}`)
    if (evidence !== 'observed' && evidence !== 'inferred') throw corrupt(where, `names an unknown kind of evidence: ${String(evidence)}`)
    const earlier = seen.get(id)
    if (earlier !== undefined) throw corrupt(where, `repeats ${id}, already on line ${earlier}`)
    seen.set(id, index + 1)
    events.push({ id, at, source: from as FirstPartySource, evidence: evidence as Evidence, fetches: readFetches(fetches, where) })
  }
  return events
}

/**
 * Reads the manifest.
 *
 * @param text - The file's text
 * @returns When the ledger was last extended, and the days each source covers
 * @throws {Error} When it is not a manifest of the schema this site reads
 *
 * @example
 * ```typescript
 * parseManifest(stringify(manifest)).coverage.ci // [['2026-12-08', '2026-12-28']]
 * ```
 */
export function parseManifest(text: string): LedgerManifest {
  let value: unknown
  try {
    value = parse(text)
  } catch {
    throw corrupt(MANIFEST_FILE, 'is not JSON')
  }
  if (typeof value !== 'object' || value === null || isArray(value)) throw corrupt(MANIFEST_FILE, 'is not a record')
  const { schema, collectedAt, coverage } = value as Record<string, unknown>
  if (schema !== LEDGER_SCHEMA) throw corrupt(MANIFEST_FILE, `is schema ${String(schema)}, this site reads ${LEDGER_SCHEMA}`)
  if (typeof collectedAt !== 'string' || isNotANumber(dateParse(collectedAt))) throw corrupt(MANIFEST_FILE, 'carries no collection time')
  if (typeof coverage !== 'object' || coverage === null) throw corrupt(MANIFEST_FILE, 'carries no coverage')
  const read = (source: FirstPartySource): DaySpan[] => {
    const spans = (coverage as Record<string, unknown>)[source]
    if (!isArray(spans)) throw corrupt(MANIFEST_FILE, `carries no coverage for ${source}`)
    return (spans as unknown[]).map((span) => {
      if (!isArray(span) || span.length !== 2 || !isDay(String(span[0])) || !isDay(String(span[1])) || String(span[0]) > String(span[1])) {
        throw corrupt(MANIFEST_FILE, `carries a span for ${source} that is not two days in order`)
      }
      return [String(span[0]), String(span[1])] as DaySpan
    })
  }
  return {
    schema: LEDGER_SCHEMA,
    collectedAt,
    coverage: { ci: read('ci'), railway: read('railway'), size: read('size'), local: read('local') },
  }
}

/**
 * Reads the ledger a directory holds.
 *
 * @param dir - The directory
 * @returns The ledger, or an empty one for a directory that holds neither of its files
 * @throws {Error} When a stored file is not what this site wrote, or one of the two is there without the other
 *
 * @example
 * ```typescript
 * readLedger('data/first-party').events.length
 * ```
 */
export function readLedger(dir: string): Ledger {
  const eventsPath = join(dir, EVENTS_FILE)
  const manifestPath = join(dir, MANIFEST_FILE)
  if (!existsSync(eventsPath) && !existsSync(manifestPath)) return EMPTY_LEDGER
  // why: one file without the other read as empty would let the next collection write over the history the surviving file holds
  if (!existsSync(eventsPath)) throw corrupt(EVENTS_FILE, 'is missing beside its manifest')
  if (!existsSync(manifestPath)) throw corrupt(MANIFEST_FILE, 'is missing beside its events')
  return { events: parseEvents(readFileSync(eventsPath, 'utf8'), EVENTS_FILE), manifest: parseManifest(readFileSync(manifestPath, 'utf8')) }
}

/**
 * Adds a span of days to the ones a source already covers, joining spans that touch or overlap.
 *
 * @param spans - The spans held, in any order
 * @param added - The span to add
 * @returns The spans, oldest first, with no two touching
 *
 * @example
 * ```typescript
 * joinSpans([['2026-12-08', '2026-12-20']], ['2026-12-21', '2026-12-28']) // [['2026-12-08', '2026-12-28']]
 * ```
 */
export function joinSpans(spans: readonly DaySpan[], added: DaySpan): DaySpan[] {
  const joined: [string, string][] = []
  for (const [from, to] of [...spans, added].sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0))) {
    const last = joined[joined.length - 1]
    if (last !== undefined && from <= addDays(last[1], 1)) last[1] = to > last[1] ? to : last[1]
    else joined.push([from, to])
  }
  return joined
}

/** What one collection adds to the ledger. */
export interface Collected {
  /** The events read from the sources; ones the ledger already holds are left as they are */
  readonly events: readonly FirstPartyEvent[]
  /** The days each source that answered was read in full for; a source that did not answer is absent */
  readonly covered: Readonly<Partial<Record<FirstPartySource, DaySpan>>>
  /** When the collection ran, as an ISO-8601 UTC time */
  readonly at: string
}

/**
 * Extends a ledger with what one collection read.
 *
 * The ledger is append-only. An event it already holds is kept exactly as it
 * was first written, whatever the source says today: a rule that changes
 * later must not rewrite what was attributed under the rule in force, and
 * collecting the same record twice, or after a retry, adds nothing. A source
 * that did not answer leaves its coverage where it was.
 *
 * @param ledger - The ledger held
 * @param collected - What the collection read
 * @returns The extended ledger
 *
 * @example
 * ```typescript
 * extendLedger(ledger, { events, covered: { ci: ['2026-12-08', '2026-12-28'] }, at: '2026-12-28T20:00:00.000Z' })
 * ```
 */
export function extendLedger(ledger: Ledger, collected: Collected): Ledger {
  const byId = createMap(ledger.events.map((event): [string, FirstPartyEvent] => [event.id, event]))
  for (const event of collected.events) if (!byId.has(event.id)) byId.set(event.id, event)
  const coverage = { ...ledger.manifest.coverage }
  for (const source of FIRST_PARTY_SOURCES) {
    const span = collected.covered[source]
    if (span !== undefined) coverage[source] = joinSpans(coverage[source], span)
  }
  return { events: [...byId.values()].sort(byTimeThenId), manifest: { schema: LEDGER_SCHEMA, collectedAt: collected.at, coverage } }
}

/**
 * Writes the ledger, each file through a temporary one so a reader never sees half of it.
 *
 * @param dir - The directory
 * @param ledger - The ledger to write
 * @returns Whether the events changed
 *
 * @example
 * ```typescript
 * commitLedger('data/first-party', extendLedger(readLedger('data/first-party'), collected))
 * ```
 */
export function commitLedger(dir: string, ledger: Ledger): boolean {
  mkdirSync(dir, { recursive: true })
  const eventsPath = join(dir, EVENTS_FILE)
  const contents = serializeEvents(ledger.events)
  const changed = !existsSync(eventsPath) || readFileSync(eventsPath, 'utf8') !== contents
  for (const [path, text] of [
    [eventsPath, contents],
    [join(dir, MANIFEST_FILE), `${stringify(ledger.manifest, null, 2)}\n`],
  ]) {
    writeFileSync(`${path}.tmp`, text)
    renameSync(`${path}.tmp`, path)
  }
  return changed
}
