import type { NearLimit, NearLimitSettings } from '../runner/near-limit'
import { writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
// why: Node loads a reporter before it runs the preloads, so nothing yet resolves a relative import without its extension
import { readStatement } from '../lib/near-limit.ts'
import { relativePath } from '../runner/portable-paths.ts'

/**
 * How many entries a run prints. The report beside the coverage holds every one.
 */
const MAX_LISTED = 20

/**
 * How long a test or a spec file took, and whether it passed.
 */
export type TimedDetails = {
  /** How long it took, in milliseconds. */
  duration_ms?: number
  /** Whether it passed, on the event that reports it complete. */
  passed?: boolean
  /** `suite` for a suite, which no limit of its own bounds. */
  type?: string
}

/**
 * What an event of the test runner says about the time something took.
 */
export type TimedEventData = {
  /** The title of a test or a suite, or the path of a spec file as the run was given it. */
  name?: string
  /** How many suites and tests hold it. */
  nesting?: number
  /** Absolute path of the file that declares it. */
  file?: string
  /** Absolute path of the spec file whose process ran it, where the runner says so. */
  entryFile?: string
  /** The text of a diagnostic. */
  message?: string
  /** Set on a test that was skipped. */
  skip?: string | boolean
  /** How long it took. */
  details?: TimedDetails
}

/**
 * One event from the test runner's stream.
 */
export type TimedEvent = {
  /** What the event reports, such as `test:pass`. */
  type: string
  /** What the event carries. */
  data?: TimedEventData
}

/**
 * A test that passed, with what is known of where it ran.
 */
interface PassedTest extends NearLimit {
  /** Absolute path of the spec file that ran it, once an event or the test itself says so. */
  ranIn: string | undefined
  /** Absolute path of the file that declares it, which may be a module the spec file imports. */
  declaredIn: string | undefined
}

/**
 * Reads a run's events for what came close to its limit.
 */
export type NearLimitReader = {
  /** Reads one event. Answers whether the event is for a reader of the output: what a test says about itself for this reader is not. */
  read(event: TimedEvent): boolean
  /** What passed above the share, the closest to its limit first. */
  entries(): NearLimit[]
}

/**
 * Whether an event is about a spec file rather than about a test in it: the runner names a file
 * by the path it was given, and a test by its title.
 *
 * @param data - What the event carries.
 * @returns Whether the name and the file are one path.
 */
function isSpecFile(data: TimedEventData): boolean {
  return data.nesting === 0 && data.file !== undefined && resolve(String(data.name)) === data.file
}

/**
 * Follows a run's event stream and keeps the tests and the spec files that passed above a share
 * of their limit.
 *
 * A file's time is the life of its process, so a file that loads slowly or lingers after its last
 * test counts for all of it. A test is measured against the limit it stated, which follows the
 * event that says it passed, or against the run's.
 *
 * Node.js 22 names the file a test is declared in and not the spec file that ran it. A test this
 * package declares says which that is. For any other, the file that declares it is taken only when
 * it is a spec file of the run; a test of a module the spec files share is left without a file.
 *
 * @param settings - The limits and the share.
 * @returns The reader.
 * @example Keeping what took more than four fifths of its time
 * ```ts
 * const reader = readNearLimits({ share: 0.8, testTimeout: 30_000, fileTimeout: null, reportPath })
 * reader.read({ type: 'test:pass', data: { name: 'answers', nesting: 0, entryFile: '/repo/src/a.spec.ts', details: { duration_ms: 27_000 } } })
 * reader.entries() // => [{ file: 'src/a.spec.ts', test: 'answers', durationMs: 27000, limitMs: 30000 }]
 * ```
 */
export function readNearLimits(settings: NearLimitSettings): NearLimitReader {
  const files: NearLimit[] = []
  const tests: PassedTest[] = []
  const specFiles = new Set<string>()
  const titles: string[] = []
  let passed: PassedTest | undefined

  const isNear = (entry: NearLimit): boolean => entry.durationMs > entry.limitMs * settings.share
  const timeOf = (data: TimedEventData): number => Math.round(Number(data.details?.duration_ms))

  const keepPassed = (): void => {
    if (passed !== undefined && isNear(passed)) tests.push(passed)
    passed = undefined
  }

  const readOutcome = (type: string, data: TimedEventData): void => {
    keepPassed()
    if (type !== 'test:pass' || data.skip !== undefined || data.details?.type === 'suite' || isSpecFile(data)) return
    passed = {
      file: null,
      test: [...titles.slice(0, data.nesting), data.name].join(' > '),
      durationMs: timeOf(data),
      limitMs: settings.testTimeout,
      ranIn: data.entryFile,
      declaredIn: data.file,
    }
  }

  const readSpecFile = (data: TimedEventData): void => {
    const path = String(data.file)
    specFiles.add(path)
    if (settings.fileTimeout === null || data.details?.passed !== true) return
    const entry = { file: relativePath(process.cwd(), path), test: null, durationMs: timeOf(data), limitMs: settings.fileTimeout }
    if (isNear(entry)) files.push(entry)
  }

  const locate = ({ test, durationMs, limitMs, ranIn, declaredIn }: PassedTest): NearLimit => {
    const path = ranIn ?? (declaredIn !== undefined && specFiles.has(declaredIn) ? declaredIn : undefined)
    return { file: path === undefined ? null : relativePath(process.cwd(), path), test, durationMs, limitMs }
  }

  return {
    read(event) {
      const data = event.data ?? {}
      const statement = event.type === 'test:diagnostic' ? readStatement(data.message) : undefined
      if (statement !== undefined) {
        // why: the runner writes a test's diagnostics straight after how it ended, so the statement belongs to the test that passed last, and to none when that one failed
        if (passed !== undefined)
          passed = { ...passed, limitMs: statement.limitMs ?? passed.limitMs, ranIn: statement.file ?? passed.ranIn }
        return false
      }
      if (event.type === 'test:start') titles.splice(Number(data.nesting), Infinity, String(data.name))
      if (event.type === 'test:pass' || event.type === 'test:fail') readOutcome(event.type, data)
      if (event.type === 'test:complete' && isSpecFile(data)) readSpecFile(data)
      return true
    },
    entries() {
      keepPassed()
      // why: a spec file is known to be one when its process ends, which is after its tests were reported
      return [...files, ...tests.map(locate)].sort((left, right) => right.durationMs / right.limitMs - left.durationMs / left.limitMs)
    },
  }
}

/**
 * Renders a time in seconds, to a tenth.
 *
 * @param milliseconds - The time.
 * @returns The figure with its unit.
 */
function seconds(milliseconds: number): string {
  return `${(milliseconds / 1000).toFixed(1)} s`
}

/**
 * Renders what a run prints about the tests and files that came close to their limit.
 *
 * @param entries - What passed above the share, in the order to print.
 * @param share - The part of a limit past which they are named.
 * @returns The lines, each ended with a line feed, or nothing when nothing came close.
 * @example Naming a file that took nine tenths of its limit
 * ```ts
 * renderNearLimits([{ file: 'src/server.spec.ts', test: null, durationMs: 271_400, limitMs: 300_000 }], 0.8)
 * // => 'passed above 80% of a time limit: 1\n  src/server.spec.ts: 271.4 s of 300.0 s (90%)\n'
 * ```
 */
export function renderNearLimits(entries: readonly NearLimit[], share: number): string {
  if (entries.length === 0) return ''
  const unlisted = entries.length - MAX_LISTED
  const lines = [
    `passed above ${Number((share * 100).toPrecision(3))}% of a time limit: ${entries.length}`,
    ...entries.slice(0, MAX_LISTED).map(({ file, test, durationMs, limitMs }) => {
      const name = [file, test].filter((part) => part !== null).join(' > ')
      return `  ${name}: ${seconds(durationMs)} of ${seconds(limitMs)} (${Math.round((durationMs / limitMs) * 100)}%)`
    }),
    ...(unlisted > 0 ? [`  and ${unlisted} more`] : []),
  ]
  return `${lines.join('\n')}\n`
}

/**
 * Writes an environment's entries where the runner gathers them from, and renders what the run prints.
 *
 * @param reader - What followed the event stream to its end.
 * @param settings - What the run was measured against, and where its entries go.
 * @returns The lines to print, or nothing when nothing came close.
 * @example Ending a reporter's output
 * ```ts
 * yield reportNearLimits(reader, settings) // => '' for a run with nothing near its limit, and '[]' in the report
 * ```
 */
export function reportNearLimits(reader: NearLimitReader, settings: NearLimitSettings): string {
  const entries = reader.entries()
  writeFileSync(settings.reportPath, JSON.stringify(entries))
  return renderNearLimits(entries, settings.share)
}
