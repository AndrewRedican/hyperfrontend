import type { DayNumber } from '../download-analytics/calendar'
import type { DailySeries } from '../download-analytics/series'
import type { Attribution, AttributionWire } from './attribution'
import { dayLabel, formatCount, formatShare, spanLabel } from '../download-analytics/format'
import { sumSeries } from '../download-analytics/series'
import { attributeBetween, coveredFrom, coveredThrough, ownSeries } from './attribution'
import { FIRST_PARTY_SOURCES } from './model'
import { everySourceFrom, recordsFrom, SOURCE_LABELS, SOURCE_RULES } from './sources'

/**
 * The one qualification the remainder always carries, word for word wherever it is shown.
 */
export const REMAINDER_CAUTION = 'The remainder is not a count of users, unique installations or verified adopters.'

/** The addresses the attribution section points a reader at. */
export interface AttributionLinks {
  /** The committed ledger */
  readonly ledger: string
  /** The collector's source */
  readonly collector: string
}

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
 * One span's figures as a table row.
 *
 * @param label - What the span is
 * @param figures - What the span holds
 * @returns The label and the figures as one Markdown table line
 */
function spanRow(label: string, figures: Attribution): string {
  const ours = figures.observed + figures.inferred
  return row([
    label,
    formatCount(figures.counted),
    formatCount(figures.observed),
    formatCount(figures.inferred),
    formatCount(figures.ceiling),
    figures.counted === 0 ? '' : formatShare(ours / figures.counted),
    formatCount(figures.remainder),
  ])
}

/**
 * The first-party section of the written page: what is on record as fetched
 * by this project's own infrastructure, set against npm's counts, and how
 * each figure is known.
 *
 * @param wire - The ledger packed for the page
 * @param daily - npm's counts for every package
 * @param frontier - The last day npm has counted
 * @param links - The addresses to point at
 * @returns The section's lines, or none when the ledger holds nothing
 *
 * @example
 * ```typescript
 * attributionMarkdown(wire, daily, frontier, links)[0] // '## Downloads made by our own infrastructure'
 * ```
 */
export function attributionMarkdown(
  wire: AttributionWire,
  daily: readonly DailySeries[],
  frontier: DayNumber,
  links: AttributionLinks
): string[] {
  const covered = coveredFrom(wire.coverage)
  if (wire.start === null || covered === null) return []
  const total = sumSeries('total', daily)
  const own = ownSeries(wire, daily)
  const through = coveredThrough(wire.coverage)
  const since = attributeBetween(total, own, covered, total.start, frontier, through)
  const every = everySourceFrom(wire.coverage)
  const rows = [spanRow(`Since the first record, ${dayLabel(covered)}`, since)]
  if (every !== null && every > covered && every <= frontier) {
    rows.push(
      spanRow(`Since every source records, ${dayLabel(every)}`, attributeBetween(total, own, every, total.start, frontier, through))
    )
  }

  const sources = FIRST_PARTY_SOURCES.flatMap((source) => {
    const from = recordsFrom(wire.coverage[source])
    return from === null ? [] : [{ source, from }]
  }).sort((a, b) => a.from - b.from)

  const perPackage = daily
    .map((series) => ({
      name: series.name,
      figures: attributeBetween(series, ownSeries(wire, [series]), covered, series.start, frontier, through),
    }))
    .filter((entry) => entry.figures.observed + entry.figures.inferred > 0)
    .sort((a, b) => b.figures.observed + b.figures.inferred - (a.figures.observed + a.figures.inferred))

  return [
    '## Downloads made by our own infrastructure',
    '',
    "Some of npm's count is this project fetching its own packages: the pipeline installing them, the hosted demos starting, each published version being measured. npm's count stays the figure everywhere on this page; what follows is an estimate of how much of it is ours, kept as a ledger of dated events and never subtracted from anything.",
    '',
    row(['Span', 'npm counted', 'Ours, observed', 'Ours, inferred', 'Ours at most', 'Share on record', 'Remainder']),
    row(['---', '---:', '---:', '---:', '---:', '---:', '---:']),
    ...rows,
    '',
    `${REMAINDER_CAUTION} It is every fetch no record of ours accounts for: registry mirrors, security scanners, bots that fetch each new version, other people's pipelines, and people.`,
    '',
    since.unknown === 0 || since.from === null || since.to === null
      ? ''
      : `${formatCount(since.unknown)} downloads were counted outside ${spanLabel(since.from, since.to)}, on days no record of our own fetches covers, so nothing is said about them: a day without a record is not a day without a fetch.`,
    '',
    '- **Observed** is a fetch a record of the fetch itself shows: a log line, a cache entry.',
    '- **Inferred** is a fetch that a record of something else implies: a task that ran, a container that started.',
    '- **At most** is the most the same records allow where something about them is not known: installs that ran side by side may each have fetched, and a restored cache may not have held the tarball.',
    '',
    `Each event is set against npm's count for the same package and day and can never claim more than npm counted. ${
      since.excess === 0
        ? ''
        : `Where the records say more the difference is left out, ${formatCount(since.excess)} so far: a fetch npm counted on the other side of midnight, or a rule that infers too much.`
    }`,
    '',
    row(['Source', 'Records from', 'Events', 'Fetches', 'At most']),
    row(['---', '---', '---:', '---:', '---:']),
    ...sources.map(({ source, from }) => {
      const held = wire.sources[source]
      return row([SOURCE_LABELS[source], dayLabel(from), formatCount(held.events), formatCount(held.fetches), formatCount(held.ceiling)])
    }),
    '',
    ...sources.map(({ source }) => `- **${SOURCE_LABELS[source]}.** ${SOURCE_RULES[source]}`),
    '',
    ...(perPackage.length === 0
      ? []
      : [
          row(['Package', 'npm counted', 'Ours, observed', 'Ours, inferred', 'Ours at most', 'Share on record', 'Remainder']),
          row(['---', '---:', '---:', '---:', '---:', '---:', '---:']),
          ...perPackage.map((entry) => spanRow(`\`${entry.name}\``, entry.figures)),
          '',
        ]),
    '### What the estimate leaves out',
    '',
    'The estimate is a floor. A container the hosting provider restarts fetches again and leaves no deployment behind. Builds of this site on the host it used before the pipeline built it left no record that can still be read, and neither did pipeline runs from before the run records begin. Machines other than the one whose cache was read are not on record at all. None of these is estimated: where there is no record there is no figure.',
    '',
    '### Auditing the estimate',
    '',
    `The ledger is committed at ${links.ledger}: one line an event, with its time, its source, how it is known, and the packages it fetched as a count and a ceiling. It is append-only. An event keeps the figures it was first written with, so a rule that changes later does not rewrite what was attributed before, and collecting the same record twice adds nothing. A manifest beside it states the days each source's records are complete for. The collector is ${links.collector}; run with \`--dry-run\` it reads every source and says what it would add. It was last run ${wire.collectedAt.slice(0, 10)}.`,
  ].filter((line, index, lines) => !(line === '' && lines[index - 1] === ''))
}
