/**
 * The pipeline's side of the `size` target: which libraries a main plan measures, asked of the
 * statistics service, and what a leg does once a `size` task's process exits, before its slot
 * starts another task: the upload or the failure record of a main run, the comparison of a pull
 * request, and an outcome of success however the process ended.
 *
 * @module bin/size-tasks
 */

import type { CiHost } from '@hyperfrontend/forge'
import type { WorkspaceGraph } from '@hyperfrontend/workspace/graph'
import type { RunOutcome } from '../src/pipeline/execute'
import type { Measured } from '../src/pipeline/fold'
import type { Plan, PlanTask } from '../src/pipeline/model'
import type { SizeSettlement, StatisticsReply } from '../src/size/settle'
import { posix } from 'node:path'
import { createError } from '@hyperfrontend/immutable-api-utils/built-in-copy/error'
import { parse } from '@hyperfrontend/immutable-api-utils/built-in-copy/json'
import { createPromise } from '@hyperfrontend/immutable-api-utils/built-in-copy/promise'
import { setTimeout } from '@hyperfrontend/immutable-api-utils/built-in-copy/timers'
import { createUint8Array } from '@hyperfrontend/immutable-api-utils/built-in-copy/typed-arrays'
import { HOST_LAYOUT } from '../src/host/layout'
import { PipelineTarget } from '../src/pipeline/commands'
import { isPublishable } from '../src/pipeline/fold'
import { Outcome } from '../src/pipeline/model'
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
  const { service, audience } = HOST_LAYOUT.statistics
  const lines: string[] = []
  const put = async (path: string, body: Buffer): Promise<StatisticsReply | null> => {
    const token = host?.workloadToken ? await host.workloadToken(audience).catch(() => null) : null
    if (token === null) return null
    return ask(`${service}${path}`, {
      method: 'PUT',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: createUint8Array(body),
    })
  }
  return {
    settle: async (task, ended, log) => {
      if (task.target !== PipelineTarget.Size) return ended
      const root = projectRootOf(task.project) ?? ''
      const manifest = parse(readText(posix.join(root, 'package.json')) ?? '{}') as Manifest
      const report = readText(posix.join('dist', 'size', root, 'report.json'))
      const end = { name: String(manifest.name), version: String(manifest.version), exitCode: ended.exitCode, log }
      const deps = {
        readReport: () => (report === null ? null : Buffer.from(report)),
        put,
        get: (path: string) => ask(`${service}${path}`),
        sleep: (ms: number) => createPromise<void>((resolve) => setTimeout(resolve, ms)),
      }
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
