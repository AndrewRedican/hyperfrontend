'use client'

import type { SegmentedOption } from '@/components/segmented-control'
import type { Granularity } from '@/lib/download-analytics/calendar'
import type { View } from '@/lib/download-analytics/geometry'
import type { DrawnSeries } from '@/lib/download-analytics/model'
import type { DownloadsView, Measure, QuerySource, RangePreset } from '@/lib/download-analytics/view'
import type { DownloadsWire } from '@/lib/download-analytics/wire'
import type { AttributionWire } from '@/lib/first-party/attribution'
import type { ReactNode } from 'react'
import { DocumentShell } from '@/components/document/document-shell'
import { H2 } from '@/components/heading-with-anchor'
import { SegmentedControl } from '@/components/segmented-control'
import { Section } from '@/components/size/size-parts'
import { dayNumber, GRANULARITIES, periodsBetween } from '@/lib/download-analytics/calendar'
import { dayLabel, GRANULARITY_LABELS, GRANULARITY_NOUNS, shortName, spanLabel } from '@/lib/download-analytics/format'
import { clampView } from '@/lib/download-analytics/geometry'
import { trailingTotal } from '@/lib/download-analytics/growth'
import { countedDays, drawSeries, periodsInView, TOTAL_KEY } from '@/lib/download-analytics/model'
import { buildReleases } from '@/lib/download-analytics/releases'
import { bucketize, sumBetween, sumSeries } from '@/lib/download-analytics/series'
import { assignSlots } from '@/lib/download-analytics/slots'
import {
  DEFAULT_VIEW,
  downloadsViewHref,
  RANGE_PRESETS,
  rangeOf,
  readDownloadsView,
  resolveRange,
  viewBounds,
} from '@/lib/download-analytics/view'
import { seriesOf, unpackPublications, unpackSnapshot } from '@/lib/download-analytics/wire'
import { attributeBetween, coveredFrom, coveredThrough, ownByPeriod, ownSeries } from '@/lib/first-party/attribution'
import { readLiveSnapshot } from '@/lib/npm-downloads/live'
import { STATISTICS_ORIGIN } from '@/lib/site'
import { useSearchParams } from 'next/navigation'
import { Suspense, useEffect, useMemo, useRef, useState } from 'react'
import { createError } from '@hyperfrontend/immutable-api-utils/built-in-copy/error'
import { createMap } from '@hyperfrontend/immutable-api-utils/built-in-copy/map'
import { round } from '@hyperfrontend/immutable-api-utils/built-in-copy/math'
import { clearTimeout, setTimeout } from '@hyperfrontend/immutable-api-utils/built-in-copy/timers'
import { AttributionPanel } from './attribution-panel'
import { ChartLegend } from './chart-legend'
import { DataPanel } from './data-panel'
import { DownloadsActions } from './downloads-actions'
import { DownloadsGlance } from './downloads-glance'
import { GrowthPanel } from './growth-panel'
import { PackagePicker } from './package-picker'
import { RANK_WINDOW, RankingPanel } from './ranking-panel'
import { ReleasesPanel } from './releases-panel'
import { TimeChart } from './time-chart'

/** Props for {@link DownloadsExplorer}. */
export interface DownloadsExplorerProps {
  /** Everything the page was built with */
  wire: DownloadsWire
  /** What is on record as fetched by our own infrastructure, or null when there is no ledger */
  attribution: AttributionWire | null
  /** The page's breadcrumb and title, drawn above the explorer inside the same document */
  children: ReactNode
}

/** Props for {@link Explorer}. */
interface ExplorerProps extends DownloadsExplorerProps {
  /** The link's query, which holds the view */
  query: QuerySource
}

/** The page's sections, in order, as its index lists them. */
const SECTIONS = [
  { title: 'Over time', anchor: 'over-time', level: 2 },
  { title: 'Growth', anchor: 'growth', level: 2 },
  { title: 'Packages', anchor: 'packages', level: 2 },
  { title: 'Releases', anchor: 'releases', level: 2 },
  { title: 'Data', anchor: 'data', level: 2 },
]

/** The classes every section heading takes. */
const HEADING = 'size-section__heading'

/** How long after a gesture's last move the view is written into the link. */
const SETTLE_MS = 250

/** A query that holds nothing, for the page as it is built. */
const NO_QUERY: QuerySource = { get: () => null }

/** The choices of the measure control. */
const MEASURES: readonly SegmentedOption<Measure>[] = [
  { value: 'period', label: 'Per period' },
  { value: 'cumulative', label: 'Cumulative' },
]

/** The choices of the granularity control. */
const FOLDS = GRANULARITIES.map((value) => ({ value, label: GRANULARITY_LABELS[value] }))

/** The range control's value while the view is a span no preset names. */
const CUSTOM = 'custom'

/**
 * Asks the statistics service for its download history.
 *
 * @param since - The first day wanted, or null for the whole history
 * @param signal - Aborts the request when the page is left
 * @returns The parsed body of a 200
 * @throws {Error} When the service answered anything else; a failed request rejects by itself
 */
async function askService(since: string | null, signal: AbortSignal): Promise<unknown> {
  const response = await fetch(`${STATISTICS_ORIGIN}/v1/downloads${since === null ? '' : `?since=${since}`}`, { signal })
  if (response.status !== 200) throw createError(`the statistics service answered ${response.status}`)
  return response.json()
}

/**
 * The explorer, drawn from one query.
 * @param props - See {@link ExplorerProps}.
 * @param props.wire - Everything the page was built with
 * @param props.attribution - What is on record as fetched by our own infrastructure
 * @param props.children - The page's breadcrumb and title
 * @param props.query - The link's query
 * @returns The page below its title.
 */
function Explorer({ wire, attribution, children, query }: ExplorerProps) {
  const built = useMemo(() => unpackSnapshot(wire), [wire])
  const [snapshot, setSnapshot] = useState(built)
  const [gesture, setGesture] = useState<View | null>(null)
  const [pinned, setPinned] = useState<string | null>(null)
  const [pointed, setPointed] = useState<string | null>(null)
  const settle = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  const held = useRef<Map<string, number | null>>(createMap())

  useEffect(() => {
    const controller = new AbortController()
    readLiveSnapshot(built, (since) => askService(since, controller.signal)).then(
      (live) => {
        if (!controller.signal.aborted) setSnapshot(live)
      },
      // why: every way this can fail has the same answer, the built figures are already on the page and stay there, so nothing is shown and nothing is logged
      () => undefined
    )
    return () => controller.abort()
  }, [built])
  useEffect(() => () => clearTimeout(settle.current), [])

  const daily = useMemo(() => seriesOf(snapshot), [snapshot])
  const names = useMemo(() => daily.map((series) => series.name), [daily])
  // why: the view is the page's own state and the link is its record. Read back from the link on every change it would lag a press behind, and two quick presses would each start from the same stale view
  const linked = downloadsViewHref('', readDownloadsView(query, names))
  const [view, setView] = useState(() => readDownloadsView(query, names))
  const written = useRef(linked)
  useEffect(() => {
    if (linked === written.current) return
    written.current = linked
    setView(readDownloadsView(query, names))
    setGesture(null)
  }, [linked, query, names])
  const chosenKey = view.packages.join(',')
  const horizon = useMemo(
    () => ({ frontier: dayNumber(snapshot.frontier), revalidationDays: wire.revalidationDays }),
    [snapshot.frontier, wire.revalidationDays]
  )

  const allReleases = useMemo(() => {
    const { publications, notes } = unpackPublications(wire)
    return buildReleases(publications, (name, version) => notes.get(`${name}@${version}`) ?? null)
  }, [wire])
  const changelogs = useMemo(() => createMap(wire.packages.map((entry): [string, string | null] => [entry.name, entry.changelog])), [wire])
  const docs = useMemo(() => createMap(wire.packages.map((entry): [string, string | null] => [entry.name, entry.docs])), [wire])

  const slots = useMemo(() => assignSlots(chosenKey === '' ? [] : chosenKey.split(','), held.current), [chosenKey])
  useEffect(() => {
    held.current = slots
  }, [slots])

  const listed = useMemo(
    () =>
      daily
        .map((series) => ({ name: series.name, recent: trailingTotal(series, horizon.frontier, RANK_WINDOW) }))
        .sort((a, b) => b.recent - a.recent),
    [daily, horizon.frontier]
  )
  const scoped = useMemo(
    () => (chosenKey === '' ? daily : daily.filter((series) => chosenKey.split(',').includes(series.name))),
    [daily, chosenKey]
  )
  const sum = useMemo(() => (scoped.length === 1 ? scoped[0] : sumSeries(TOTAL_KEY, scoped)), [scoped])
  const total = useMemo(() => sumSeries(TOTAL_KEY, daily), [daily])
  const releases = useMemo(
    () => (chosenKey === '' ? allReleases : allReleases.filter((release) => chosenKey.split(',').includes(release.package))),
    [allReleases, chosenKey]
  )

  const bounds = useMemo(() => viewBounds(sum.start, horizon.frontier, view.granularity), [sum.start, horizon.frontier, view.granularity])
  const periods = useMemo(() => periodsBetween(bounds.from, bounds.to, view.granularity), [bounds, view.granularity])
  // why: the days in view are kept by what the range says, not by the object that says it, so a custom range written again with the same two days leaves them as they were
  const rangePreset = typeof view.range === 'string' ? view.range : null
  const rangeFrom = typeof view.range === 'string' ? null : view.range.from
  const rangeTo = typeof view.range === 'string' ? null : view.range.to
  const resolved = useMemo(
    () =>
      resolveRange(rangeFrom === null || rangeTo === null ? (rangePreset ?? DEFAULT_VIEW.range) : { from: rangeFrom, to: rangeTo }, bounds),
    [rangePreset, rangeFrom, rangeTo, bounds]
  )
  const days = gesture === null ? resolved : clampView(gesture, bounds)

  const several = view.packages.length > 1
  const scopeLabel =
    view.packages.length === 0 ? 'All packages' : several ? `${view.packages.length} packages` : shortName(view.packages[0])
  const drawn: DrawnSeries[] = useMemo(() => {
    if (!several) {
      const slot = chosenKey === '' ? null : (slots.get(chosenKey) ?? null)
      return [drawSeries(sum, chosenKey === '' ? 'All packages' : shortName(chosenKey), slot, periods, view.granularity, horizon)]
    }
    return chosenKey
      .split(',')
      .flatMap((name) => daily.filter((series) => series.name === name))
      .map((series) => drawSeries(series, shortName(series.name), slots.get(series.name) ?? null, periods, view.granularity, horizon))
  }, [several, chosenKey, slots, sum, daily, periods, view.granularity, horizon])
  const weeks = useMemo(() => {
    const whole = viewBounds(sum.start, horizon.frontier, 'week')
    const spans = periodsBetween(whole.from, whole.to, 'week')
    return { periods: spans, buckets: bucketize(sum, spans, horizon) }
  }, [sum, horizon])

  const write = (next: DownloadsView): void => {
    written.current = downloadsViewHref('', next)
    setView(next)
    window.history.replaceState(null, '', downloadsViewHref(window.location.pathname, next))
  }
  const change = (part: Partial<DownloadsView>): void => {
    clearTimeout(settle.current)
    // why: a view moved by hand outlives every change but one to the range itself, so it is written with the change instead of being dropped by it
    const range = part.range ?? (gesture === null ? view.range : rangeOf({ from: round(days.from), to: round(days.to) }, bounds))
    if (part.range !== undefined || part.granularity !== undefined || part.packages !== undefined) setGesture(null)
    if (part.packages !== undefined) setPinned(null)
    write({ ...view, ...part, range })
  }
  const onView = (next: View): void => {
    setGesture(next)
    clearTimeout(settle.current)
    settle.current = setTimeout(() => {
      const range = rangeOf({ from: round(next.from), to: round(next.to) }, bounds)
      write({ ...view, range })
      // why: a view that landed on a preset is the preset from here on, so the range control lights up and the next change of fold keeps it
      if (typeof range === 'string') setGesture(null)
    }, SETTLE_MS)
  }
  const onReset = (): void => change({ range: DEFAULT_VIEW.range })

  const [first, end] = periodsInView(periods, days)
  const [from, to] = countedDays(days, horizon)
  const cumulative = view.measure === 'cumulative'
  const figures = useMemo(
    () =>
      createMap(drawn.map((entry): [string, number] => [entry.key, sumBetween(entry.daily, cumulative ? entry.daily.start : from, to)])),
    [drawn, cumulative, from, to]
  )
  const covered = useMemo(() => (attribution === null ? null : coveredFrom(attribution.coverage)), [attribution])
  const through = useMemo(() => (attribution === null ? null : coveredThrough(attribution.coverage)), [attribution])
  const own = useMemo(
    () => (attribution === null || !view.firstParty ? null : ownSeries(attribution, scoped)),
    [attribution, view.firstParty, scoped]
  )
  const ownPeriods = useMemo(
    () => (view.firstParty && attribution !== null ? ownByPeriod(own, covered, periods, through) : undefined),
    [view.firstParty, attribution, own, covered, periods, through]
  )
  const preset = gesture === null && typeof view.range === 'string' ? view.range : CUSTOM
  const ranges: SegmentedOption<RangePreset | typeof CUSTOM>[] = RANGE_PRESETS.map(({ value, label }) => ({ value, label }))
  if (preset === CUSTOM) ranges.push({ value: CUSTOM, label: 'Custom' })
  const noun = GRANULARITY_NOUNS[view.granularity]
  const isolated = several ? (pointed ?? pinned) : null
  const title = `${cumulative ? 'Running total of downloads' : `Downloads per ${noun}`}, ${scopeLabel.toLowerCase() === scopeLabel ? scopeLabel : scopeLabel.replace(/^All/, 'all')}`

  return (
    <DocumentShell sections={SECTIONS} actions={<DownloadsActions />}>
      {children}
      <div className="dl-explorer">
        <p className="dl-lead">
          npm downloads of every published HyperFrontend package, counted through {dayLabel(horizon.frontier)}. A download is one fetch of a
          package from the registry, by anything: not a user, and not an installation.
        </p>

        <div className="size-toolbar dl-toolbar">
          <div className="size-toolbar__group">
            <span className="size-toolbar__label">Packages</span>
            <PackagePicker packages={listed} chosen={view.packages} slots={slots} onChange={(packages) => change({ packages })} />
          </div>
        </div>

        <DownloadsGlance series={sum} weeks={weeks.buckets} periods={weeks.periods} horizon={horizon} packages={scoped.length} />

        <Section
          heading={
            <H2 id="over-time" className={HEADING}>
              Over time
            </H2>
          }
        >
          <div className="dl-controls">
            <SegmentedControl
              label="Range"
              options={ranges}
              value={preset}
              onChange={(value) => (value === CUSTOM ? undefined : change({ range: value }))}
            />
            <SegmentedControl
              label="Each bar or point is one"
              options={FOLDS}
              value={view.granularity}
              onChange={(granularity: Granularity) => change({ granularity })}
            />
            <SegmentedControl label="Measure" options={MEASURES} value={view.measure} onChange={(measure) => change({ measure })} />
            <div className="dl-layers">
              <label className="dl-layer">
                <input type="checkbox" checked={view.releases} onChange={(event) => change({ releases: event.target.checked })} />
                Releases
              </label>
              {attribution === null || covered === null ? null : (
                <label className="dl-layer">
                  <input type="checkbox" checked={view.firstParty} onChange={(event) => change({ firstParty: event.target.checked })} />
                  Our own fetches
                </label>
              )}
              {cumulative || view.granularity === 'quarter' ? null : (
                <label className="dl-layer">
                  <input type="checkbox" checked={view.average} onChange={(event) => change({ average: event.target.checked })} />
                  Trailing average
                </label>
              )}
            </div>
          </div>

          <div className="dl-chart-head">
            <p className="dl-chart-head__title">
              <strong>{cumulative ? 'Running total' : `Downloads per ${noun}`}</strong>
              <span>
                {scopeLabel}
                {scoped.length > 1 && !several ? ', summed' : ''} ·{' '}
                {spanLabel(round(days.from), round(days.to) > horizon.frontier ? horizon.frontier : round(days.to))}
              </span>
            </p>
            {preset === CUSTOM ? (
              <button type="button" className="size-fold dl-reset" onClick={onReset}>
                Reset zoom
              </button>
            ) : null}
          </div>
          {several ? (
            <ChartLegend
              series={drawn.filter((entry) => entry.slot !== null)}
              rest={drawn.filter((entry) => entry.slot === null).length}
              figures={figures}
              pinned={pinned}
              onPin={setPinned}
              onPoint={setPointed}
            />
          ) : null}

          <TimeChart
            series={drawn}
            overview={sum}
            periods={periods}
            granularity={view.granularity}
            measure={view.measure}
            view={days}
            bounds={bounds}
            horizon={horizon}
            onView={onView}
            onReset={onReset}
            average={view.average && !cumulative}
            releases={view.releases ? releases : []}
            changelogs={changelogs}
            isolated={isolated}
            rescale={pinned !== null && several}
            label={title}
            own={ownPeriods}
            ownFrom={covered}
          />
          <p className="dl-hint">
            Drag across the chart to zoom to a span, or hold Ctrl or ⌘ and scroll. Drag the strip underneath to move through the history.
            {cumulative
              ? null
              : ' Hatched bars and dashed lines are periods not counted in full; the tinted days may still be revised by npm.'}
          </p>
          {attribution === null || !view.firstParty ? null : (
            <AttributionPanel figures={attributeBetween(sum, own, covered, from, to, through)} wire={attribution} scope={scopeLabel} />
          )}
        </Section>

        <Section
          heading={
            <H2 id="growth" className={HEADING}>
              Growth
            </H2>
          }
          aside={<span className="size-section__count">{scopeLabel}</span>}
        >
          <GrowthPanel series={sum} horizon={horizon} />
        </Section>

        <Section
          heading={
            <H2 id="packages" className={HEADING}>
              Packages
            </H2>
          }
          aside={<span className="size-section__count">{daily.length}</span>}
        >
          <RankingPanel
            packages={daily}
            horizon={horizon}
            order={view.rank}
            onOrder={(rank) => change({ rank })}
            slots={slots}
            docs={docs}
            onFocus={(name) => {
              change({ packages: [name] })
              document.getElementById('over-time')?.scrollIntoView({ block: 'start', behavior: 'smooth' })
            }}
          />
        </Section>

        <Section
          heading={
            <H2 id="releases" className={HEADING}>
              Releases
            </H2>
          }
          aside={<span className="size-section__count">{scopeLabel}</span>}
        >
          <ReleasesPanel series={sum} releases={releases} view={days} horizon={horizon} changelogs={changelogs} />
        </Section>

        <Section
          heading={
            <H2 id="data" className={HEADING}>
              Data
            </H2>
          }
        >
          <DataPanel series={drawn} periods={periods} first={first} end={end} granularity={view.granularity} measure={view.measure}>
            <p className="dl-note dl-data__sources">
              {total.counts.length === 0 ? null : `${daily.length} packages, daily counts from ${dayLabel(total.start)}. `}
              Counts are npm&apos;s own and are not adjusted for packages that depend on one another. How they are collected, checked and
              corrected, and what they cannot tell you, is in the <a href="/docs/downloads.md">Markdown version of this page</a>.
            </p>
          </DataPanel>
        </Section>
      </div>
    </DocumentShell>
  )
}

/**
 * The explorer under the link it was opened with.
 * @param props - See {@link DownloadsExplorerProps}.
 * @returns The explorer.
 */
function Routed(props: DownloadsExplorerProps) {
  return <Explorer {...props} query={useSearchParams()} />
}

/**
 * The downloads page below its title: what was downloaded, how that is changing, how the packages stand, and what was released when.
 *
 * One control scopes the whole page to the ecosystem, one package or several,
 * and every figure and chart under it follows. The view lives in the link:
 * the packages, the measure, the fold, the range, the ranking order and the
 * layers drawn, so a link to this page opens on the chart it was copied from.
 *
 * The first render uses the history the page was built with. Once mounted it
 * asks the statistics service for the days counted since, and for the recent
 * days npm may still revise, and redraws everything from the answer. When the
 * service cannot be reached the built figures stay.
 * @param props - See {@link DownloadsExplorerProps}.
 * @param props.wire - Everything the page was built with
 * @param props.attribution - What is on record as fetched by our own infrastructure
 * @param props.children - The page's breadcrumb and title
 * @returns The explorer.
 * @example
 * ```tsx
 * <DownloadsExplorer wire={wire} attribution={attribution}>
 *   <H1>Downloads</H1>
 * </DownloadsExplorer>
 * ```
 */
export function DownloadsExplorer(props: DownloadsExplorerProps) {
  return (
    // why: the view lives in the query string, and useSearchParams needs a boundary to stream past during the static build; the page as built is the default view, so that is what the boundary shows until the link is read
    <Suspense fallback={<Explorer {...props} query={NO_QUERY} />}>
      <Routed {...props} />
    </Suspense>
  )
}
