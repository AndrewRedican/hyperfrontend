import type { Summary } from '../report/summary'
import type { SurfaceTally, Tally } from '../report/tally'
import { createDate } from '@hyperfrontend/immutable-api-utils/built-in-copy/date'
import { max, round } from '@hyperfrontend/immutable-api-utils/built-in-copy/math'

/** A report as the service lists it or shows it. */
export interface ShownReport {
  /** The reference the visitor was given. */
  readonly reference: string
  /** A problem or a suggestion. */
  readonly kind: string
  /** The page it is about, or `null` for the website as a whole. */
  readonly surface: string | null
  /** What the visitor wrote. */
  readonly text: string
  /** When it was received. */
  readonly at: number
  /** Where it stands with the operator. */
  readonly status: string
  /** When the operator last set its status, or `null`. */
  readonly reviewedAt: number | null
  /** The contact address, where the service shows one whole report. */
  readonly contact?: string | null
  /** Whether it carries a contact address, where the service lists reports. */
  readonly hasContact?: boolean
}

/** The widest a bar of a distribution is drawn. */
const BAR = 30

// note: The longest text a listing shows of one report.
const EXCERPT = 160

/** What the operator is reminded of beneath every tally: what anonymous ratings can and cannot say. */
export const CAVEAT =
  'Ratings are anonymous and self-selected: a visitor may rate more than once, and those who rate are no sample of all visitors.'

/**
 * Writes a time for the operator, to the minute.
 *
 * @param at - Milliseconds since the epoch.
 * @returns `2026-12-31 12:00`, in UTC.
 */
export function minute(at: number): string {
  return createDate(at).toISOString().slice(0, 16).replace('T', ' ')
}

/**
 * Writes the mean of a tally that holds a rating, to one decimal.
 *
 * @param tally - The tally, of at least one rating.
 * @returns `4.3`.
 */
function meanOf(tally: Tally): string {
  return (round((tally.mean as number) * 10) / 10).toFixed(1)
}

/**
 * Writes the page a record is about.
 *
 * @param surface - The surface, or `null`.
 * @returns The surface, or `(whole site)`.
 */
export function pageOf(surface: string | null): string {
  return surface ?? '(whole site)'
}

/**
 * Writes one tally: its mean and count on a line, then a bar for each number of stars, five first.
 *
 * @param label - What it tallies, padded to a column.
 * @param tally - The ratings of one question.
 * @param of - What follows the count, such as `of 37 pages`; nothing when omitted.
 * @returns The headline, then five bars.
 */
function tallyLines(label: string, tally: Tally, of = ''): string[] {
  if (tally.count === 0) return [`${label.padEnd(22)} no ratings`]
  const most = max(...tally.distribution)
  return [
    `${label.padEnd(22)} ${meanOf(tally)} / 5 from ${tally.count} rating${tally.count === 1 ? '' : 's'}${of}`,
    ...[5, 4, 3, 2, 1].map((stars) => {
      const count = tally.distribution[stars - 1] as number
      return `  ${stars}★ ${`${count}`.padStart(6)}  ${'█'.repeat(round((count / most) * BAR))}`.trimEnd()
    }),
  ]
}

/**
 * Writes one surface's tally as a row: mean, count, the count of each number of stars, and the page.
 *
 * @param tally - The ratings of one surface.
 * @returns The row, its columns aligned with the header the commands print.
 */
function surfaceRow(tally: SurfaceTally): string {
  const counts = tally.distribution.map((count) => `${count}`.padStart(4)).join('')
  return `  ${meanOf(tally).padStart(4)} ${`${tally.count}`.padStart(6)}${counts}  ${tally.surface}`
}

/**
 * Writes what a window of feedback comes to, as the `summary` command prints it.
 *
 * @param summary - The summary the service answered.
 * @returns The lines.
 *
 * @example
 * ```typescript
 * formatSummary(summary)[0] // => 'Feedback from 2026-12-24 12:00 to 2026-12-31 12:00 UTC'
 * ```
 */
export function formatSummary(summary: Summary): string[] {
  const { window, reports } = summary
  return [
    `Feedback from ${minute(window.since)} to ${minute(window.until)} UTC`,
    ...(summary.surface === null ? [] : [`Pages and reports narrowed to ${summary.surface} and the pages below it`]),
    '',
    ...tallyLines('Website satisfaction', summary.satisfaction),
    '',
    ...tallyLines(
      'Page usefulness',
      summary.usefulness,
      ` of ${summary.usefulness.surfaces} page${summary.usefulness.surfaces === 1 ? '' : 's'}`
    ),
    '',
    `${'Reports'.padEnd(22)} ${reports.count}: ${reports.problem} problems, ${reports.suggestion} suggestions`,
    `${''.padEnd(22)} ${reports.new} awaiting review, ${reports.reviewed} reviewed, ${reports.dismissed} dismissed`,
    ...(summary.lowest.length === 0
      ? []
      : [
          '',
          'Lowest-rated pages',
          `  ${'mean'.padStart(4)} ${'n'.padStart(6)}  1★  2★  3★  4★  5★  page`,
          ...summary.lowest.map(surfaceRow),
        ]),
    '',
    CAVEAT,
  ]
}

/**
 * Writes each surface's tally, as the `surfaces` command prints them.
 *
 * @param surfaces - The ranked tallies the service answered.
 * @param ranked - How many surfaces were ranked in all.
 * @returns The lines.
 */
export function formatSurfaces(surfaces: readonly SurfaceTally[], ranked: number): string[] {
  return [
    `  ${'mean'.padStart(4)} ${'n'.padStart(6)}  1★  2★  3★  4★  5★  page`,
    ...surfaces.map(surfaceRow),
    `${surfaces.length} of ${ranked} pages shown`,
    CAVEAT,
  ]
}

/**
 * Writes a report as a listing shows it: its reference, time, kind, status and page on a line, then the start of its text on one line.
 *
 * @param report - The report as the service listed it.
 * @returns The lines.
 */
export function formatListed(report: ShownReport): string[] {
  const flat = report.text.replace(/\s+/g, ' ')
  const excerpt = flat.length > EXCERPT ? `${flat.slice(0, EXCERPT - 1)}…` : flat
  return [
    `${report.reference}  ${minute(report.at)}  ${report.kind.padEnd(10)} ${report.status.padEnd(9)} ${pageOf(report.surface)}${report.hasContact === true ? '  [contact]' : ''}`,
    `  ${excerpt}`,
  ]
}

/**
 * Writes one report whole, as the `show` command prints it.
 *
 * @param report - The report as the service showed it.
 * @returns The lines.
 */
export function formatReport(report: ShownReport): string[] {
  return [
    `reference  ${report.reference}`,
    `received   ${minute(report.at)} UTC`,
    `kind       ${report.kind}`,
    `page       ${pageOf(report.surface)}`,
    `status     ${report.status}${report.reviewedAt === null ? '' : ` since ${minute(report.reviewedAt)} UTC`}`,
    `contact    ${report.contact ?? '(none)'}`,
    '',
    ...report.text.split('\n').map((line) => `  ${line}`),
  ]
}
