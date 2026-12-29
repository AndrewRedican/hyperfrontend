/**
 * Plans and runs the pipeline. Usage, from the workspace root:
 * `node --import ./libs/workspace/src/hooks/index.ts tools/pipeline/bin/pipeline.ts <command>`, or
 * `npx hf run tool-pipeline:pipeline <command>`, where the command is
 * `plan [--base <ref> | --planned-base] [--head <ref>] [--all] [--fallback-all] [--main] [--catch-up] [--new-names] [--inherit | --inherit-from <dir>] [--no-inherit] [--out <file>] [--summary] [--hand-off] [--checks] [--force]`,
 * `run [--plan <file>] [--environment linux|windows|macos] [--parallel <n>] [--heavy <n>] [--local] [--no-inherit] [--results <file>] [--summary] [--checks] [--wait-for <job>[,<job>]]`,
 * `finalize [--environment linux|windows|macos] [--summary]`, `open [--main]`, `close [--main]`, `verdict --require <job>[,<job>]`,
 * `graph-state [--expect <digest>]`, `portable`, `tag`, `release [--lookback <n>]`, `dispatch-native --tags <tag>[,<tag>]`, `budget`, `cla`,
 * `version-check [--base <ref>] [--head <ref>]`, `attach --tag <tag> <file> [<file> ...]`,
 * `affected --target <target> [--base <ref>] [--head <ref>] [--json|--explain|--projects]`,
 * `summary --results <file> [--plan <file>] [--summary]`,
 * `rehearse [--plan <file> | --from <dir> | --main --all] [--fail <leg>:<task>]... [--stop <leg>:<task>]... [--lose <leg>]...`,
 * `compare --left <dir> --right <dir>`, `gate [--plan <file>] [--summary]`, `size-backfill [--parallel <n>] [--dry-run] [--summary]` or
 * `trust [<project> ...] [--dry-run]`.
 *
 * @module bin/pipeline
 */

import type { ChangeSet, WorkspaceGraph } from '@hyperfrontend/workspace/graph'
import type { CheckRecords, ChainChecks } from '../src/pipeline/checks'
import type { Environment, Plan, RunResults } from '../src/pipeline/model'
import type { PreviousSource } from '../src/pipeline/previous'
import type { Affected } from './affected'
import { execFileSync } from 'node:child_process'
import { copyFileSync, existsSync, readFileSync } from 'node:fs'
import { availableParallelism, totalmem } from 'node:os'
import { join } from 'node:path'
import { parseArgs } from 'node:util'
import { dateNow } from '@hyperfrontend/immutable-api-utils/built-in-copy/date'
import { createError } from '@hyperfrontend/immutable-api-utils/built-in-copy/error'
import { stringify } from '@hyperfrontend/immutable-api-utils/built-in-copy/json'
import { isInteger } from '@hyperfrontend/immutable-api-utils/built-in-copy/number'
import { keys } from '@hyperfrontend/immutable-api-utils/built-in-copy/object'
import { findUpwardWhere } from '@hyperfrontend/project-scope/core'
import { baseRecords, buildState, changeSet, formatAffected } from '@hyperfrontend/workspace/graph'
import { createTerminal, taskLogPath } from '@hyperfrontend/workspace/progress'
import { githubActions } from '../src/host/github/actions'
import { githubChanges } from '../src/host/github/change-requests'
import { githubCheckRuns } from '../src/host/github/check-runs'
import { chainChecks } from '../src/pipeline/checks'
import { PipelineTarget, timeLimitMs } from '../src/pipeline/commands'
import { runEnvironmentPlan } from '../src/pipeline/environment'
import { executeTask, runCommand } from '../src/pipeline/execute'
import { closeStopped, settleChecks } from '../src/pipeline/finalize'
import { acceptInheritance } from '../src/pipeline/inherit'
import { PLAN_CHECK_NAME, planCheckOutput } from '../src/pipeline/live'
import { runLocalPlan } from '../src/pipeline/local'
import { environmentOf, Outcome } from '../src/pipeline/model'
import { createPlan } from '../src/pipeline/plan'
import { resolvePlannedBase } from '../src/pipeline/planned-base'
import { PORTABLE_VARIABLE, portablePathOf, withPortable } from '../src/pipeline/portable'
import { inheritFrom, previousSources, sourceAt } from '../src/pipeline/previous'
import { behindGate, publishGate } from '../src/pipeline/publish-gate'
import { npmProbe, registryDrift } from '../src/pipeline/registry'
import { planSummary, runSummary } from '../src/pipeline/report'
import { runIdentity, testedOrNull } from '../src/pipeline/tested'
import { affectedOf } from './affected'
import { baseOfChange, earlierOf } from './earlier'
import { jobCommands } from './jobs'
import {
  DEFAULT_LOOKBACK,
  HEAVY_MEMORY_BYTES,
  INHERIT_OFF,
  NO_COMMIT,
  PIPELINE_OPTIONS,
  SIBLING_INTERVAL_MS,
  SIBLING_TIMEOUT_MS,
  STOP_SIGNALS,
  USAGE,
} from './pipeline-options'
import { hostLegResults, replayCommands } from './replay'
import { runStateCommands } from './run-state'
import { BACKFILL_PARALLEL, backfillSizes, measuredOf, sizeTasks } from './size-tasks'
import { trustCommands } from './trust'
import { workspaceFiles } from './workspace-files'

/** Where the pipeline keeps its files, workspace-relative. */
const PIPELINE_DIRECTORY = '.hf/pipeline'

/** Where the tasks' logs are written, workspace-relative. */
const LOG_DIRECTORY = `${PIPELINE_DIRECTORY}/logs`

/** Where the tasks of a leg record the outputs that must be the same on every platform, workspace-relative. */
const PORTABLE_DIRECTORY = `${PIPELINE_DIRECTORY}/portable`

const { values, positionals } = parseArgs({ options: PIPELINE_OPTIONS, allowPositionals: true })
const root = findUpwardWhere(process.cwd(), (directory) => existsSync(join(directory, 'hf.json')))
if (root === null) throw createError('run from inside the workspace: no hf.json above the working directory')
const [command] = positionals
// context: the composition root: the CI host the process runs on, or null on a developer's machine
const { value: host } = githubActions(process.env, fetch)
// context: the change requests of the repository the job runs for; nothing is asked until a command calls a member
const changeRequests = githubChanges(process.env, fetch)

/**
 * Writes a line to standard output.
 *
 * @param line - The text, without its newline
 */
function say(line: string): void {
  process.stdout.write(`${line}\n`)
}

/**
 * Writes a notice: an annotation the CI host lists apart, or a plain line off a host.
 *
 * @param message - What the notice says
 */
function notice(message: string): void {
  say(host?.log.annotation?.('notice', message) ?? message)
}

/**
 * Appends lines to the run's summary when asked for and the CI host shows one.
 *
 * @param lines - The Markdown lines
 */
function summarise(lines: readonly string[]): void {
  if (values.summary) host?.summary?.(`${lines.join('\n')}\n\n`)
}

const { resolvePath, readText, writeJson, readJsonFile, readJsonIfPresent } = workspaceFiles(root)
const runState = runStateCommands({ root, host, say, notice, readText, changes: changeRequests })
const jobs = jobCommands({ root, host, say, readText, changes: changeRequests })
const replay = replayCommands({ root, host, say, summarise, planNow: () => plan(true) })
const trust = trustCommands({ root, host, say, summarise, graphOf })
const affected = (target: string): Affected =>
  affectedOf({ root, graph: graphOf(), base: values.base ?? 'main', head: values.head ?? null, target })

/**
 * Whether a revision exists and is an ancestor of the head.
 *
 * @param revision - A commit, branch or tag name
 * @returns True when `git merge-base --is-ancestor` agrees
 */
function isAncestor(revision: string): boolean {
  try {
    execFileSync('git', ['merge-base', '--is-ancestor', revision, 'HEAD'], { cwd: root as string, stdio: 'ignore' })
    return true
  } catch {
    return false
  }
}

/**
 * The change set of the command line, or null for a full plan.
 *
 * @param local - Whether the base defaults to `origin/main` and the head to the working tree
 * @returns The change set, or null
 */
async function changesOf(local: boolean): Promise<ChangeSet | null> {
  if (values.all) return null
  const base = values['planned-base']
    ? await resolvePlannedBase({ root: root as string, planned: runState.planned, report: say, notice })
    : (values.base ?? baseOfChange(host) ?? (local ? 'origin/main' : 'main'))
  if (base === null) return null
  if (values['fallback-all'] && !isAncestor(base)) {
    say(`${base} is not an ancestor of HEAD: planning everything`)
    return null
  }
  return changeSet(root as string, base, values.head ?? null)
}

/**
 * The graph of the working tree, from the persisted state; how the state was built goes to
 * standard error, so standard output carries only the command's result.
 *
 * @returns The graph of the working tree
 */
function graphOf(): WorkspaceGraph {
  const { graph, outcome } = buildState(root as string, { force: values.force })
  process.stderr.write(`graph state ${outcome.plan.mode}: ${outcome.plan.reparse.length} files parsed\n`)
  return graph
}

/**
 * The environment the command line names, else the one this machine is.
 *
 * @returns Linux, Windows or macOS
 */
function environmentOfRun(): Environment {
  return (values.environment as Environment | undefined) ?? environmentOf(process.platform)
}

/**
 * Where the results of an environment are written, workspace-relative.
 *
 * @param environment - Linux, Windows or macOS
 * @returns The `--results` of the command line, else the file under the pipeline directory
 */
function resultsPathOf(environment: Environment): string {
  return values.results ?? `${PIPELINE_DIRECTORY}/results-${environment}.json`
}

/**
 * Whether the command line or the environment asks for every task to run.
 *
 * @returns True under `--no-inherit` or `HF_PIPELINE_INHERIT=0`
 */
function inheritOff(): boolean {
  return values['no-inherit'] || process.env['HF_PIPELINE_INHERIT'] === INHERIT_OFF
}

/**
 * The earlier results the plan may inherit from: for the hook, what the last run on this machine
 * left; for a workflow, the directory `--inherit-from` names.
 *
 * @param local - Whether the plan is the hook's
 * @returns The sources, or null when the command line asks for no inheritance
 */
async function previousOf(local: boolean): Promise<PreviousSource[] | null> {
  if (inheritOff()) return null
  if (!local && values.inherit) return earlierOf({ host, reads: runState.reads, say })
  if (!local) return values['inherit-from'] === undefined ? null : previousSources(resolvePath(values['inherit-from']), dateNow())
  if (values.all || values.main) return null
  const source = sourceAt(resolvePath(resultsPathOf(environmentOfRun())), environmentOfRun(), dateNow())
  // why: a plain run of an older or edited plan file writes the same path, and its tested tree is the plan's, not surely the tree its tasks ran on
  return source === null || !source.local ? [] : [source]
}

/**
 * Plans the change of the command line, and marks the tasks that keep the outcome of an earlier
 * run when the command line allows it.
 *
 * @param local - Whether the plan is the hook's
 * @returns The chains and skips of the change
 */
async function plan(local: boolean): Promise<Plan> {
  if ((values['inherit-from'] !== undefined || values.inherit) && (values.main || values.all))
    throw createError(
      '--inherit and --inherit-from cannot be combined with --main or --all: a plan that publishes or runs everything inherits nothing'
    )
  const graph = graphOf()
  const changes = await changesOf(local)
  const drift =
    values.main && values['catch-up']
      ? await registryDrift(graph.projects.values(), npmProbe({ cwd: root as string, run: runCommand }))
      : []
  const measured = await measuredOf(graph, { main: values.main, local }, summarise)
  const created = createPlan({ graph, changes, main: values.main, drift, measured, ...baseRecords(root as string, changes) })
  const tested = testedOrNull(root as string, host?.run.change?.checkout === 'merged', say)
  const previous = await previousOf(local)
  if (tested === null) return created
  if (previous === null) return { ...created, tested }
  // why: a local run executes one environment, so only that one has anything to inherit
  const environments = local ? [environmentOfRun()] : undefined
  return inheritFrom({ root: root as string, graph, plan: { ...created, tested }, previous, environments, report: say })
}

/**
 * Shows the plan as the `pipeline plan` item when asked for and possible. The item is shown
 * ended at once, so a cancel or a lost answer never leaves it running.
 *
 * @param planned - The plan published
 * @returns Resolves when the item is shown, or at once when it cannot be
 */
async function publishPlan(planned: Plan): Promise<void> {
  if (!values.checks) return
  const { value: sink, reason } = githubCheckRuns(process.env, fetch)
  const commit = commitOf()
  if (sink === null || commit === undefined) {
    notice(`the plan check run is off: ${reason ?? NO_COMMIT}`)
    return
  }
  try {
    const view = planCheckOutput(planned)
    await sink.show({ commit, name: PLAN_CHECK_NAME, state: 'success', url: host?.run.url ?? null, ...view })
  } catch (error) {
    notice(`the plan check run is off: ${error instanceof Error ? error.message : String(error)}`)
  }
}

/**
 * Writes the plan, its summary and the workflow outputs.
 *
 * @param planned - What the change selected
 * @param out - Where the plan goes, workspace-relative
 */
function emitPlan(planned: Plan, out: string): void {
  writeJson(out, planned)
  const lines = planSummary(planned)
  for (const line of lines) say(line)
  summarise(lines)
  if (values['hand-off'] && host !== null) {
    host.fanOut(planned.environments)
    host.handOff({ 'has-work': planned.chains.length > 0 ? 'true' : 'false' })
    // why: every leg plans nothing again, so the graph the plan was made from goes with it
    if (existsSync(resolvePath('.hf/graph/graph.json')))
      copyFileSync(resolvePath('.hf/graph/graph.json'), resolvePath(`${PIPELINE_DIRECTORY}/graph.json`))
  }
}

/**
 * The commit the run's state belongs to: the head of the change request on a change run.
 *
 * @returns The CI host's commit of the run, or undefined off a host
 */
function commitOf(): string | undefined {
  return host?.run.commit
}

/**
 * What a deploy task is told of the commit it deploys: the CI host's commit of the run, which the
 * deploy builds rather than whatever the branch holds by then.
 *
 * @param target - The task's target
 * @returns The variable for a deploy task on a CI host, else nothing
 */
function deployCommitOf(target: string): Readonly<Record<string, string>> {
  return target === PipelineTarget.Deploy && host !== null ? { HF_DEPLOY_COMMIT: host.run.commit } : {}
}

/**
 * Where the check runs of an environment are recorded, workspace-relative.
 *
 * @param environment - Linux, Windows or macOS
 * @returns The path under the pipeline directory
 */
function checksPath(environment: Environment): string {
  return `${PIPELINE_DIRECTORY}/checks-${environment}.json`
}

/**
 * The check-run hooks of the run, when asked for and possible; the check runs created are
 * recorded beside the results so a killed run can still settle them.
 *
 * @param environment - The environment the run is of
 * @returns The hooks, or null
 */
function checksOf(environment: Environment): ChainChecks | null {
  if (!values.checks) return null
  const { value: sink, reason } = githubCheckRuns(process.env, fetch)
  const commit = commitOf()
  if (sink === null || commit === undefined) {
    notice(`check runs are off: ${reason ?? NO_COMMIT}`)
    return null
  }
  return chainChecks(sink, commit, notice, (records) => writeJson(checksPath(environment), records), host?.run.url ?? null)
}

/**
 * Runs the chains of one environment: the publishes behind the sibling environments' gates, each
 * task under the time limit of its target, a signal to the process saying so at once, stopping
 * what runs and cancelling what has not started.
 *
 * @param planned - The plan
 * @param environment - Which environment's chains run
 * @param parallel - How many tasks run at once
 * @param heavy - How many of them may be heavy
 * @param resultsPath - Where the results are written, before anything runs when tasks inherit and after every task that ends
 * @returns The results
 */
async function runEnvironment(
  planned: Plan,
  environment: Environment,
  parallel: number,
  heavy: number,
  resultsPath: string
): Promise<RunResults> {
  const controller = new AbortController()
  const stop = (signal: NodeJS.Signals): void => {
    // why: said before anything else, so a log that ends here still tells a run that was told to stop from one that never was
    say(`received ${signal}: stopping the running tasks and cancelling the rest`)
    controller.abort()
  }
  for (const signal of STOP_SIGNALS) process.once(signal, stop)
  say(`${environment}: ${parallel} tasks at once, ${heavy} of them heavy`)
  const gate = publishGate({
    plan: planned,
    legs: (values['wait-for'] ?? '').split(',').filter((name) => name !== ''),
    fetchJobs: host?.jobs ?? null,
    // why: the results a leg's own run wrote are what says how each of its chains ended; the host's list of jobs says only how the whole leg did
    readResults: hostLegResults(),
    report: say,
    timeoutMs: SIBLING_TIMEOUT_MS,
    intervalMs: SIBLING_INTERVAL_MS,
    signal: controller.signal,
  })
  const leg = runState.legOf(planned)
  const shared = { root: root as string, logDirectory: LOG_DIRECTORY, signal: controller.signal }
  const sizes = sizeTasks(planned, leg.projectRootOf, { host, say, readText, summarise })
  const results = await runEnvironmentPlan({
    plan: planned,
    environment,
    parallel,
    heavy,
    run: behindGate(gate, controller.signal, async (task) => {
      const portable = resolvePath(portablePathOf(task.id, PORTABLE_DIRECTORY))
      const env = { CI: '1', [PORTABLE_VARIABLE]: portable, ...deployCommitOf(task.target) }
      // why: the limit starts here, after the gate, so a publish's wait for the sibling environments is not counted
      const ended = await executeTask(task, { ...shared, env, withhold: leg.withheldOf(task), timeoutMs: timeLimitMs(task.target) })
      // why: read as the process exits and before the slot starts another task, so no later task of the slot changes the file first
      return sizes.settle(task, withPortable(leg.measured(task, ended), portable), ended.log === null ? '' : (readText(ended.log) ?? ''))
    }),
    readLog: (path) => readFileSync(join(root as string, path), 'utf8'),
    checks: checksOf(environment),
    say,
    write: (snapshot) => writeJson(resultsPath, snapshot),
    log: host?.log ?? null,
    identity: runIdentity(host?.run ?? null, commitOf()),
    jobUrl: host?.run.jobUrl ?? null,
    node: process.version,
    now: dateNow,
    signal: controller.signal,
    ...leg.reportOf(environment),
  })
  for (const signal of STOP_SIGNALS) process.off(signal, stop)
  await leg.end(results)
  sizes.end()
  return results
}

/**
 * Runs the plan of the command line, or with `--local` the hook's: the change planned here and
 * run in stages behind the progress view, one task at a time unless the command line affords more.
 */
async function run(): Promise<void> {
  const environment = environmentOfRun()
  const resultsPath = resultsPathOf(environment)
  const heavy = totalmem() < HEAVY_MEMORY_BYTES ? 1 : Number(values.heavy ?? (values.local ? 1 : 2))
  const read = values.local ? await plan(true) : readJsonFile<Plan>(values.plan ?? `${PIPELINE_DIRECTORY}/plan.json`)
  const planned = acceptInheritance(read, environment, { node: process.version, off: inheritOff() }, say)
  const controller = new AbortController()
  if (values.local) for (const signal of STOP_SIGNALS) process.once(signal, () => controller.abort())
  const shared = { root: root as string, logDirectory: LOG_DIRECTORY, env: { CI: '1' }, signal: controller.signal }
  const results = values.local
    ? await runLocalPlan({
        plan: planned,
        environment,
        parallel: Number(values.parallel ?? 1),
        heavy,
        run: (task) => executeTask(task, { ...shared, timeoutMs: timeLimitMs(task.target) }),
        readLog: (path) => readFileSync(join(root as string, path), 'utf8'),
        terminal: createTerminal(process.stdout, process.env),
        now: dateNow,
        signal: controller.signal,
        node: process.version,
      })
    : await runEnvironment(planned, environment, Number(values.parallel ?? availableParallelism()), heavy, resultsPath)
  writeJson(resultsPath, results)
  const lines = values.local ? [] : runSummary(results, planned)
  for (const line of lines) say(line)
  if (!values.local) summarise(lines)
  process.exitCode = results.tasks.every((task) => task.outcome === Outcome.Success) ? 0 : 1
}

/**
 * Settles what a run of this environment left behind: the check runs it created and never
 * completed, and, when the run did not end, the tasks it was running, each ended as cancelled, the
 * leg's end, and the summary of the tasks.
 */
async function finalize(): Promise<void> {
  const environment = environmentOfRun()
  const resultsPath = resultsPathOf(environment)
  const left = readJsonIfPresent<RunResults>(resultsPath)
  // why: a task that waited at the gate when the job stopped had started and written no log
  const logOf = (id: string): string | null =>
    existsSync(resolvePath(taskLogPath(id, LOG_DIRECTORY))) ? taskLogPath(id, LOG_DIRECTORY) : null
  const results = left === null || left.complete ? left : closeStopped(left, dateNow(), logOf)
  const planned = readJsonIfPresent<Plan>(values.plan ?? `${PIPELINE_DIRECTORY}/plan.json`)
  const records = readJsonIfPresent<CheckRecords>(checksPath(environment)) ?? {}
  const open = keys(records).filter((name) => records[name]?.completed === false)
  if (results?.complete === true && open.length === 0) {
    say('the run ended on its own; nothing to settle')
    return
  }
  if (results !== null && !results.complete) {
    // why: the job that ends the attempt sends the leg again from this file, and a task report that differs after the leg's end marks the leg as contradicted
    writeJson(resultsPath, results)
    // why: a leg stopped before its end said so to no one, so its reports go again from the file it left, each task's end before the leg's
    await runState.resendLeg(results, planned?.main === true)
    const lines = [
      '> The run did not end; the tasks below had ended when it stopped, or were running and are shown cancelled.',
      '',
      ...runSummary(results, planned),
    ]
    for (const line of lines) say(line)
    summarise(lines)
  }
  if (open.length === 0) return
  const { value: sink, reason } = githubCheckRuns(process.env, fetch)
  const commit = commitOf()
  if (sink === null || commit === undefined) {
    notice(`${open.length} check runs stay in progress: ${reason ?? NO_COMMIT} to settle them with`)
    return
  }
  const settlement = await settleChecks({ records, plan: planned, results, sink, commit })
  writeJson(checksPath(environment), settlement.records)
  for (const { name, conclusion } of settlement.settled) say(`settled ${name} as ${conclusion}`)
  // why: check runs are best-effort, so one the API will not complete is said and never fails the job, whose result is its tasks'
  if (settlement.unsettled.length > 0) notice(`${settlement.unsettled.length} check runs stay in progress: ${settlement.reason}`)
}

/**
 * Reports an error the command ended with and fails the process.
 *
 * @param error - What was thrown
 */
function fail(error: unknown): void {
  process.stderr.write(`${error instanceof Error ? (error.stack ?? error.message) : String(error)}\n`)
  process.exitCode = 1
}

/**
 * Ends the process with the outcome of a command that answers whether it succeeded.
 *
 * @param done - Resolves true on success
 */
function exitWith(done: Promise<boolean>): void {
  done.then((succeeded) => {
    process.exitCode = succeeded ? 0 : 1
  }, fail)
}

if (command === 'plan') {
  plan(false)
    .then(async (planned) => {
      emitPlan(planned, values.out ?? `${PIPELINE_DIRECTORY}/plan.json`)
      await publishPlan(planned)
      await runState.writePlan(planned)
      // why: the main run publishes as a trusted publisher, which cannot create a name, so a library about to release under one npm has never seen waits for a person, who is told here, before the merge
      if (values['new-names']) await trust.notify()
    })
    .catch(fail)
} else if (command === 'open') {
  runState.open(values.main).catch(fail)
} else if (command === 'close') {
  runState.close(values.main, values.plan ?? `${PIPELINE_DIRECTORY}/plan.json`).catch(fail)
} else if (command === 'run') {
  run().catch(fail)
} else if (command === 'finalize') {
  finalize().catch(fail)
} else if (command === 'verdict') {
  if (values.require === undefined) throw createError('verdict needs --require <job>[,<job>]')
  process.exitCode = jobs.verdict(values.require, process.env['NEEDS']) ? 0 : 1
} else if (command === 'graph-state') {
  process.exitCode = jobs.graphState(values.expect) ? 0 : 1
} else if (command === 'portable') {
  exitWith(jobs.portable())
} else if (command === 'tag') {
  process.exitCode = jobs.tag() ? 0 : 1
} else if (command === 'release') {
  exitWith(jobs.release(Number(values.lookback ?? DEFAULT_LOOKBACK)))
} else if (command === 'dispatch-native') {
  exitWith(jobs.dispatchNative(values.tags ?? ''))
} else if (command === 'budget') {
  exitWith(jobs.budget())
} else if (command === 'cla') {
  exitWith(jobs.cla())
} else if (command === 'version-check') {
  exitWith(jobs.versionCheck(() => affected('version-check').projects))
} else if (command === 'attach') {
  if (values.tag === undefined) throw createError('attach needs --tag <tag> and the files to attach')
  exitWith(jobs.attach(values.tag, positionals.slice(1)))
} else if (command === 'affected') {
  if (values.target === undefined) throw createError('affected needs --target <target>')
  const { set, projects } = affected(values.target)
  if (values.json) say(stringify(set, null, 2))
  else if (values.projects) for (const project of projects) say(project)
  else for (const line of formatAffected(set, values.explain ? 'explain' : 'tasks')) say(line)
} else if (command === 'summary') {
  if (values.results === undefined) throw createError('summary needs --results <file>')
  const lines = runSummary(readJsonFile<RunResults>(values.results), readJsonFile<Plan>(values.plan ?? `${PIPELINE_DIRECTORY}/plan.json`))
  for (const line of lines) say(line)
  summarise(lines)
} else if (command === 'rehearse') {
  replay.rehearse(values).catch(fail)
} else if (command === 'compare') {
  replay.compare(values.left, values.right)
} else if (command === 'gate') {
  exitWith(replay.gate(values.plan ?? `${PIPELINE_DIRECTORY}/plan.json`))
} else if (command === 'size-backfill') {
  const parallel = Number(values.parallel ?? BACKFILL_PARALLEL)
  if (!isInteger(parallel) || parallel < 1) throw createError('size-backfill needs --parallel <n> of one or more')
  exitWith(backfillSizes(graphOf(), root, { host, say, readText, summarise }, { dryRun: values['dry-run'], parallel }))
} else if (command === 'trust') {
  exitWith(trust.establish(positionals.slice(1), values['dry-run']))
} else {
  throw createError(`unknown command ${command ?? ''}: ${USAGE}`)
}
