import type { ChainStatus, Execution, ExecutionChain, ExecutionLane, ExecutionTask } from '../execution'
import type { Environment, ExplorerDocument, ExplorerLink, PlanReason, RunOutcome, RunRecord, TaskResult } from '../model'
import { createMap } from '@hyperfrontend/immutable-api-utils/built-in-copy/map'
import { ENVIRONMENTS, branchOf, conclusionOf, spanOf } from '../execution'

/** The epoch the fixtures count from. */
export const T0 = 1_700_000_000_000

/**
 * A planned task of a record.
 *
 * @param id - `<project>:<target>`
 * @param environment - Where it runs
 * @param needs - What must succeed first
 * @returns The task, light unless it is a build
 */
export function plannedTask(
  id: string,
  environment: Environment,
  needs: string[] = []
): RunRecord['plan']['chains'][number]['tasks'][number] {
  const [project, target] = id.split(':') as [string, string]
  return {
    id,
    project,
    target,
    environment,
    needs,
    weight: target === 'build' ? 'heavy' : 'light',
    reasons: [{ rule: 'changed-input', file: 'src/index.ts', path: [], message: 'an input changed' }],
    reasonsOmitted: 0,
  }
}

/**
 * A task's result.
 *
 * @param id - `<project>:<target>`
 * @param environment - Where it ran
 * @param startMs - When it started, after the epoch
 * @param endMs - When it ended, after the epoch
 * @param outcome - What it ended as
 * @returns The result, with the exit code and detail the outcome implies
 */
export function taskResult(
  id: string,
  environment: Environment,
  startMs: number,
  endMs: number,
  outcome: TaskResult['outcome'] = 'success'
): TaskResult {
  const [project, target] = id.split(':') as [string, string]
  return {
    id,
    project,
    target,
    environment,
    outcome,
    exitCode: outcome === 'success' ? 0 : outcome === 'failure' ? 1 : null,
    detail: outcome === 'skipped' ? 'prerequisite-failed: x' : null,
    startedAt: T0 + startMs,
    endedAt: T0 + endMs,
    durationMs: endMs - startMs,
  }
}

/**
 * A record of one run: `lib-a` on Linux and Windows, `lib-b` on Linux alone.
 *
 * @returns The record, every task of both environments with a result
 */
export function sampleRecord(): RunRecord {
  return {
    schema: 1,
    run: {
      id: 1,
      number: 10,
      attempt: 1,
      sha: 'abcdef1234567890',
      ref: 'refs/heads/main',
      event: 'push',
      url: 'https://example.test/runs/1',
    },
    recordedAt: T0 + 100_000,
    plan: {
      base: 'base',
      head: 'head',
      mode: 'affected',
      main: true,
      environments: ['linux', 'windows'],
      chains: [
        {
          project: 'lib-a',
          environment: 'linux',
          order: 0,
          tasks: [
            plannedTask('lib-a:typecheck', 'linux'),
            plannedTask('lib-a:build', 'linux', ['lib-a:typecheck']),
            plannedTask('lib-a:publish', 'linux', ['lib-a:build', 'lib-a:typecheck']),
          ],
        },
        {
          project: 'lib-b',
          environment: 'linux',
          order: 1,
          tasks: [plannedTask('lib-b:lint', 'linux'), plannedTask('lib-b:test', 'linux')],
        },
        {
          project: 'lib-a',
          environment: 'windows',
          order: 2,
          tasks: [plannedTask('lib-a:typecheck', 'windows'), plannedTask('lib-a:build', 'windows', ['lib-a:typecheck'])],
        },
      ],
      skipped: [
        { task: 'lib-c:test', reasons: [{ rule: 'unreachable', file: null, path: [], message: 'nothing reaches it' }], reasonsOmitted: 0 },
      ],
    },
    results: {
      linux: {
        environment: 'linux',
        startedAt: T0,
        endedAt: T0 + 60_000,
        durationMs: 60_000,
        complete: true,
        tasks: [
          taskResult('lib-a:typecheck', 'linux', 0, 10_000),
          taskResult('lib-a:build', 'linux', 10_000, 40_000),
          taskResult('lib-a:publish', 'linux', 40_000, 60_000),
          taskResult('lib-b:lint', 'linux', 0, 5_000, 'failure'),
          taskResult('lib-b:test', 'linux', 1_000, 30_000),
        ],
      },
      windows: {
        environment: 'windows',
        startedAt: T0 + 5_000,
        endedAt: T0 + 50_000,
        durationMs: 45_000,
        complete: true,
        tasks: [taskResult('lib-a:typecheck', 'windows', 5_000, 15_000), taskResult('lib-a:build', 'windows', 15_000, 50_000)],
      },
    },
  }
}

/**
 * The execution a record describes, as the fixtures' builder: every lane completed, each task with the result the record holds for
 * it, and a task the record holds no result for left as never started.
 *
 * @param record - The run's record
 * @returns The execution
 */
export function fromRecord(record: RunRecord): Execution {
  const chains: ExecutionChain[] = [...record.plan.chains]
    .sort((left, right) => left.order - right.order)
    .map((chain) => {
      const results = createMap((record.results[chain.environment]?.tasks ?? []).map((result) => [result.id, result] as const))
      const tasks: ExecutionTask[] = chain.tasks.map((task) => {
        const result = results.get(task.id) ?? null
        return {
          id: task.id,
          project: task.project,
          target: task.target,
          environment: task.environment,
          weight: task.weight,
          needs: task.needs,
          state: result?.outcome ?? 'unknown',
          exitCode: result?.exitCode ?? null,
          detail: result?.detail ?? null,
          startedAt: result?.startedAt ?? null,
          endedAt: result?.endedAt ?? null,
          durationMs: result === null || result.startedAt === null ? null : result.durationMs,
          reasons: task.reasons,
          reasonsOmitted: task.reasonsOmitted,
        }
      })
      const span = spanOf(
        tasks.map((task) => task.startedAt),
        tasks.map((task) => task.endedAt)
      )
      const status: ChainStatus = tasks.some((task) => task.state === 'unknown')
        ? 'incomplete'
        : conclusionOf(tasks.map((task) => task.state))
      return {
        project: chain.project,
        environment: chain.environment,
        order: chain.order,
        tasks,
        status,
        startedAt: span.start,
        endedAt: span.end,
        url: null,
      }
    })
  const lanes: ExecutionLane[] = ENVIRONMENTS.filter((environment) => record.plan.environments.includes(environment)).map((environment) => {
    const results = record.results[environment]
    const states = chains.filter((chain) => chain.environment === environment).flatMap((chain) => chain.tasks.map((task) => task.state))
    // why: a rerun of some jobs carries the other environments over from an earlier attempt, and each results file names the attempt that wrote it
    const origin = results?.run ?? null
    const carried = origin !== null && origin.attempt < record.run.attempt
    return {
      environment,
      status: 'completed',
      conclusion: results === undefined || !results.complete ? null : conclusionOf(states),
      startedAt: results?.startedAt ?? null,
      endedAt: results?.endedAt ?? null,
      url: null,
      complete: results?.complete ?? false,
      carried,
      ranIn: carried ? origin.attempt : null,
    }
  })
  const outcome: RunOutcome = lanes.some((lane) => !lane.complete)
    ? 'incomplete'
    : conclusionOf(chains.flatMap((chain) => chain.tasks.map((task) => task.state)))
  const own = lanes.filter((lane) => !lane.carried)
  return {
    run: {
      id: record.run.id,
      number: record.run.number,
      attempt: record.run.attempt,
      sha: record.run.sha,
      branch: branchOf(record.run.ref),
      event: record.run.event,
      url: record.run.url,
      workflow: 'ci',
    },
    status: 'completed',
    outcome,
    conclusion: outcome,
    abandoned: false,
    plan: {
      mode: record.plan.mode,
      main: record.plan.main,
      base: record.plan.base,
      head: record.plan.head,
      environments: record.plan.environments,
      skipped: record.plan.skipped.length,
    },
    chains,
    lanes,
    stages: [],
    clock: spanOf(
      own.map((lane) => lane.startedAt),
      own.map((lane) => lane.endedAt)
    ),
    readAt: record.recordedAt,
    updatedAt: record.recordedAt,
  }
}

/**
 * A link of a workspace graph: one project's production code importing another.
 *
 * @param source - The depending project
 * @param target - The project depended on
 * @param role - The role of the file that draws the edge
 * @returns The link, with no file behind it
 */
export function importLink(source: string, target: string, role: ExplorerLink['role'] = 'production'): ExplorerLink {
  return { source, target: `project:${target}`, kind: 'value', role, files: [] }
}

/**
 * A workspace graph around the record's projects: `lib-a` at its core, `lib-b` and the end-to-end project `e2e-lib-a` on it, `lib-c`
 * and `app` on `lib-b`, and the root project, which nothing leans on. `lib-c` also reaches `lib-a` through an entry.
 *
 * @returns The graph document
 */
export function sampleGraph(): ExplorerDocument {
  const project = (name: string, root: string, type: 'lib' | 'app' = 'lib'): ExplorerDocument['projects'][number] => ({
    name,
    root,
    type,
    tags: [],
    implicitDependencies: [],
    files: 1,
  })
  return {
    schema: 1,
    sha: 'abcdef1234567890',
    generatedAt: T0,
    projects: [
      project('app', 'apps/app', 'app'),
      project('e2e-lib-a', 'apps/e2e/a', 'app'),
      project('lib-a', 'libs/a'),
      project('lib-b', 'libs/b'),
      project('lib-c', 'libs/c'),
      project('workspace', '.', 'app'),
    ],
    entries: [{ id: '@sample/a/sub', project: 'lib-a' }],
    externals: [],
    tools: [],
    configs: [],
    links: [
      importLink('lib-b', 'lib-a'),
      importLink('e2e-lib-a', 'lib-a'),
      importLink('lib-c', 'lib-b'),
      importLink('app', 'lib-b'),
      { source: 'lib-c', target: 'entry:@sample/a/sub', kind: 'type', role: 'production', files: [] },
      importLink('lib-a', 'app', 'spec'),
      { source: 'lib-a', target: 'tool:tsc', kind: 'tool', role: 'build-config', files: [] },
    ],
  }
}

/**
 * A reason of a plan.
 *
 * @param rule - The rule that fired
 * @param file - The changed file it starts from, or null
 * @returns The reason, its message naming the rule
 */
export function planReason(rule: string, file: string | null = null): PlanReason {
  return { rule, file, path: [], message: `${rule}${file === null ? '' : ` of ${file}`}` }
}

/**
 * An execution with other reasons for its tasks.
 *
 * @param execution - The run whose tasks get other reasons
 * @param reasons - The reasons every task of a project carries, by project; a project left out keeps its own
 * @returns The execution, its tasks carrying the reasons given
 */
export function withReasons(execution: Execution, reasons: Readonly<Record<string, PlanReason[]>>): Execution {
  return {
    ...execution,
    chains: execution.chains.map((chain) => ({
      ...chain,
      tasks: chain.tasks.map((task) => ({ ...task, reasons: reasons[chain.project] ?? task.reasons })),
    })),
  }
}
