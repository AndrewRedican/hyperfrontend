import type { Change } from './growth'
import type { DailySeries, Horizon } from './series'
import type { DownloadsWire } from './wire'
import { createSet } from '@hyperfrontend/immutable-api-utils/built-in-copy/set'
import { dayNumber, periodsBetween } from './calendar'
import { basisWords, changeLabel, dayLabel, formatCount, formatMean, formatShare, OVER_LABELS, periodLabel } from './format'
import { latestChange, MIN_GROWTH_BASELINE, trailingChange, trailingTotal } from './growth'
import { concentration, rank } from './ranking'
import { AROUND_DAYS, BEFORE_DAYS, buildReleases, LATER_DAYS, releaseDayShare } from './releases'
import { bucketize, sumBetween, sumSeries } from './series'
import { viewBounds } from './view'
import { seriesOf, unpackPublications, unpackSnapshot } from './wire'

/** The addresses the written page points a reader at. */
export interface DownloadsLinks {
  /** The site's origin, without a trailing slash */
  readonly site: string
  /** The page's route on the site */
  readonly route: string
  /** The committed daily download records */
  readonly dataset: string
  /** The committed publication history */
  readonly releases: string
  /** The collector's source */
  readonly collector: string
  /** The statistics service's origin */
  readonly service: string
}

/** The write-up this approach owes most of its pitfalls to. */
const TANSTACK_ARTICLE_URL = 'https://tanstack.com/blog/npm-stats-the-right-way'

/**
 * One table row.
 *
 * @param cells - What each column holds, left to right
 * @returns The cells joined as one Markdown table line
 */
function row(cells: readonly (string | number)[]): string {
  return `| ${cells.join(' | ')} |`
}

/**
 * A table.
 *
 * @param head - The column names
 * @param rows - The body, one array of cells a line
 * @param numeric - How many trailing columns hold figures, and are set to the right
 * @returns The table's lines
 */
function table(head: readonly string[], rows: readonly (readonly (string | number)[])[], numeric: number): string[] {
  return [row(head), row(head.map((_, index) => (index >= head.length - numeric ? '---:' : '---'))), ...rows.map(row)]
}

/**
 * A change with the reason it carries no percentage, where it carries none.
 *
 * @param change - A figure set against the one before it
 * @returns `+25%`, or `+8 (too few before to state a percentage)`
 */
function changeWords(change: Change): string {
  const why = basisWords(change)
  return why === null ? changeLabel(change) : `${changeLabel(change)} (${why})`
}

/**
 * The method, the limits, the sources and the thanks: everything the page
 * itself leaves out so that it can be read at a glance.
 *
 * @param links - The addresses to point at
 * @param revalidationDays - How many trailing days npm may still revise
 * @returns The sections' lines
 */
function methodology(links: DownloadsLinks, revalidationDays: number): string[] {
  return [
    '## How these numbers are calculated',
    '',
    "Every figure is a sum of daily download counts from npm's public download statistics, the same counts npm shows on a package's own page. History is collected one day at a time rather than as a single all-time total, because npm answers a request spanning more than eighteen months by quietly returning only the most recent eighteen; long histories are fetched in bounded ranges instead, and every answer is checked against the package and the days it was asked for before anything is kept.",
    '',
    `The daily records are committed to the repository, one file per package, and the site is built from those files. A small service collects npm's counts on a schedule and holds the full history. It reads every history again, whole, whenever npm counts a new day, because npm reports a day it has not processed yet as zero and fills it in later, sometimes more than a week later. When the page opens it asks that service for the days counted since the page was built, and for the most recent ${revalidationDays} days because the latest counts are the ones that settle most often. The service states each package's total with its answer, and when a package still adds up to something else, an older day has been corrected and the page asks for the whole history once. When the service cannot be reached, the page shows the figures it was built with. The production build takes the whole history from the same service before it renders.`,
    '',
    "A package's total is the sum of its stored days, and the ecosystem total is the sum of every published package's total. Weeks start on Monday; months and quarters are calendar ones; every boundary is a UTC day, as npm counts them. The folds are for reading; the stored records stay daily.",
    '',
    '### Periods, growth and rank',
    '',
    `- A period is compared only when every one of its days has been counted. The period in progress is shown as what it is, so far, and is never set against a whole one. The most recent ${revalidationDays} days are marked as ones npm may still revise.`,
    '- Growth is the latest whole week, month or quarter against the one before it. The 30-day and 7-day figures compare a trailing span with the equal span before it.',
    `- A percentage is stated only where the earlier figure is at least ${MIN_GROWTH_BASELINE} downloads. Below that, and from zero, the change is given as a count, because a percentage of almost nothing describes nothing.`,
    '- A package is ranked from its first counted day. Rank by the last 30 days and rank by all downloads are separate orders; rank by growth orders the percentages and lists packages without one after the rest.',
    '- A trailing average is drawn only where every period in its window is whole.',
    '',
    '### Releases',
    '',
    `A version's publication time is npm's, from the registry, and is kept in the [publication history](${links.releases}). A changelog is dated when its version is cut, which can be a day or two before it is published, so the changelog supplies what a version changed and never when. The page sets each release day beside mean daily downloads over the ${BEFORE_DAYS} days before, the ${AROUND_DAYS} days from the release, and the ${LATER_DAYS} days after those, and counts later releases that fall inside that window.`,
    '',
    '## What the numbers cannot tell you',
    '',
    '- A download is one fetch of a package tarball from the registry. Build machines, mirrors, security scanners and caches that expired all count, and one person can account for many. It is not a number of users, of installations, or of projects that depend on a package.',
    '- Totals are not adjusted for packages that depend on one another: a package installed because another one needs it is counted for both.',
    "- Our own builds, tests and deployments fetch these packages from the registry too, and npm's counts include them.",
    '- A rise after a release does not show that the release was adopted. Automated fetches follow every publication within hours.',
    '- Recent days are provisional. npm fills in and corrects counts after the fact, so a recent figure can rise.',
    '',
    '## Sources and auditing',
    '',
    `- [Daily download records](${links.dataset}), one file per package, as committed.`,
    `- [Publication history](${links.releases}): every published version and when npm published it.`,
    `- [The collector](${links.collector}) that reads npm's counts, and the history it holds as JSON at \`${links.service}/v1/downloads\`.`,
    '',
    "A total is reproducible from npm's own counts: sum a package's daily records and compare with npm's range endpoint for the same days.",
    '',
    '## Acknowledgements',
    '',
    `Thanks to the TanStack team for publishing their research into npm download statistics and laying much of the groundwork for this approach. Their [write-up](${TANSTACK_ARTICLE_URL}) helped us avoid several npm API pitfalls, the silent eighteen-month truncation above all, and we are similarly keeping our methodology and data auditable. This is an acknowledgement of work they shared openly, not an association with or endorsement of HyperFrontend.`,
  ]
}

/**
 * The downloads page as Markdown: every figure the page leads with as a
 * table, then the method, limits, sources and thanks the page leaves to this
 * counterpart.
 *
 * Written from the same data the page is built with and worked out by the
 * same functions, so the two cannot state different figures.
 *
 * @param wire - Everything the page was built with
 * @param links - The addresses to point at
 * @param extra - Sections to set before the method, each a list of lines
 * @returns The document
 *
 * @example
 * ```typescript
 * downloadsMarkdown(wire, links).startsWith('# Downloads') // true
 * ```
 */
export function downloadsMarkdown(wire: DownloadsWire, links: DownloadsLinks, extra: readonly (readonly string[])[] = []): string {
  const snapshot = unpackSnapshot(wire)
  const daily = seriesOf(snapshot).filter((series) => series.counts.length > 0)
  const horizon: Horizon = { frontier: dayNumber(wire.frontier), revalidationDays: wire.revalidationDays }
  const { frontier } = horizon
  const total: DailySeries = sumSeries('total', daily)
  const { publications, notes } = unpackPublications(wire)
  const releases = buildReleases(publications, (name, version) => notes.get(`${name}@${version}`) ?? null)

  const recent = rank(daily.map((series): [string, number] => [series.name, trailingTotal(series, frontier, 30)]))
  const share = concentration(recent)
  const byName = (name: string): DailySeries => daily.find((series) => series.name === name) as DailySeries
  const months = periodsBetween(viewBounds(total.start, frontier, 'month').from, viewBounds(total.start, frontier, 'month').to, 'month')
  const monthly = bucketize(total, months, horizon)
  const releaseDays = createSet(releases.map((release) => release.day))
  const onReleases = releaseDayShare(total, releaseDays, total.start, frontier)
  const quiet = onReleases.days - onReleases.releaseDays

  const lines: string[] = [
    '# Downloads',
    '',
    `npm downloads of every published HyperFrontend package, counted through ${dayLabel(frontier)}. A download is one fetch of a package from the registry, by anything: not a user, and not an installation.`,
    '',
    `The interactive page is at ${links.site}${links.route}/. Its view is held in the link: \`?package=\` takes one full package name or several separated by commas, \`view=cumulative\`, \`per=day|week|month|quarter\`, \`range=3m|6m|1y|all\` or \`from=\` and \`to=\` as \`YYYY-MM-DD\`, and \`rank=recent|growth|total\`.`,
    '',
    '## Totals',
    '',
    ...table(
      ['Span', 'Downloads', 'Against the equal span before'],
      [
        [`All time, ${daily.length} packages, since ${dayLabel(total.start)}`, formatCount(sumBetween(total, total.start, frontier)), ''],
        ['Last 30 days', formatCount(trailingTotal(total, frontier, 30)), changeWords(trailingChange(total, frontier, 30))],
        [
          'Last 7 days (may still be revised)',
          formatCount(trailingTotal(total, frontier, 7)),
          changeWords(trailingChange(total, frontier, 7)),
        ],
      ],
      2
    ),
    '',
    '## Growth',
    '',
    ...table(
      ['Comparison', 'Latest whole period', 'Downloads', 'The period before', 'Change'],
      (['week', 'month', 'quarter'] as const).flatMap((granularity) => {
        const bounds = viewBounds(total.start, frontier, granularity)
        const periods = periodsBetween(bounds.from, bounds.to, granularity)
        const latest = latestChange(bucketize(total, periods, horizon))
        if (latest === null) return []
        return [
          [
            OVER_LABELS[granularity],
            periodLabel(periods[latest.index], granularity),
            formatCount(latest.change.current ?? 0),
            formatCount(latest.change.previous ?? 0),
            changeWords(latest.change),
          ],
        ]
      }),
      3
    ),
    '',
    '## Packages',
    '',
    `Ranked by downloads in the last 30 days. The three most downloaded packages hold ${formatShare(share.topThree)} of them, and ${share.half} of ${recent.length} packages make up half.`,
    '',
    ...table(
      ['#', 'Package', 'First counted', 'Last 30 days', 'Against the 30 days before', 'All time'],
      recent.map((standing) => {
        const series = byName(standing.name)
        return [
          standing.rank,
          `\`${standing.name}\``,
          dayLabel(series.start),
          formatCount(standing.value),
          changeWords(trailingChange(series, frontier, 30)),
          formatCount(sumBetween(series, series.start, frontier)),
        ]
      }),
      3
    ),
    '',
    '## By month',
    '',
    ...table(
      ['Month', 'Downloads', ''],
      monthly.map((bucket, index) => [
        periodLabel(months[index], 'month'),
        formatCount(bucket.value ?? 0),
        bucket.open ? `in progress, ${bucket.observed} days counted` : bucket.whole ? '' : `partial, ${bucket.observed} days counted`,
      ]),
      2
    ),
    '',
    '## Releases',
    '',
    `${releases.length} versions were published across ${createSet(releases.map((release) => release.package)).size} packages, on ${onReleases.releaseDays} of the ${onReleases.days} days counted.${
      onReleases.downloads === 0 || quiet === 0 || onReleases.releaseDays === 0
        ? ''
        : ` Those days hold ${formatShare(onReleases.onReleaseDays / onReleases.downloads)} of all downloads: ${formatMean(onReleases.onReleaseDays / onReleases.releaseDays)} a day, against ${formatMean((onReleases.downloads - onReleases.onReleaseDays) / quiet)} on the others. That is what automated fetching after a publication looks like, and it says nothing about adoption.`
    }`,
    '',
    ...extra.flatMap((section) => [...section, '']),
    ...methodology(links, wire.revalidationDays),
  ]
  return `${lines.join('\n')}\n`
}
