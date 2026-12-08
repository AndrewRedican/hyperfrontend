/**
 * The `size` task of a main run: it asks statistics whether the version is already measured,
 * waits for npm to know it, downloads npm's tarball and checks its integrity, analyses it,
 * checks the report against its bounds and writes it, and answers the pipeline with one last line.
 *
 * @module size/task
 */

import type { SizeReport } from '@hyperfrontend/badges/size-report'
import { createHash } from 'node:crypto'
import { posix } from 'node:path'
import { checkSizeReport } from '@hyperfrontend/badges/size-report'
import { parse } from '@hyperfrontend/immutable-api-utils/built-in-copy/json'
import { analyseTarball, writeReport } from './analyse'
import { isMeasured } from './held'

/** The answer of one HTTP request, as the task reads it. */
export interface Fetched {
  /** The status. */
  readonly status: number
  /** The body's bytes. */
  readonly body: Buffer
}

/** What the task takes from the process it runs in, so a spec can stand in for each. */
export interface SizeTaskDeps {
  /** Asks for an address; rejects where nothing answers. */
  readonly fetch: (address: string) => Promise<Fetched>
  /** Waits a number of milliseconds. */
  readonly sleep: (ms: number) => Promise<void>
  /** Writes the report's text to the file the pipeline reads. */
  readonly write: (path: string, text: string) => void
}

/** Which version the task measures, and where it asks. */
export interface SizeTaskOptions {
  /** The package's name, as npm writes it. */
  readonly name: string
  /** The version its manifest holds. */
  readonly version: string
  /** The project's root, workspace-relative: the report is written under `dist/size/` at the same path. */
  readonly projectRoot: string
  /** The origin of the statistics service. */
  readonly statistics: string
  /** The origin of npm's registry. */
  readonly registry: string
  /** Whether a `publish` of the library precedes the task, so npm is given five minutes to know the version. */
  readonly afterPublish: boolean
}

/** Where npm serves a version's tarball, and its integrity. */
interface NpmDist {
  /** The tarball's address. */
  readonly tarball?: unknown
  /** `sha512-` and the base64 of the tarball's SHA-512. */
  readonly integrity?: unknown
}

/** What npm says of one version. */
interface NpmVersion {
  /** The tarball and its integrity. */
  readonly dist?: NpmDist
}

// note: how long the task waits for npm after a publish, and how often it asks meanwhile
const PUBLISH_PATIENCE_MS = 5 * 60 * 1000
const ASK_EVERY_MS = 15 * 1000

// note: the most characters of a failure's detail
const MOST_DETAIL = 512

/**
 * The line of a failure: its reason and its detail, the detail cut to 512 visible characters and written in base64.
 *
 * @param reason - Why no report was written.
 * @param detail - What failed, in words.
 * @returns The last line.
 *
 * @example A transient failure
 * ```typescript
 * failureLine('transient', 'npm does not know @acme/a@1.0.0') // => 'size-failure transient bnBt...'
 * ```
 */
export function failureLine(reason: 'bound-exceeded' | 'analyser-error' | 'transient', detail: string): string {
  const visible = [...detail]
    .map((character) => {
      const code = character.charCodeAt(0)
      return code < 0x20 || (code >= 0x7f && code <= 0x9f) ? ' ' : character
    })
    .slice(0, MOST_DETAIL)
    .join('')
  return `size-failure ${reason} ${Buffer.from(visible === '' ? reason : visible).toString('base64')}`
}

/**
 * Asks npm for a version, patiently after a publish: every 15 seconds for five minutes while npm does not know it, once otherwise.
 *
 * @param options - The version and the registry.
 * @param deps - The process's requests and clock.
 * @returns What npm says of it, or null where npm does not know it in time.
 */
async function npmVersion(options: SizeTaskOptions, deps: SizeTaskDeps): Promise<NpmVersion | null> {
  const address = `${options.registry}/${options.name.replaceAll('/', '%2f')}/${options.version}`
  let answer = await deps.fetch(address)
  for (let waited = 0; answer.status === 404 && options.afterPublish && waited < PUBLISH_PATIENCE_MS; waited += ASK_EVERY_MS) {
    await deps.sleep(ASK_EVERY_MS)
    answer = await deps.fetch(address)
  }
  return answer.status === 200 ? (parse(answer.body.toString('utf8')) as NpmVersion) : null
}

/**
 * Runs the `size` task and answers with its last line, exactly one of `size-report <sha256>` (the report was written), `size-held`
 * (another run measured the version since the plan) or `size-failure <reason> <base64 detail>`, with `bound-exceeded` for a report over
 * its bounds, `analyser-error` for an analyser that threw on a tarball whose integrity matched, and `transient` for anything that may pass:
 * npm late or unreachable, statistics unreachable, an integrity mismatch on download.
 *
 * @param options - The version and where to ask.
 * @param deps - The process's requests, clock and file writes.
 * @returns The last line.
 *
 * @example A version another run measured since the plan
 * ```typescript
 * declare const deps: SizeTaskDeps
 *
 * await runSizeTask({ name: '@acme/a', version: '1.0.0', projectRoot: 'libs/a', statistics: 'https://stats.example.com', registry: 'https://registry.npmjs.org', afterPublish: false }, deps)
 * // => 'size-held'
 * ```
 */
export async function runSizeTask(options: SizeTaskOptions, deps: SizeTaskDeps): Promise<string> {
  try {
    const held = await deps.fetch(`${options.statistics}/v1/sizes/${options.name}`)
    if (held.status !== 200 && held.status !== 404) return failureLine('transient', `statistics answered ${held.status}`)
    if (held.status === 200 && isMeasured(parse(held.body.toString('utf8')), options.version)) return 'size-held'
  } catch (error) {
    return failureLine('transient', `statistics did not answer: ${String(error)}`)
  }
  let tarball: Buffer
  try {
    const known = await npmVersion(options, deps)
    if (known === null) return failureLine('transient', `npm does not know ${options.name}@${options.version}`)
    const download = await deps.fetch(String(known.dist?.tarball))
    tarball = download.body
    const integrity = `sha512-${createHash('sha512').update(tarball).digest('base64')}`
    if (download.status !== 200 || integrity !== known.dist?.integrity)
      return failureLine('transient', `the tarball npm served does not match ${String(known.dist?.integrity)}`)
  } catch (error) {
    return failureLine('transient', `npm did not answer: ${String(error)}`)
  }
  return measureTarball(tarball, options.projectRoot, deps.write)
}

/**
 * Analyses a tarball, checks the report against its bounds and writes it under `dist/size/`, answering the task's last line: what a
 * main run does with npm's tarball, and a pull request with its packed build.
 *
 * @param tarball - The package's bytes, as `npm pack` writes them.
 * @param projectRoot - The project's root, workspace-relative: the report goes to `dist/size/<projectRoot>/report.json`.
 * @param write - Writes the report's text to a workspace-relative path.
 * @returns `size-report <sha256>`, or `size-failure` with `analyser-error` or `bound-exceeded`.
 *
 * @example A packed build the analyser cannot read
 * ```typescript
 * await measureTarball(Buffer.from('not a tarball'), 'libs/a', () => undefined)
 * // => 'size-failure analyser-error ...'
 * ```
 */
export async function measureTarball(tarball: Buffer, projectRoot: string, write: (path: string, text: string) => void): Promise<string> {
  let report: SizeReport
  try {
    report = await analyseTarball(tarball)
  } catch (error) {
    // why: what the analyser throws is an error of node, rollup or terser, each an Error
    return failureLine('analyser-error', (error as Error).message)
  }
  const text = writeReport(report)
  const problem = checkSizeReport(parse(text), Buffer.byteLength(text))
  if (problem !== null) return failureLine('bound-exceeded', `${problem.code} ${problem.member ?? ''}`.trim())
  write(posix.join('dist', 'size', projectRoot, 'report.json'), text)
  return `size-report ${createHash('sha256').update(text).digest('hex')}`
}
