/**
 * The pipeline's side of the `size` target: which libraries a main plan measures, asked of the
 * statistics service, and what a leg does once a `size` task's process exits, before its slot
 * starts another task: the upload or the failure record of a main run, the comparison of a pull
 * request, and an outcome of success however the process ended. Also the backfill a dispatched
 * main run makes of the newest releases that lack a report of the analyser's format.
 *
 * @module bin/size-tasks
 */

import type { CiHost } from '@hyperfrontend/forge'
import type { WorkspaceGraph } from '@hyperfrontend/workspace/graph'
import type { RunOutcome } from '../src/pipeline/execute'
import type { Measured } from '../src/pipeline/fold'
import type { Plan, PlanTask } from '../src/pipeline/model'
import type { SettleDeps, SizeSettlement, StatisticsReply } from '../src/size/settle'
import { posix } from 'node:path'
import { ANALYSER_FORMAT } from '@hyperfrontend/badges/size-report'
import { createError } from '@hyperfrontend/immutable-api-utils/built-in-copy/error'
import { parse } from '@hyperfrontend/immutable-api-utils/built-in-copy/json'
import { createPromise } from '@hyperfrontend/immutable-api-utils/built-in-copy/promise'
import { setTimeout } from '@hyperfrontend/immutable-api-utils/built-in-copy/timers'
import { createUint8Array } from '@hyperfrontend/immutable-api-utils/built-in-copy/typed-arrays'
import { HOST_LAYOUT } from '../src/host/layout'
import { ALIAS_HOOK, PipelineTarget, SIZE_SCRIPT, timeLimitMs } from '../src/pipeline/commands'
import { runCommand } from '../src/pipeline/execute'
import { isPublishable } from '../src/pipeline/fold'
import { Outcome } from '../src/pipeline/model'
import { NPM_REGISTRY } from '../src/size/arguments'
import { BACKFILL_RELEASES, backfillSelection, runBackfill } from '../src/size/backfill'
import { unmeasuredLibraries } from '../src/size/held'
import { settleMainSize, settlePullSize } from '../src/size/settle'

/** What the size tasks share with the pipeline's command line. */
export interface SizeContext {
  /** The CI host the process runs on, or null. */
  readonly host: CiHost | null
  /** Writes a line of the job's log. */
  readonly say: (line: string) => void
  /** Reads a workspace-relative file, or answers null where it is absent. */
  readonly readText: (path: string) => string | null
  /** Adds lines to the run's summary. */
  readonly summarise: (lines: readonly string[]) => void
}

/** A package's manifest, as far as the size tasks read it. */
interface Manifest {
  /** The package's name. */
  readonly name?: unknown
  /** Its version. */
  readonly version?: unknown
}

/**
 * Asks statistics for an address.
 *
 * @param address - The whole address
 * @param init - The method, headers and body, for a write
 * @returns The status and text, or null where nothing answered
 */
async function ask(address: string, init?: RequestInit): Promise<StatisticsReply | null> {
  try {
    const response = await fetch(address, init)
    return { status: response.status, text: await response.text() }
  } catch {
    return null
  }
}

/**
 * The libraries a main plan measures: every publishable library whose current version statistics holds no measurement of.
 *
 * @param graph - The graph the plan is made from
 * @returns The projects, or null where statistics did not answer
 */
export function librariesToMeasure(graph: WorkspaceGraph): Promise<readonly string[] | null> {
  const libraries = [...graph.projects.values()].filter(isPublishable).map((project) => ({
    project: project.name,
    name: String(project.manifest?.name),
    version: String(project.manifest?.version),
  }))
  return unmeasuredLibraries(libraries, HOST_LAYOUT.statistics.service, async (address) => {
    const reply = await ask(address)
    if (reply === null) throw createError(`statistics did not answer ${address}`)
    return reply
  })
}

/**
 * Which libraries a plan measures the size of: on a main run those statistics holds no measurement of, on a pull request each
 * library whose build is planned, and nothing in the pre-push hook's plan.
 *
 * @param graph - The graph the plan is made from
 * @param run - Whether the plan is a main run's, and whether it is the hook's
 * @param summarise - Adds lines to the plan's summary
 * @returns The plan's option
 */
export async function measuredOf(graph: WorkspaceGraph, run: PlanRun, summarise: (lines: readonly string[]) => void): Promise<Measured> {
  const versions = run.main ? await librariesToMeasure(graph) : []
  if (versions === null)
    summarise(['> Statistics did not answer, so no library is measured; the next main run measures what this one could not.'])
  return { builds: !run.local && !run.main, versions: versions ?? [] }
}

/**
 * What settling a main run's `size` task takes: statistics, written to with the run's workload token, and the clock.
 *
 * @param host - The CI host, which gives the workload token, or null
 * @param readReport - Reads the report the task wrote
 * @returns The settlement's stand-ins for the process
 */
function settleDeps(host: CiHost | null, readReport: () => Buffer | null): SettleDeps {
  const { service, audience } = HOST_LAYOUT.statistics
  return {
    readReport,
    put: async (path, body) => {
      const token = host?.workloadToken ? await host.workloadToken(audience).catch(() => null) : null
      if (token === null) return null
      return ask(`${service}${path}`, {
        method: 'PUT',
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: createUint8Array(body),
      })
    },
    get: (path) => ask(`${service}${path}`),
    sleep: (ms) => createPromise<void>((resolve) => setTimeout(resolve, ms)),
  }
}

/** What kind of plan is made. */
export interface PlanRun {
  /** Whether it is a main run's. */
  readonly main: boolean
  /** Whether it is the pre-push hook's. */
  readonly local: boolean
}

/** What a leg does with its size tasks. */
export interface SizeTasks {
  /** Settles a task that ended: its outcome, a success for a `size` task whatever its process's end. */
  settle(task: PlanTask, ended: RunOutcome, log: string): Promise<RunOutcome>
  /** Prints, and adds to the run's summary, each warning and a pull request's comparisons. */
  end(): void
}

/**
 * The size tasks of a leg.
 *
 * @param planned - The plan the leg runs
 * @param projectRootOf - A project's root by its name, or null
 * @param context - The host, the log and the workspace
 * @returns What the leg does with each size task
 */
export function sizeTasks(planned: Plan, projectRootOf: (project: string) => string | null, context: SizeContext): SizeTasks {
  const { host, say, readText, summarise } = context
  const lines: string[] = []
  return {
    settle: async (task, ended, log) => {
      if (task.target !== PipelineTarget.Size) return ended
      const root = projectRootOf(task.project) ?? ''
      const manifest = parse(readText(posix.join(root, 'package.json')) ?? '{}') as Manifest
      const report = readText(posix.join('dist', 'size', root, 'report.json'))
      const end = { name: String(manifest.name), version: String(manifest.version), exitCode: ended.exitCode, log }
      const deps = settleDeps(host, () => (report === null ? null : Buffer.from(report)))
      const settled: SizeSettlement = planned.main ? await settleMainSize(end, deps) : await settlePullSize(end, deps)
      for (const notice of settled.notices) say(host?.log.annotation?.('notice', notice) ?? notice)
      for (const warning of settled.warnings) say(host?.log.annotation?.('warning', warning) ?? warning)
      lines.push(...settled.warnings.map((warning) => `> Warning: ${warning}`), ...settled.summary)
      return { ...ended, outcome: Outcome.Success, detail: null }
    },
    end: () => {
      if (lines.length === 0) return
      const summary = ['### Sizes', '', ...lines]
      for (const line of summary) say(line)
      summarise(summary)
    },
  }
}

/** How many libraries the backfill measures at once unless `--parallel` says. */
export const BACKFILL_PARALLEL = 2

/** How the backfill runs. */
export interface BackfillRun {
  /** Whether the versions are only listed, and nothing is measured or uploaded. */
  readonly dryRun: boolean
  /** How many libraries are measured at once. */
  readonly parallel: number
}

/**
 * The size backfill of a dispatched main run: of each publishable library, the newest releases statistics holds no measurement of in
 * the analyser's format, each measured by the `size` task with `--version` under the task's time limit, and settled as a main run's
 * `size` task is: its report uploaded with the run's workload token, or its failure recorded.
 *
 * @param graph - The workspace's graph, which names the publishable libraries and their roots
 * @param root - The workspace root, absolute
 * @param context - The host, the log and the workspace
 * @param run - Whether to measure, and how many libraries at once
 * @returns False where npm or statistics did not answer, so nothing could be chosen; true otherwise, whatever each version settled as
 */
export async function backfillSizes(graph: WorkspaceGraph, root: string, context: SizeContext, run: BackfillRun): Promise<boolean> {
  const { host, say, readText, summarise } = context
  const libraries = [...graph.projects.values()].filter(isPublishable)
  const selection = await backfillSelection(
    libraries.map((project) => ({ project: project.name, name: String(project.manifest?.name) })),
    { registry: NPM_REGISTRY, statistics: HOST_LAYOUT.statistics.service },
    BACKFILL_RELEASES,
    async (address) => {
      const reply = await ask(address)
      if (reply === null) throw createError(`nothing answered ${address}`)
      return reply
    }
  )
  if (selection === null) {
    say('npm or statistics did not answer, so no version is chosen')
    return false
  }
  for (const version of selection) say(`${version.name}@${version.version}`)
  say(`${selection.length} versions lack a report of format ${ANALYSER_FORMAT}`)
  if (run.dryRun) return true
  const rootOf = (project: string): string => libraries.find((library) => library.name === project)?.root ?? ''
  const tally = await runBackfill(selection, run.parallel, {
    measure: async (version) => {
      const command = ['node', '--import', ALIAS_HOOK, SIZE_SCRIPT, version.project, `--version=${version.version}`]
      // why: as for every task of a leg, the child holds none of the host's credentials; the upload happens here, after it exits
      const withhold = host?.credentialVariables ?? []
      const ended = await runCommand(command, { cwd: root, env: { CI: '1' }, withhold, timeoutMs: timeLimitMs(PipelineTarget.Size) })
      return { name: version.name, version: version.version, exitCode: ended.exitCode, log: ended.output }
    },
    settle: (version, end) => {
      const report = readText(posix.join('dist', 'size', rootOf(version.project), 'report.json'))
      return settleMainSize(
        end,
        settleDeps(host, () => (report === null ? null : Buffer.from(report)))
      )
    },
    notice: (line) => say(host?.log.annotation?.('notice', line) ?? line),
    warn: (line) => say(host?.log.annotation?.('warning', line) ?? line),
  })
  summarise([
    '### Size backfill',
    '',
    `${tally.measured} versions measured with the analyser of format ${ANALYSER_FORMAT}, ${tally.warnings.length} with a warning.`,
    ...(tally.warnings.length === 0 ? [] : ['', ...tally.warnings.map((warning) => `> Warning: ${warning}`)]),
  ])
  return true
}
