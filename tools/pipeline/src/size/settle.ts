/**
 * What the pipeline does with a `size` task once its process exits, before its slot starts another
 * task: it reads the task's last line whatever the exit, uploads a main run's report whose digest
 * matches the line, records a failure the same analyser would meet again, and turns everything else
 * into a warning with nothing recorded. On a pull request it compares the packed build with the
 * newest verified report. The task's outcome is a success however its process ended.
 *
 * @module size/settle
 */

import type { SizeReport } from '@hyperfrontend/badges/size-report'
import { createHash } from 'node:crypto'
import { formatBytes } from '@hyperfrontend/badges'
import { ANALYSER_FORMAT } from '@hyperfrontend/badges/size-report'
import { isArray } from '@hyperfrontend/immutable-api-utils/built-in-copy/array'
import { parse, stringify } from '@hyperfrontend/immutable-api-utils/built-in-copy/json'
import { abs } from '@hyperfrontend/immutable-api-utils/built-in-copy/math'

/** The reasons a task names for writing no report. */
const REASONS = ['bound-exceeded', 'analyser-error', 'transient'] as const

/** A reason a task names for writing no report. */
type FailureReason = (typeof REASONS)[number]

/** A report was written. */
interface ReportLine {
  /** Always `report`. */
  readonly kind: 'report'
  /** The hex SHA-256 of the report's file. */
  readonly digest: string
}

/** Another run measured the version since the plan. */
interface HeldLine {
  /** Always `held`. */
  readonly kind: 'held'
}

/** No report was written, and why. */
interface FailureLine {
  /** Always `failure`. */
  readonly kind: 'failure'
  /** Why. */
  readonly reason: FailureReason
  /** What failed, in words. */
  readonly detail: string
}

/** Anything else, or nothing. */
interface NoLine {
  /** Always `none`. */
  readonly kind: 'none'
  /** The last line as printed. */
  readonly line: string
}

/** The task's last line, read. */
export type SizeLine = ReportLine | HeldLine | FailureLine | NoLine

/** One version statistics lists, as far as the comparison reads it. */
interface ListedVersion {
  /** The version. */
  readonly version?: unknown
  /** `verified`, `unverified`, `refused` or `failed`. */
  readonly state?: unknown
}

/** The list statistics answers of a package's versions. */
interface VersionList {
  /** The versions, newest first. */
  readonly versions?: unknown
}

/** An answer of statistics. */
export interface StatisticsReply {
  /** The status. */
  readonly status: number
  /** The body's text. */
  readonly text: string
}

/** What settling a task takes from the process, so a spec can stand in for each. */
export interface SettleDeps {
  /** Reads the report the task wrote, or null where there is none. */
  readonly readReport: () => Buffer | null
  /** Sends a write to statistics with the run's workload token; null where nothing answered or no token could be had. */
  readonly put: (path: string, body: Buffer) => Promise<StatisticsReply | null>
  /** Asks statistics for an address; null where nothing answered. */
  readonly get: (path: string) => Promise<StatisticsReply | null>
  /** Waits before a write is sent again. */
  readonly sleep: (ms: number) => Promise<void>
}

/** Which task ended, and how. */
export interface SizeTaskEnd {
  /** The package's name. */
  readonly name: string
  /** The version its manifest holds. */
  readonly version: string
  /** The exit code, or null where the process was killed or never started. */
  readonly exitCode: number | null
  /** Everything the task printed. */
  readonly log: string
}

/** What settling a task says. */
export interface SizeSettlement {
  /** Lines for the log as notices. */
  readonly notices: readonly string[]
  /** Lines for the log as warnings, each also a line of the run's summary. */
  readonly warnings: readonly string[]
  /** Markdown for the run's summary: a pull request's comparison. */
  readonly summary: readonly string[]
}

// magic: the waits before each retry of a write: after 1, 2 and 3 seconds, then every 10 for two minutes
const RETRY_MS: readonly number[] = [1000, 2000, 3000, ...new Array<number>(12).fill(10000)]

/**
 * Reads the last line of a task's output.
 *
 * @param log - Everything the task printed
 * @returns The answer the line holds; `none` with the line for anything else
 */
export function sizeLineOf(log: string): SizeLine {
  const lines = log.trimEnd().split(/\r?\n/)
  const line = (lines[lines.length - 1] as string).trim()
  const [word, first, second, ...rest] = line.split(' ')
  if (word === 'size-held' && first === undefined) return { kind: 'held' }
  if (word === 'size-report' && first !== undefined && /^[0-9a-f]{64}$/.test(first) && second === undefined)
    return { kind: 'report', digest: first }
  const reason = REASONS.find((known) => known === first)
  if (word === 'size-failure' && reason !== undefined && second !== undefined && rest.length === 0)
    return { kind: 'failure', reason, detail: Buffer.from(second, 'base64').toString('utf8') }
  return { kind: 'none', line }
}

/**
 * Sends a write to statistics, again after each wait while nothing answers, the service asks to wait or it fails on its side.
 *
 * @param path - The path below the service's origin
 * @param body - The bytes sent
 * @param deps - The process's write and clock
 * @param tries - How many tries were made before this one
 * @returns The final answer, or null where every try went unanswered
 */
async function putPatiently(path: string, body: Buffer, deps: SettleDeps, tries = 0): Promise<StatisticsReply | null> {
  const reply = await deps.put(path, body)
  if (reply !== null && reply.status !== 429 && reply.status < 500) return reply
  if (tries === RETRY_MS.length) return null
  await deps.sleep(RETRY_MS[tries] as number)
  return putPatiently(path, body, deps, tries + 1)
}

/**
 * What an answer to a write says, as a notice or a warning.
 *
 * @param what - The write, in words
 * @param reply - The final answer, or null where none came
 * @returns The settlement of the write
 */
function answered(what: string, reply: StatisticsReply | null): SizeSettlement {
  if (reply === null)
    return { notices: [], warnings: [`${what}: statistics did not answer; the next main run measures it again`], summary: [] }
  if (reply.status === 200 || reply.status === 201) return { notices: [`${what}: stored`], warnings: [], summary: [] }
  if (reply.status === 409) return { notices: [`${what}: another run measured it (${reply.text.trim()})`], warnings: [], summary: [] }
  return { notices: [], warnings: [`${what}: statistics answered ${reply.status} ${reply.text.trim()}`], summary: [] }
}

/**
 * Settles a main run's `size` task: uploads its report, records a failure the analyser would meet again, and warns of anything else.
 *
 * @param end - The task, its exit and its output
 * @param deps - The report, statistics and the clock
 * @returns What to say; nothing here fails the task
 */
export async function settleMainSize(end: SizeTaskEnd, deps: SettleDeps): Promise<SizeSettlement> {
  const what = `${end.name}@${end.version}`
  const line = sizeLineOf(end.log)
  if (end.exitCode !== 0)
    return { notices: [], warnings: [`${what}: the size task ended with ${end.exitCode ?? 'a signal'}; nothing recorded`], summary: [] }
  if (line.kind === 'held') return { notices: [`${what}: already measured`], warnings: [], summary: [] }
  if (line.kind === 'none')
    return { notices: [], warnings: [`${what}: the size task gave no answer (${line.line}); nothing recorded`], summary: [] }
  if (line.kind === 'failure' && line.reason === 'transient')
    return { notices: [], warnings: [`${what}: ${line.detail}; nothing recorded, the next main run measures it again`], summary: [] }
  if (line.kind === 'failure') {
    const body = Buffer.from(stringify({ schema: 1, format: ANALYSER_FORMAT, reason: line.reason, detail: line.detail }))
    const recorded = answered(
      `${what}: the ${line.reason} failure`,
      await putPatiently(`/v1/sizes/${end.name}/${end.version}/failure`, body, deps)
    )
    return { ...recorded, warnings: [`${what}: ${line.reason}: ${line.detail}`, ...recorded.warnings] }
  }
  const report = deps.readReport()
  if (report === null || createHash('sha256').update(report).digest('hex') !== line.digest)
    return { notices: [], warnings: [`${what}: the report is not the one the size task answered; nothing uploaded`], summary: [] }
  return answered(`${what}: the size report`, await putPatiently(`/v1/sizes/${end.name}/${end.version}`, report, deps))
}

/**
 * The newest verified report statistics holds of a package.
 *
 * @param name - The package's name
 * @param deps - Statistics
 * @returns The report, or null where none is held or statistics did not answer
 */
async function newestVerified(name: string, deps: SettleDeps): Promise<SizeReport | null> {
  const listed = await deps.get(`/v1/sizes/${name}`)
  if (listed?.status !== 200) return null
  const versions = (parse(listed.text) as VersionList).versions
  const entry = (isArray(versions) ? (versions as readonly ListedVersion[]) : []).find((candidate) => candidate.state === 'verified')
  if (entry === undefined) return null
  const report = await deps.get(`/v1/sizes/${name}/${String(entry.version)}`)
  return report?.status === 200 ? (parse(report.text) as SizeReport) : null
}

/**
 * A row of the comparison: a figure of the change, of the verified report, and the difference.
 *
 * @param label - What the figure is
 * @param now - The change's figure, or null where it has none
 * @param before - The verified report's, or null where it has none
 * @returns The Markdown row
 */
function row(label: string, now: number | null, before: number | null): string {
  const shown = (bytes: number | null): string => (bytes === null ? 'n/a' : formatBytes(bytes))
  const difference = now === null || before === null ? 'n/a' : `${now >= before ? '+' : '-'}${formatBytes(abs(now - before))}`
  return `| ${label} | ${shown(now)} | ${shown(before)} | ${difference} |`
}

/**
 * The comparison of a packed build with the newest verified report of its package: the headline, the packed size and each entry's
 * bundle, minified and min+gzip.
 *
 * @param report - The change's report
 * @param before - The newest verified report, or null where statistics holds none or did not answer
 * @returns The Markdown lines
 */
export function sizeComparison(report: SizeReport, before: SizeReport | null): string[] {
  const label = report.headline.kind === 'min' ? 'largest entry minified' : 'packed size'
  const bundleOf = (from: SizeReport | null, subpath: string): SizeReport['entries'][number]['bundle'] =>
    from?.entries.find((entry) => entry.subpath === subpath)?.bundle ?? null
  const formatNote =
    before !== null && before.measuredWith.format !== report.measuredWith.format
      ? [`The analyser's format differs: ${before.measuredWith.format} there, ${report.measuredWith.format} here.`, '']
      : []
  return [
    `#### ${report.subject.name}`,
    '',
    ...formatNote,
    `| | this change | ${before === null ? 'no verified report' : `${before.subject.version}, verified`} | difference |`,
    '| --- | ---: | ---: | ---: |',
    row(label, report.headline.bytes, before?.headline.bytes ?? null),
    row('packed', report.subject.packed, before?.subject.packed ?? null),
    ...report.entries.flatMap((entry) => {
      const bundle = entry.bundle
      if (bundle === null) return []
      const previous = bundleOf(before, entry.subpath)
      return [
        row(`\`${entry.subpath}\` minified`, bundle.min, previous?.min ?? null),
        row(`\`${entry.subpath}\` min+gzip`, bundle.minGzip, previous?.minGzip ?? null),
      ]
    }),
    '',
  ]
}

/**
 * Settles a pull request's `size` task: compares the packed build with the newest verified report, or warns of a task that gave none.
 *
 * @param end - The task, its exit and its output
 * @param deps - The report and statistics
 * @returns What to say; nothing here fails the task
 */
export async function settlePullSize(end: SizeTaskEnd, deps: SettleDeps): Promise<SizeSettlement> {
  const line = sizeLineOf(end.log)
  const report = deps.readReport()
  if (end.exitCode !== 0 || line.kind !== 'report' || report === null || createHash('sha256').update(report).digest('hex') !== line.digest)
    return { notices: [], warnings: [`${end.name}: the size of the packed build was not measured`], summary: [] }
  const measured = parse(report.toString('utf8')) as SizeReport
  return { notices: [], warnings: [], summary: sizeComparison(measured, await newestVerified(end.name, deps)) }
}
