/**
 * Prints the operator's analytics report for a terminal.
 *
 * Everything Google returns is untrusted: anyone who knows a measurement ID can
 * send hits with any page path or source, so every label is made printable
 * (no control characters, no terminal escapes, no bidirectional overrides)
 * and cut to a bounded width before it reaches the screen.
 */
import type { AnalyticsReport, ReportSection } from './report'
import { from } from '@hyperfrontend/immutable-api-utils/built-in-copy/array'
import { max, round } from '@hyperfrontend/immutable-api-utils/built-in-copy/math'

/** The widest a label may print. */
const LABEL_WIDTH = 60

/** The longest a bar may draw. */
const BAR_WIDTH = 24

/**
 * Makes untrusted text safe to print: control characters, escape sequences
 * and bidirectional overrides become `?`, and anything past `width` is cut.
 *
 * @param text - The untrusted text.
 * @param width - The most characters printed.
 * @returns The printable text.
 * @example
 * ```ts
 * printable('/docs\u001b[2J', 60) // '/docs?[2J'
 * ```
 */
export function printable(text: string, width: number = LABEL_WIDTH): string {
  // lint-disable-next-line no-control-regex
  const safe = text.replace(/[\u0000-\u001f\u007f-\u009f\u200e\u200f\u202a-\u202e\u2066-\u2069]/g, '?')
  const characters = from(safe)
  return characters.length > width ? `${characters.slice(0, width - 1).join('')}…` : safe
}

/**
 * Writes a count with thousands separators.
 *
 * @param value - A count, rounded to the nearest whole number before printing.
 * @returns The digits, grouped in threes with commas.
 * @example
 * ```ts
 * grouped(1234567.4) // '1,234,567'
 * ```
 */
export function grouped(value: number): string {
  const digits = round(value).toString()
  const sign = digits.startsWith('-') ? '-' : ''
  let rest = sign === '' ? digits : digits.slice(1)
  const groups: string[] = []
  while (rest.length > 3) {
    groups.unshift(rest.slice(-3))
    rest = rest.slice(0, -3)
  }
  groups.unshift(rest)
  return `${sign}${groups.join(',')}`
}

/** What each taxonomy event is called in the report. */
const EVENT_LABELS: Record<string, string> = {
  demo_open: 'Live demos opened',
  product_cta: 'Product calls to action followed',
  docs_cta: 'Documentation calls to action followed',
  repo_visit: 'Repository visits',
  npm_visit: 'npm package visits',
  search_open: 'Searches opened',
  share: 'Pages shared',
}

/**
 * Prints one ranked section.
 *
 * @param title - The section's heading.
 * @param section - Its rows, or why it is missing.
 * @param bars - `true` draws a bar beside each row.
 * @param relabel - Turns a raw label into the one printed.
 * @returns The heading, then one line per row or a line saying why there are none.
 */
function sectionLines(
  title: string,
  section: ReportSection,
  bars = false,
  relabel: (label: string) => string = (label) => label
): string[] {
  const lines = ['', title]
  if (!section.available) {
    return [...lines, `  unavailable: ${printable(section.reason, 160)}`]
  }
  if (section.rows.length === 0) {
    return [...lines, '  none in this range']
  }
  const labels = section.rows.map((row) => printable(relabel(row.label) || '(not set)'))
  const width = max(...labels.map((label) => from(label).length))
  const counts = section.rows.map((row) => grouped(row.value))
  const countWidth = max(...counts.map((count) => count.length))
  const largest = max(...section.rows.map((row) => row.value), 1)
  return [
    ...lines,
    ...section.rows.map((row, index) => {
      const bar = bars ? `  ${'█'.repeat(round((row.value / largest) * BAR_WIDTH))}` : ''
      return `  ${labels[index].padEnd(width)}  ${counts[index].padStart(countWidth)}${bar}`
    }),
  ]
}

/**
 * Prints the whole report.
 *
 * @param report - What the property answered, section by section.
 * @returns The text, one line per entry, ending without a newline.
 */
export function formatAnalyticsReport(report: AnalyticsReport): string {
  const head = [`Analytics · ${printable(report.range)} · GA4 property ${printable(report.propertyId, 20)}`]
  if (report.totals.available) {
    const { sessions, activeUsers, pageViews } = report.totals.value
    const figures: Array<[string, string]> = [
      ['Measured visits', grouped(sessions)],
      ['Browsers', grouped(activeUsers)],
      ['Page views', grouped(pageViews)],
    ]
    head.push('', ...figures.map(([label, value]) => `  ${label.padEnd(16)}${value}`))
  } else {
    head.push('', `  totals unavailable: ${printable(report.totals.reason, 160)}`)
  }
  return [
    ...head,
    ...sectionLines('Product interest (page views)', report.products, true),
    ...sectionLines('Meaningful actions', report.events, false, (label) => EVENT_LABELS[label] ?? label),
    ...sectionLines('Live demos opened', report.demos),
    ...sectionLines('Product calls to action', report.productCtas),
    ...sectionLines('npm packages visited', report.packages),
    ...sectionLines('Most viewed pages', report.pages),
    ...sectionLines('Where visits came from (source / medium)', report.sources),
    ...sectionLines('Campaigns (campaign · source / medium)', report.campaigns),
    '',
    ...report.caveats.map((caveat) => `Note: ${caveat}.`),
    'Counts cover only visitors who allowed analytics; refusals are not estimated, so these are not totals of all visits.',
    '"Browsers" counts Google\'s pseudonymous browser identifiers, not people.',
    'Feedback is a separate dataset with its own report.',
  ].join('\n')
}
