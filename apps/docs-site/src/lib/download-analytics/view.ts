import type { Day } from '../npm-downloads/dates'
import type { DayNumber, Granularity } from './calendar'
import type { View } from './geometry'
import type { RankMeasure } from './ranking'
import { createURLSearchParams } from '@hyperfrontend/immutable-api-utils/built-in-copy/url'
import { DOWNLOADS_PACKAGE_PARAM } from '../downloads-route'
import { isDay } from '../npm-downloads/dates'
import { dayNumber, dayOf, GRANULARITIES, periodEnd, periodStart } from './calendar'

/** Whether a chart shows what each period held or the running total at its end. */
export type Measure = 'period' | 'cumulative'

/** A span of history named by its length, ending on the newest day counted. */
export type RangePreset = '3m' | '6m' | '1y' | 'all'

/** One preset as the range control offers it. */
export interface RangePresetChoice {
  /** The preset choosing it sets */
  value: RangePreset
  /** What the control calls it */
  label: string
  /** How many days it reaches back, or null for the whole history */
  days: number | null
}

/** Every preset, shortest first, with what its control calls it and how many days it reaches back. */
export const RANGE_PRESETS: readonly RangePresetChoice[] = [
  { value: '3m', label: '3M', days: 91 },
  { value: '6m', label: '6M', days: 182 },
  { value: '1y', label: '1Y', days: 365 },
  { value: 'all', label: 'All', days: null },
]

/** A span of history named by its two ends, as a zoom or a drag leaves it. */
export interface CustomRange {
  /** The first day in view */
  readonly from: Day
  /** The last day in view */
  readonly to: Day
}

/** What the packages table is ordered by. */
export type RankOrder = RankMeasure | 'growth'

/**
 * Everything about the downloads page a link can carry.
 *
 * The page as it first loads is the view of every default, and a link to it
 * carries nothing, so the default view has one address.
 */
export interface DownloadsView {
  /** The packages drawn as series of their own, in the order chosen; none draws the ecosystem as one */
  readonly packages: readonly string[]
  /** Per period or cumulative */
  readonly measure: Measure
  /** How days are folded */
  readonly granularity: Granularity
  /** The span of history in view */
  readonly range: RangePreset | CustomRange
  /** What the packages are ranked by */
  readonly rank: RankOrder
  /** Whether release marks are drawn */
  readonly releases: boolean
  /** Whether the trailing average is drawn */
  readonly average: boolean
  /** Whether the first-party estimate is drawn */
  readonly firstParty: boolean
}

/** The view of a link that names nothing. */
export const DEFAULT_VIEW: DownloadsView = {
  packages: [],
  measure: 'period',
  granularity: 'week',
  range: '1y',
  rank: 'recent',
  releases: true,
  average: false,
  firstParty: false,
}

/** Anything that answers `get(name)` for a query parameter. */
export interface QuerySource {
  /**
   * Reads one query parameter.
   *
   * @param name - The parameter's name
   * @returns Its value, or null when absent
   */
  get(name: string): string | null
}

/** The query parameters beside the package one, which the page has carried since before this view existed. */
const PARAMS = {
  measure: 'view',
  granularity: 'per',
  range: 'range',
  from: 'from',
  to: 'to',
  rank: 'rank',
  releases: 'releases',
  average: 'average',
  firstParty: 'first-party',
} as const

/**
 * Reads the view a link asks for.
 *
 * Anything a link names that the page does not know is ignored rather than
 * trusted: an unknown package, a granularity of no such name, a range whose
 * ends are not days in order. Each falls back to its default by itself, so one
 * stale parameter does not cost the rest of the link.
 *
 * @param params - The query parameters of the address
 * @param known - The packages the page can draw
 * @returns Every setting the link names, and the default for each it does not
 *
 * @example
 * ```typescript
 * readDownloadsView(createURLSearchParams('package=%40hyperfrontend%2Ffeatures&per=month'), ['@hyperfrontend/features'])
 * // { ...DEFAULT_VIEW, packages: ['@hyperfrontend/features'], granularity: 'month' }
 * ```
 */
export function readDownloadsView(params: QuerySource, known: readonly string[]): DownloadsView {
  const named = (params.get(DOWNLOADS_PACKAGE_PARAM) ?? '').split(',')
  const packages = named.filter((name, index) => known.includes(name) && named.indexOf(name) === index)
  const granularity = GRANULARITIES.find((value) => value === params.get(PARAMS.granularity)) ?? DEFAULT_VIEW.granularity
  const from = params.get(PARAMS.from)
  const to = params.get(PARAMS.to)
  const preset = RANGE_PRESETS.find((entry) => entry.value === params.get(PARAMS.range))?.value ?? DEFAULT_VIEW.range
  const rank = params.get(PARAMS.rank)
  return {
    packages,
    measure: params.get(PARAMS.measure) === 'cumulative' ? 'cumulative' : 'period',
    granularity,
    range: from !== null && to !== null && isDay(from) && isDay(to) && from <= to ? { from, to } : preset,
    rank: rank === 'total' || rank === 'growth' ? rank : DEFAULT_VIEW.rank,
    releases: params.get(PARAMS.releases) !== 'off',
    average: params.get(PARAMS.average) === 'on',
    firstParty: params.get(PARAMS.firstParty) === 'on',
  }
}

/**
 * The address of a view of the downloads page.
 *
 * @param pathname - The page's path
 * @param view - The settings the address is to carry
 * @returns The path, with a query string naming only what differs from the default view
 *
 * @example
 * ```typescript
 * downloadsViewHref('/docs/downloads/', { ...DEFAULT_VIEW, measure: 'cumulative' }) // '/docs/downloads/?view=cumulative'
 * ```
 */
export function downloadsViewHref(pathname: string, view: DownloadsView): string {
  const query = createURLSearchParams()
  if (view.packages.length > 0) query.set(DOWNLOADS_PACKAGE_PARAM, view.packages.join(','))
  if (view.measure !== DEFAULT_VIEW.measure) query.set(PARAMS.measure, view.measure)
  if (view.granularity !== DEFAULT_VIEW.granularity) query.set(PARAMS.granularity, view.granularity)
  if (typeof view.range !== 'string') {
    query.set(PARAMS.from, view.range.from)
    query.set(PARAMS.to, view.range.to)
  } else if (view.range !== DEFAULT_VIEW.range) query.set(PARAMS.range, view.range)
  if (view.rank !== DEFAULT_VIEW.rank) query.set(PARAMS.rank, view.rank)
  if (!view.releases) query.set(PARAMS.releases, 'off')
  if (view.average) query.set(PARAMS.average, 'on')
  if (view.firstParty) query.set(PARAMS.firstParty, 'on')
  // why: a scoped name's @, / and the comma between names are legal in a query as they stand, and a link that reads `package=@hyperfrontend/forge` is one a person can check and edit
  const text = query.toString().replace(/%40/g, '@').replace(/%2F/g, '/').replace(/%2C/g, ',')
  return text === '' ? pathname : `${pathname}?${text}`
}

/**
 * The days a chart may show at a granularity: the whole history, widened to whole periods.
 *
 * The period still filling reaches past the newest day counted, and the chart
 * draws it at its full width so a part of a week is seen as a part.
 *
 * @param origin - The first day any package was observed
 * @param frontier - The newest day npm has finished counting
 * @param granularity - How days are folded
 * @returns The first and the last day a view may show
 *
 * @example
 * ```typescript
 * viewBounds(dayNumber('2026-02-15'), dayNumber('2026-12-27'), 'month')
 * // { from: dayNumber('2026-02-01'), to: dayNumber('2026-12-31') }
 * ```
 */
export function viewBounds(origin: DayNumber, frontier: DayNumber, granularity: Granularity): View {
  return { from: periodStart(origin, granularity), to: periodEnd(periodStart(frontier, granularity), granularity) }
}

/**
 * The days a range shows.
 *
 * A preset reaches back from the end of the bounds, and one longer than the
 * history shows all of it. A custom range is held inside the bounds.
 *
 * @param range - The range asked for
 * @param bounds - The first and the last day a view may show
 * @returns The days in view
 *
 * @example
 * ```typescript
 * resolveRange('3m', { from: 0, to: 400 }) // { from: 310, to: 400 }
 * ```
 */
export function resolveRange(range: RangePreset | CustomRange, bounds: View): View {
  if (typeof range !== 'string') {
    const from = dayNumber(range.from)
    const to = dayNumber(range.to)
    return {
      from: from < bounds.from ? bounds.from : from > bounds.to ? bounds.to : from,
      to: to > bounds.to ? bounds.to : to < bounds.from ? bounds.from : to,
    }
  }
  const days = RANGE_PRESETS.find((entry) => entry.value === range)?.days ?? null
  return { from: days === null || bounds.to - days + 1 < bounds.from ? bounds.from : bounds.to - days + 1, to: bounds.to }
}

/**
 * The range a view amounts to, for the link: a preset where it matches one, its two days otherwise.
 *
 * @param view - The days in view
 * @param bounds - The first and the last day a view may show
 * @returns The preset that shows exactly these days, or the days themselves
 *
 * @example
 * ```typescript
 * rangeOf({ from: 0, to: 400 }, { from: 0, to: 400 }) // 'all'
 * ```
 */
export function rangeOf(view: View, bounds: View): RangePreset | CustomRange {
  // why: the longest preset is tried first, so a history shorter than a year is named `1y`, the default, and its link carries no range
  for (const preset of ['1y', 'all', '6m', '3m'] as const) {
    const resolved = resolveRange(preset, bounds)
    if (resolved.from === view.from && resolved.to === view.to) return preset
  }
  return { from: dayOf(view.from), to: dayOf(view.to) }
}
