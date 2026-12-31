/**
 * The operator report's command line: which days to report and how much of
 * each list to show.
 */
import { createDate, dateUTC } from '@hyperfrontend/immutable-api-utils/built-in-copy/date'
import { stringify } from '@hyperfrontend/immutable-api-utils/built-in-copy/json'

/** A date range in the Google Analytics Data API's own vocabulary. */
export interface ReportRange {
  /** First day, as `YYYY-MM-DD` or `NdaysAgo`. */
  startDate: string
  /** Last day, as `YYYY-MM-DD` or `today`. */
  endDate: string
  /** How the report names the range. */
  label: string
}

/** What the operator asked for. */
export interface ReportOptions {
  /** The days reported. */
  range: ReportRange
  /** How many rows each ranked list shows. */
  top: number
  /** `true` prints the report as JSON instead of text. */
  json: boolean
}

/** A command line that reads. */
export interface ReadReportOptions {
  /** Discriminator. */
  ok: true
  /** What the operator asked for. */
  options: ReportOptions
}

/** A step of the report that could not go on, and why, in words that name no secret. */
export interface ReportProblem {
  /** Discriminator. */
  ok: false
  /** What is wrong, for the operator. */
  problem: string
}

/** The outcome of reading the command line. */
export type ParsedReportOptions = ReadReportOptions | ReportProblem

/** The longest range a relative `--since` may ask for: the 14 months a standard property can keep at most. */
const MAX_DAYS = 426

/** The most rows a ranked list may show. */
const MAX_TOP = 50

/** What `--help` prints. */
export const REPORT_USAGE = `Usage: npx tsx scripts/analytics-report.ts [options]

  --since <N>d          the last N days, today included (default 7d; at most ${MAX_DAYS}d)
  --from <YYYY-MM-DD>   first day, with --to instead of --since
  --to <YYYY-MM-DD>     last day
  --top <N>             rows in each ranked list (default 10; at most ${MAX_TOP})
  --json                print JSON instead of text

Environment:
  HF_GA_PROPERTY_ID     the numeric GA4 property id (not the G-... measurement id)
  HF_GA_CREDENTIALS     path to a service-account key file outside the repository, or
  HF_GA_ACCESS_TOKEN    an OAuth access token with the analytics.readonly scope`

/**
 * Checks a calendar date written as `YYYY-MM-DD`.
 *
 * @param value - The candidate.
 * @returns `true` when it names a real day.
 */
function isCalendarDate(value: string): boolean {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value)
  if (match === null) {
    return false
  }
  const [year, month, day] = [Number(match[1]), Number(match[2]), Number(match[3])]
  const date = createDate(dateUTC(year, month - 1, day))
  return date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day
}

/**
 * Reads the report's command line.
 *
 * @param argv - The arguments after the script's name.
 * @returns The options, or the first problem found.
 * @example
 * ```ts
 * parseReportOptions(['--since', '30d', '--top', '5'])
 * // { ok: true, options: { range: { startDate: '29daysAgo', endDate: 'today', label: 'last 30 days' }, top: 5, json: false } }
 * ```
 */
export function parseReportOptions(argv: readonly string[]): ParsedReportOptions {
  let since: string | undefined
  let from: string | undefined
  let to: string | undefined
  let top = 10
  let json = false
  for (let index = 0; index < argv.length; index += 1) {
    const flag = argv[index]
    if (flag === '--json') {
      json = true
      continue
    }
    if (flag !== '--since' && flag !== '--from' && flag !== '--to' && flag !== '--top') {
      return { ok: false, problem: `unknown option ${stringify(flag)}` }
    }
    const value = argv[index + 1]
    if (value === undefined || value.startsWith('--')) {
      return { ok: false, problem: `${flag} needs a value` }
    }
    index += 1
    if (flag === '--since') {
      since = value
    } else if (flag === '--from') {
      from = value
    } else if (flag === '--to') {
      to = value
    } else {
      const parsed = /^\d+$/.test(value) ? Number(value) : NaN
      if (!(parsed >= 1 && parsed <= MAX_TOP)) {
        return { ok: false, problem: `--top takes a whole number from 1 to ${MAX_TOP}` }
      }
      top = parsed
    }
  }
  if (since !== undefined && (from !== undefined || to !== undefined)) {
    return { ok: false, problem: '--since cannot be combined with --from or --to' }
  }
  if (from !== undefined || to !== undefined) {
    if (from === undefined || to === undefined) {
      return { ok: false, problem: '--from and --to go together' }
    }
    if (!isCalendarDate(from) || !isCalendarDate(to)) {
      return { ok: false, problem: '--from and --to take dates written YYYY-MM-DD' }
    }
    if (from > to) {
      return { ok: false, problem: '--from must not be later than --to' }
    }
    return { ok: true, options: { range: { startDate: from, endDate: to, label: `${from} to ${to}` }, top, json } }
  }
  const match = /^(\d+)d$/.exec(since ?? '7d')
  const days = match === null ? NaN : Number(match[1])
  if (!(days >= 1 && days <= MAX_DAYS)) {
    return { ok: false, problem: `--since takes a number of days from 1d to ${MAX_DAYS}d` }
  }
  const label = days === 1 ? 'today' : `last ${days} days`
  return { ok: true, options: { range: { startDate: days === 1 ? 'today' : `${days - 1}daysAgo`, endDate: 'today', label }, top, json } }
}
