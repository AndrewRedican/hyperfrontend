/**
 * What the pipeline's commands write to the run-state service on a main run and a change run:
 * `open` opens the attempt, `plan` writes the plan and, on a main run, the graph the explorer draws,
 * each leg its reports as its tasks start and end and `finalize` again from the file a stopped leg
 * left, and `close` ends the attempt after sending every leg's reports again, with the phase that what
 * others report on the run's commit comes to. On a main run, `open` and
 * `close` also ask the host which change request the commit merged. Off a CI host, on a run
 * that is neither, or in a job that may not ask for a workload token, nothing is written. What the
 * pipeline asks of the service, the planned commits and a change request's earlier runs, needs no credential.
 *
 * @module bin/run-state
 */

import type { Capability, ChangeRequests, CiHost, HostJob } from '@hyperfrontend/forge'
import type { AttemptRef, ChangeLink, GraphDocument, RunHeader } from '@hyperfrontend/forge/runs'
import type { Envelope, GraphBody } from '@hyperfrontend/workspace/graph'
import type { RunReport } from '../src/pipeline/environment'
import type { RunOutcome } from '../src/pipeline/execute'
import type { Environment, Plan, PlanTask, RunResults } from '../src/pipeline/model'
import type { PortableVerdict } from '../src/pipeline/portable'
import type { EarlierReads } from '../src/run-state/earlier'
import type { OtherCheck } from '../src/run-state/other-checks'
import type { AttemptWriter } from '../src/run-state/writer'
import { execFileSync } from 'node:child_process'
import { runStateClient } from '@hyperfrontend/forge/runs/client'
import { dateNow } from '@hyperfrontend/immutable-api-utils/built-in-copy/date'
import { parse } from '@hyperfrontend/immutable-api-utils/built-in-copy/json'
import { createMap } from '@hyperfrontend/immutable-api-utils/built-in-copy/map'
import { HOST_LAYOUT } from '../src/host/layout'
import { explorerDocument } from '../src/pipeline/explorer'
import { PORTABLE_VERDICT } from '../src/pipeline/portable'
import { pause } from '../src/pipeline/siblings'
import { portablePhaseOf } from '../src/run-state/close'
import { withCoverage } from '../src/run-state/coverage'
import { withheldVariables } from '../src/run-state/credentials'
import { mergesOf } from '../src/run-state/merges'
import { OTHER_CHECKS_INTERVAL_MS, OTHER_CHECKS_LIMIT_MS, otherChecksPhase } from '../src/run-state/other-checks'
import { targetSettingsOf } from '../src/run-state/targets'
import { attemptRefOf, graphDocumentOf, runHeaderOf, runPlanOf } from '../src/run-state/wire'
import { closeAttempt, endLeg, legReport, openAttempt, sendLeg, undeliveredLines } from '../src/run-state/writer'
import { STOP_SIGNALS } from './pipeline-options'

/** Where the pipeline keeps its files, workspace-relative. */
const PIPELINE_DIRECTORY = '.hf/pipeline'

/** The CI host as the run-state commands read it: the contract, the title a change run's header carries, and what others report on a commit. */
export interface RunStateHost extends CiHost {
  /** The title of the change request the run checks, as the host handed it when the run started. Null on any other run and where the host hands none. */
  readonly changeTitle: string | null
  /** Reads the checks on a commit that are no job of the given run. Null where the host cannot be asked. */
  readonly otherChecks: ((commit: string, run: string) => Promise<readonly OtherCheck[]>) | null
}

/** What the commands share with the pipeline's command line. */
export interface RunStateContext {
  /** The workspace root, absolute. */
  readonly root: string
  /** The CI host the process runs on, or null. */
  readonly host: RunStateHost | null
  /** Writes a line of the job's log. */
  readonly say: (line: string) => void
  /** Writes a notice. */
  readonly notice: (message: string) => void
  /** Reads a workspace-relative file, or answers null where it is absent. */
  readonly readText: (path: string) => string | null
  /** The host's change requests, which a main run asks which change request its commit merged. */
  readonly changes: Capability<ChangeRequests>
}

/** The run's report as an option of the environment's run: absent where nothing is written. */
interface LegReportOption {
  /** What the run says as it goes. */
  readonly report?: RunReport
}

/** What a leg's run asks of the run-state commands. */
export interface LegRunState {
  /** A project's root, from the graph the plan job hands every leg, or null. */
  projectRootOf(project: string): string | null
  /** The names a task's environment leaves out. */
  withheldOf(task: PlanTask): readonly string[]
  /** A task's outcome with the coverage it measured, read as its process exits. */
  measured(task: PlanTask, outcome: RunOutcome): RunOutcome
  /** The report the run makes as it goes, none where nothing is written. */
  reportOf(environment: Environment): LegReportOption
  /** Says how the leg ended and waits for every write. */
  end(results: RunResults): Promise<void>
}

/** The run-state writer of a run's job, with the write of the graph the plan was made from. */
interface MainWriter extends AttemptWriter {
  /** Writes the graph, or null where the client may not write. */
  readonly putGraph: ((ref: AttemptRef, document: GraphDocument) => Promise<void>) | null
}

/** The run-state commands of the pipeline's command line. */
export interface RunStateCommands {
  /** Opens the attempt of a main run or a change run. */
  open(main: boolean): Promise<void>
  /** Writes a plan, and on a main run the explorer's graph of the workspace it was made from where the service takes its size. */
  writePlan(planned: Plan): Promise<void>
  /** What a leg's run of a plan needs. */
  legOf(planned: Plan): LegRunState
  /** Sends a stopped leg's reports again from its file. */
  resendLeg(results: RunResults, main: boolean): Promise<void>
  /** Ends the attempt of a main run or a change run. */
  close(main: boolean, planPath: string): Promise<void>
  /** Of the given commits, those a main run published a plan for. */
  planned(commits: readonly string[]): Promise<readonly string[]>
  /** What a change run's plan asks the service of the change request's earlier runs. */
  readonly reads: EarlierReads
}

/**
 * The run-state commands, on the pipeline's host and workspace.
 *
 * @param context - The workspace, the host and where lines go
 * @returns What `open`, `plan`, `run`, `finalize` and `close` call
 */
export function runStateCommands(context: RunStateContext): RunStateCommands {
  const { root, host, say, notice, readText, changes } = context
  const readJson = <Value>(path: string): Value | null => {
    const text = readText(path)
    return text === null ? null : (parse(text) as Value)
  }

  const { service, tenant, host: name, audience } = HOST_LAYOUT.runState
  const reader = runStateClient({ service, tenant, host: name, audience, ciHost: null })

  const writerOf = (main: boolean): MainWriter | null => {
    // why: a run that is neither a main run nor a change run, such as a dispatch of another pipeline, has no grant to write with
    if (host === null || (!main && host.run.change === null)) return null
    const client = runStateClient({ service, tenant, host: name, audience, ciHost: host, notice })
    if (client.write === null) {
      notice('the run state is not written: this job may not ask for a workload token')
      return null
    }
    return { writer: client.write, ref: attemptRefOf(name, host.run), putGraph: client.putGraph }
  }

  const headerOf = (run: CiHost['run'], merges: ChangeLink | null = null): RunHeader => {
    let title: string | null = null
    try {
      title = execFileSync('git', ['log', '-1', '--format=%s', run.commit], { cwd: root, encoding: 'utf8' }).trim() || null
    } catch {
      // why: a checkout without the commit still opens the attempt, with no title
    }
    return runHeaderOf(run, title, host?.changeTitle ?? null, dateNow(), merges)
  }

  const settle = async (target: AttemptWriter | null): Promise<void> => {
    if (target === null) return
    for (const line of undeliveredLines(await target.writer.settle())) say(host?.log.annotation?.('warning', line) ?? line)
  }

  const runOf = (): CiHost['run'] => (host as CiHost).run

  // why: only a main run's commit is a merge, and a leg sends null: the service fills the link in from the first open that carries one
  const mergesOfRun = async (main: boolean): Promise<ChangeLink | null> => (main ? mergesOf(changes, runOf().commit, notice) : null)

  return {
    open: async (main) => {
      const target = writerOf(main)
      if (target === null) return
      openAttempt(target, headerOf(runOf(), await mergesOfRun(main)), null)
      await settle(target)
    },
    writePlan: async (planned) => {
      const target = writerOf(planned.main)
      if (target === null) return
      openAttempt(target, headerOf(runOf()), runPlanOf(planned, target.ref.host))
      // why: only a main run's token may write the graph, and a refused write would stop the change run's writes too
      if (planned.main) {
        const envelope = readJson<Envelope<GraphBody>>('.hf/graph/graph.json')
        const { commit } = runOf()
        const generatedAt = dateNow()
        const graph = envelope === null ? null : graphDocumentOf(explorerDocument(envelope.body, commit, generatedAt), commit, generatedAt)
        if (graph === null) notice('the graph is not written: it is absent or heavier than the run-state service takes')
        else void target.putGraph?.(target.ref, graph)
      }
      await settle(target)
    },
    legOf: (planned) => {
      const envelope = readJson<Envelope<GraphBody>>(`${PIPELINE_DIRECTORY}/graph.json`)
      const roots = createMap((envelope?.body.projects ?? []).map((project) => [project.name, project.root] as const))
      const projectRootOf = (project: string): string | null => roots.get(project) ?? null
      const settingsOf = (projectRoot: string, target: string): ReturnType<typeof targetSettingsOf> =>
        targetSettingsOf(readText, projectRoot, target)
      const target = writerOf(planned.main)
      if (target !== null) openAttempt(target, headerOf(runOf()), runPlanOf(planned, target.ref.host))
      return {
        projectRootOf,
        withheldOf: (task) => {
          const projectRoot = projectRootOf(task.project)
          return withheldVariables({
            credentialVariables: host?.credentialVariables ?? [],
            provenanceVariables: HOST_LAYOUT.provenanceVariables,
            executor: projectRoot === null ? null : settingsOf(projectRoot, task.target).executor,
            main: planned.main,
          })
        },
        measured: (task, outcome) => withCoverage(task, outcome, { root, projectRootOf, settingsOf }),
        reportOf: (environment) => (target === null ? {} : { report: legReport(target, environment, process.version) }),
        end: async (results) => {
          if (target !== null) endLeg(target, results, process.version)
          await settle(target)
        },
      }
    },
    resendLeg: async (results, main) => {
      const target = writerOf(main)
      if (target !== null) sendLeg(target, results, process.version)
      await settle(target)
    },
    close: async (main, planPath) => {
      const target = writerOf(main)
      if (target === null) return
      const planned = readJson<Plan>(planPath)
      const results = (planned?.environments ?? []).flatMap((environment) => {
        const found = readJson<RunResults>(`${PIPELINE_DIRECTORY}/results-${environment}.json`)
        return found === null ? [] : [found]
      })
      let jobs: readonly HostJob[] | null = null
      try {
        jobs = (await host?.jobs?.()) ?? null
      } catch (error) {
        notice(`the run's jobs could not be listed: ${error instanceof Error ? error.message : String(error)}`)
      }
      // why: the wait for the other checks below can take minutes, and a phase whose job the host gives no end ended when the jobs were listed
      const readAt = dateNow()
      const merges = await mergesOfRun(main)
      const { commit, id } = runOf()
      const readOthers = host?.otherChecks ?? null
      // why: a job told to stop, as when a newer push cancels its run, has seconds left: enough to end the attempt, and none to wait for anyone's check
      const stopped = new AbortController()
      for (const signal of STOP_SIGNALS)
        process.once(signal, () => {
          say(`received ${signal}: ending the attempt now, whatever other checks still run`)
          stopped.abort()
        })
      const otherChecks =
        readOthers === null
          ? null
          : await otherChecksPhase({
              read: () => readOthers(commit, id),
              // why: the other checks of a change's commit end minutes after its run, and whoever reads the change waits for all of them; a main run ends its attempt as soon as its own jobs have ended
              wait: !main,
              intervalMs: OTHER_CHECKS_INTERVAL_MS,
              limitMs: OTHER_CHECKS_LIMIT_MS,
              now: dateNow,
              sleep: pause,
              signal: stopped.signal,
              say,
              notice,
              phase: HOST_LAYOUT.otherChecksPhase,
              runPages: HOST_LAYOUT.runState.runPages,
            })
      const end = closeAttempt(target, {
        header: headerOf(runOf(), merges),
        plan: planned === null ? null : runPlanOf(planned, target.ref.host),
        results,
        jobs,
        layout: { phases: HOST_LAYOUT.phases, watched: HOST_LAYOUT.watchedJobs },
        otherChecks,
        portable: portablePhaseOf(readJson<PortableVerdict>(PORTABLE_VERDICT), HOST_LAYOUT.portablePhase),
        node: process.version,
        readAt,
      })
      say(`run state: the attempt ended ${end.outcome}`)
      await settle(target)
    },
    planned: (commits) => reader.planned(commits),
    reads: reader,
  }
}
