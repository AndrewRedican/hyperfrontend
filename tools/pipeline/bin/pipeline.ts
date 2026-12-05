/**
 * Plans and runs the pipeline. Usage, from the workspace root:
 * `node --import ./libs/workspace/src/hooks/index.ts tools/pipeline/bin/pipeline.ts <command>`, or
 * `npx hf run tool-pipeline:pipeline <command>`, where the command is
 * `plan [--base <ref> | --planned-base] [--head <ref>] [--all] [--fallback-all] [--main] [--catch-up] [--inherit-from <dir>] [--no-inherit] [--out <file>] [--summary] [--github-output] [--checks] [--head-sha <sha>] [--force]`,
 * `run [--plan <file>] [--environment linux|windows|macos] [--parallel <n>] [--heavy <n>] [--local] [--no-inherit] [--results <file>] [--summary] [--checks] [--wait-for <job>[,<job>]] [--head-sha <sha>]`,
 * `finalize [--environment linux|windows|macos] [--summary]`,
 * `record --out <dir> --run-id <id> --run-number <n> --attempt <n> --sha <sha> --ref <ref> --event <event> --url <url> [--actor <login>] [--title <text>]`,
 * `affected --target <target> [--base <ref>] [--head <ref>] [--json|--explain|--projects]` or
 * `summary --results <file> [--plan <file>] [--summary]`.
 *
 * @module bin/pipeline
 */

import type { ChangeSet, Envelope, GraphBody, WorkspaceGraph } from '@hyperfrontend/workspace/graph'
import type { CheckRecords, ChainChecks } from '../src/pipeline/checks'
import type { Environment, Plan, RunResults } from '../src/pipeline/model'
import type { PreviousSource } from '../src/pipeline/previous'
import type { RunIndex, RunRecord } from '../src/pipeline/records'
import { execFileSync } from 'node:child_process'
import { appendFileSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { availableParallelism, totalmem } from 'node:os'
import { dirname, isAbsolute, join } from 'node:path'
import { parseArgs } from 'node:util'
import { dateNow } from '@hyperfrontend/immutable-api-utils/built-in-copy/date'
import { createError } from '@hyperfrontend/immutable-api-utils/built-in-copy/error'
import { parse, stringify } from '@hyperfrontend/immutable-api-utils/built-in-copy/json'
import { keys } from '@hyperfrontend/immutable-api-utils/built-in-copy/object'
import { promiseAll } from '@hyperfrontend/immutable-api-utils/built-in-copy/promise'
import { findUpwardWhere } from '@hyperfrontend/project-scope/core'
import { baseRecords, buildState, changeSet, formatAffected, selectAffected } from '@hyperfrontend/workspace/graph'
import { createTerminal } from '@hyperfrontend/workspace/progress'
import { chainChecks, githubChecks, runUrlOf } from '../src/pipeline/checks'
import { runEnvironmentPlan } from '../src/pipeline/environment'
import { executeTask, runCommand } from '../src/pipeline/execute'
import { explorerDocument } from '../src/pipeline/explorer'
import { settleChecks } from '../src/pipeline/finalize'
import { acceptInheritance } from '../src/pipeline/inherit'
import { PLAN_CHECK_NAME, planCheckOutput } from '../src/pipeline/live'
import { runLocalPlan } from '../src/pipeline/local'
import { environmentOf, Outcome } from '../src/pipeline/model'
import { createPlan } from '../src/pipeline/plan'
import { resolvePlannedBase } from '../src/pipeline/planned-base'
import { inheritFrom, previousSources, sourceAt } from '../src/pipeline/previous'
import { runLabels, writeRunRecord } from '../src/pipeline/records'
import { npmProbe, registryDrift } from '../src/pipeline/registry'
import { planSummary, runSummary } from '../src/pipeline/report'
import { githubJobs, siblingGate } from '../src/pipeline/siblings'
import { runIdentity, testedOrNull } from '../src/pipeline/tested'

/** The usage line. */
const USAGE = 'expected plan, run, finalize, record, affected or summary, with the flags the header of this file lists'

/** Where the pipeline keeps its files, workspace-relative. */
const PIPELINE_DIRECTORY = '.hf/pipeline'

/** The runner image of each environment. */
const RUNNERS: Readonly<Record<Environment, string>> = { linux: 'ubuntu-latest', windows: 'windows-latest', macos: 'macos-latest' }

/** How long the Linux environment waits for each sibling environment before publishing: the sibling jobs' own time limit in `ci-main.yml`. */
const SIBLING_TIMEOUT_MS = 120 * 60 * 1000

/** How long between two polls of the sibling job. */
const SIBLING_INTERVAL_MS = 30 * 1000

/** The value of `HF_PIPELINE_INHERIT` that makes a local run prove everything the branch reaches again. */
const INHERIT_OFF = '0'

/** Below this much memory only one heavy task runs at a time. */
const HEAVY_MEMORY_BYTES = 12 * 1024 * 1024 * 1024

const { values, positionals } = parseArgs({
  options: {
    base: { type: 'string' },
    'planned-base': { type: 'boolean', default: false },
    head: { type: 'string' },
    all: { type: 'boolean', default: false },
    'fallback-all': { type: 'boolean', default: false },
    main: { type: 'boolean', default: false },
    'catch-up': { type: 'boolean', default: false },
    'inherit-from': { type: 'string' },
    'no-inherit': { type: 'boolean', default: false },
    out: { type: 'string' },
    summary: { type: 'boolean', default: false },
    'github-output': { type: 'boolean', default: false },
    force: { type: 'boolean', default: false },
    plan: { type: 'string' },
    environment: { type: 'string' },
    parallel: { type: 'string' },
    heavy: { type: 'string' },
    local: { type: 'boolean', default: false },
    results: { type: 'string' },
    checks: { type: 'boolean', default: false },
    'wait-for': { type: 'string' },
    'head-sha': { type: 'string' },
    target: { type: 'string' },
    'run-id': { type: 'string' },
    'run-number': { type: 'string' },
    attempt: { type: 'string', default: '1' },
    sha: { type: 'string' },
    ref: { type: 'string' },
    event: { type: 'string' },
    url: { type: 'string' },
    actor: { type: 'string' },
    title: { type: 'string' },
    json: { type: 'boolean', default: false },
    explain: { type: 'boolean', default: false },
    projects: { type: 'boolean', default: false },
  },
  allowPositionals: true,
})
const root = findUpwardWhere(process.cwd(), (directory) => existsSync(join(directory, 'hf.json')))
if (root === null) throw createError('run from inside the workspace: no hf.json above the working directory')
const [command] = positionals
const grouped = process.env['GITHUB_ACTIONS'] === 'true'

/**
 * Writes a line to standard output.
 *
 * @param line - The text, without its newline
 */
function say(line: string): void {
  process.stdout.write(`${line}\n`)
}

/**
 * Appends lines to the job summary when one is open.
 *
 * @param lines - The Markdown lines
 */
function summarise(lines: readonly string[]): void {
  const file = process.env['GITHUB_STEP_SUMMARY']
  if (values.summary && file !== undefined) appendFileSync(file, `${lines.join('\n')}\n\n`)
}

/**
 * Writes a JSON file, creating its directory.
 *
 * @param path - The path, workspace-relative
 * @param value - What to write
 */
function writeJson(path: string, value: unknown): void {
  mkdirSync(dirname(resolvePath(path)), { recursive: true })
  writeFileSync(resolvePath(path), `${stringify(value, null, 2)}\n`)
}

/**
 * A path of the command line: absolute as given, else under the workspace root.
 *
 * @param path - The path as the command line names it
 * @returns The absolute path
 */
function resolvePath(path: string): string {
  return isAbsolute(path) ? path : join(root as string, path)
}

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
    ? await resolvePlannedBase({ root: root as string, env: process.env, request: fetch, report: say })
    : (values.base ?? (local ? 'origin/main' : 'main'))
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
function previousOf(local: boolean): PreviousSource[] | null {
  if (inheritOff()) return null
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
  if (values['inherit-from'] !== undefined && (values.main || values.all))
    throw createError('--inherit-from cannot be combined with --main or --all: a plan that publishes or runs everything inherits nothing')
  const graph = graphOf()
  const changes = await changesOf(local)
  const drift =
    values.main && values['catch-up']
      ? await registryDrift(graph.projects.values(), npmProbe({ cwd: root as string, run: runCommand }))
      : []
  const created = createPlan({ graph, changes, main: values.main, drift, ...baseRecords(root as string, changes) })
  const tested = testedOrNull(root as string, process.env['GITHUB_EVENT_NAME'] === 'pull_request', say)
  const previous = previousOf(local)
  if (tested === null) return created
  if (previous === null) return { ...created, tested }
  // why: a local run executes one environment, so only that one has anything to inherit
  const environments = local ? [environmentOfRun()] : undefined
  return inheritFrom({ root: root as string, graph, plan: { ...created, tested }, previous, environments, report: say })
}

/**
 * Publishes the plan as the `pipeline plan` check run when asked for and possible. The check run
 * is created complete in one request, so a cancel or a lost answer never leaves it in progress.
 *
 * @param planned - The plan published
 * @returns Resolves when the check run exists, or at once when it cannot be created
 */
async function publishPlan(planned: Plan): Promise<void> {
  if (!values.checks) return
  const api = githubChecks(process.env, fetch)
  const headSha = headShaOf()
  if (api === null || headSha === undefined) {
    say('::notice::the plan check run is off: no GitHub token, repository or head sha')
    return
  }
  try {
    await api.publish(PLAN_CHECK_NAME, headSha, 'success', planCheckOutput(planned))
  } catch (error) {
    say(`::notice::the plan check run is off: ${error instanceof Error ? error.message : String(error)}`)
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
  const output = process.env['GITHUB_OUTPUT']
  if (values['github-output'] && output !== undefined) {
    const include = planned.environments.map((environment) => ({ os: environment, runner: RUNNERS[environment] }))
    appendFileSync(output, `environments=${stringify({ include })}\nhas-work=${planned.chains.length > 0 ? 'true' : 'false'}\n`)
  }
}

/**
 * Reads a JSON file of the workspace.
 *
 * @param path - The path, workspace-relative
 * @returns The value
 */
function readJsonFile<Value>(path: string): Value {
  return parse(readFileSync(resolvePath(path), 'utf8')) as Value
}

/**
 * Reads a JSON file of the workspace when it is there.
 *
 * @param path - The path, workspace-relative
 * @returns The value, or null when the file is absent
 */
function readJsonIfPresent<Value>(path: string): Value | null {
  return existsSync(resolvePath(path)) ? readJsonFile<Value>(path) : null
}

/**
 * The commit the check runs attach to.
 *
 * @returns The `--head-sha` of the command line, else the sha of the workflow
 */
function headShaOf(): string | undefined {
  return values['head-sha'] ?? process.env['GITHUB_SHA']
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
  const api = githubChecks(process.env, fetch)
  const headSha = headShaOf()
  if (api === null || headSha === undefined) {
    say('::notice::check runs are off: no GitHub token, repository or head sha')
    return null
  }
  return chainChecks(
    api,
    headSha,
    (message) => say(`::notice::${message}`),
    (records) => writeJson(checksPath(environment), records),
    runUrlOf(process.env)
  )
}

/**
 * Runs the chains of one environment: the publishes behind the sibling environments' gates, a
 * signal to the process cancelling what has not started.
 *
 * @param planned - The plan
 * @param environment - Which environment's chains run
 * @param parallel - The light budget
 * @param heavy - The heavy budget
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
  const stop = (): void => controller.abort()
  process.once('SIGINT', stop)
  process.once('SIGTERM', stop)
  // why: a sibling the plan gives no chains has no job to wait for, so only the planned ones gate the publishes.
  const gates = (values['wait-for'] ?? '')
    .split(',')
    .filter((name) => planned.environments.includes(name as Environment))
    .map((name) =>
      siblingGate({ name, fetchJobs: githubJobs(process.env, fetch), timeoutMs: SIBLING_TIMEOUT_MS, intervalMs: SIBLING_INTERVAL_MS })
    )
  const gate = async (): Promise<string | null> => (await promiseAll(gates.map((open) => open()))).find((closed) => closed !== null) ?? null
  const results = await runEnvironmentPlan({
    plan: planned,
    environment,
    parallel,
    heavy,
    run: async (task) => {
      if (task.target === 'publish') {
        const closed = await gate()
        if (closed !== null) return { outcome: Outcome.Skipped, exitCode: null, log: null, detail: closed }
      }
      return executeTask(task, {
        root: root as string,
        logDirectory: `${PIPELINE_DIRECTORY}/logs`,
        env: { CI: '1' },
        signal: controller.signal,
      })
    },
    readLog: (path) => readFileSync(join(root as string, path), 'utf8'),
    checks: checksOf(environment),
    say,
    write: (snapshot) => writeJson(resultsPath, snapshot),
    grouped,
    identity: runIdentity(process.env, headShaOf()),
    node: process.version,
    now: dateNow,
    signal: controller.signal,
  })
  process.off('SIGINT', stop)
  process.off('SIGTERM', stop)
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
  if (values.local) for (const signal of ['SIGINT', 'SIGTERM'] as const) process.once(signal, () => controller.abort())
  const results = values.local
    ? await runLocalPlan({
        plan: planned,
        environment,
        parallel: Number(values.parallel ?? 1),
        heavy,
        run: (task) =>
          executeTask(task, {
            root: root as string,
            logDirectory: `${PIPELINE_DIRECTORY}/logs`,
            env: { CI: '1' },
            signal: controller.signal,
          }),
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
 * completed, and, when the run did not end, the summary of the tasks that had ended.
 */
async function finalize(): Promise<void> {
  const environment = environmentOfRun()
  const resultsPath = resultsPathOf(environment)
  const results = readJsonIfPresent<RunResults>(resultsPath)
  const planned = readJsonIfPresent<Plan>(values.plan ?? `${PIPELINE_DIRECTORY}/plan.json`)
  const records = readJsonIfPresent<CheckRecords>(checksPath(environment)) ?? {}
  const open = keys(records).filter((name) => records[name]?.completed === false)
  if (results?.complete === true && open.length === 0) {
    say('the run ended on its own; nothing to settle')
    return
  }
  if (results !== null && !results.complete) {
    const lines = [
      '> The run did not end; the tasks below are the ones that had ended when it stopped.',
      '',
      ...runSummary(results, planned),
    ]
    for (const line of lines) say(line)
    summarise(lines)
  }
  if (open.length === 0) return
  const api = githubChecks(process.env, fetch)
  if (api === null) {
    say(`::notice::${open.length} check runs stay in progress: no GitHub token or repository to settle them with`)
    return
  }
  const settlement = await settleChecks({ records, plan: planned, results, api })
  writeJson(checksPath(environment), settlement.records)
  for (const { name, conclusion } of settlement.settled) say(`settled ${name} as ${conclusion}`)
  // why: check runs are best-effort, so one the API will not complete is said and never fails the job, whose result is its tasks'
  if (settlement.unsettled.length > 0) say(`::notice::${settlement.unsettled.length} check runs stay in progress: ${settlement.reason}`)
}

/**
 * Writes the record of this run for the records branch: the plan and every environment's
 * results under `runs/`, the index, and the graph the plan was made from.
 */
function record(): void {
  const out = values.out
  if (out === undefined || values['run-id'] === undefined || values['run-number'] === undefined || values.sha === undefined)
    throw createError('record needs --out <dir>, --run-id, --run-number and --sha')
  const planned = readJsonFile<Plan>(values.plan ?? `${PIPELINE_DIRECTORY}/plan.json`)
  const results: Partial<Record<Environment, RunResults>> = {}
  for (const environment of planned.environments) {
    const found = readJsonIfPresent<RunResults>(`${PIPELINE_DIRECTORY}/results-${environment}.json`)
    if (found !== null) results[environment] = found
  }
  const identity = {
    id: Number(values['run-id']),
    number: Number(values['run-number']),
    attempt: Number(values.attempt),
    sha: values.sha,
    ref: values.ref ?? '',
    event: values.event ?? '',
    url: values.url ?? '',
    ...runLabels(values.actor, values.title),
  }
  const envelope = readJsonIfPresent<Envelope<GraphBody>>(`${PIPELINE_DIRECTORY}/graph.json`)
  const recordedAt = dateNow()
  const index = writeRunRecord(
    {
      run: identity,
      plan: planned,
      results,
      explorer: envelope === null ? null : explorerDocument(envelope.body, identity.sha, recordedAt),
      recordedAt,
    },
    {
      write: (path, value) => writeJson(join(out, path), value),
      readIndex: () => readJsonIfPresent<RunIndex>(join(out, 'index.json')),
      read: (path) => readJsonIfPresent<RunRecord>(join(out, path)),
      list: (directory) => (existsSync(resolvePath(join(out, directory))) ? readdirSync(resolvePath(join(out, directory))) : []),
      remove: (path) => rmSync(resolvePath(join(out, path)), { force: true }),
    }
  )
  say(`recorded attempt ${identity.attempt} of run ${identity.number} (${index.runs.length} runs in the index)`)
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

if (command === 'plan') {
  plan(false)
    .then(async (planned) => {
      emitPlan(planned, values.out ?? `${PIPELINE_DIRECTORY}/plan.json`)
      await publishPlan(planned)
    })
    .catch(fail)
} else if (command === 'run') {
  run().catch(fail)
} else if (command === 'finalize') {
  finalize().catch(fail)
} else if (command === 'record') {
  record()
} else if (command === 'affected') {
  if (values.target === undefined) throw createError('affected needs --target <target>')
  const changes = changeSet(root, values.base ?? 'main', values.head ?? null)
  const set = selectAffected({ graph: graphOf(), changes, targets: [values.target], ...baseRecords(root, changes) }).get(values.target)
  if (set === undefined) throw createError(`no target ${values.target}`)
  if (values.json) say(stringify(set, null, 2))
  else if (values.projects) for (const decision of set.selected) say(decision.task.slice(0, decision.task.lastIndexOf(':')))
  else for (const line of formatAffected(set, values.explain ? 'explain' : 'tasks')) say(line)
} else if (command === 'summary') {
  if (values.results === undefined) throw createError('summary needs --results <file>')
  const lines = runSummary(readJsonFile<RunResults>(values.results), readJsonFile<Plan>(values.plan ?? `${PIPELINE_DIRECTORY}/plan.json`))
  for (const line of lines) say(line)
  summarise(lines)
} else {
  throw createError(`unknown command ${command ?? ''}: ${USAGE}`)
}
