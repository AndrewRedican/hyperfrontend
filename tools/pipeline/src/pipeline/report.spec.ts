import type { Chain, Plan, PlanReason, PlanTask, RunResults, TaskResult } from './model'
import { describe, expect, it } from '@hyperfrontend/testing'
import { taskCommand } from './commands'
import { planReason } from './model'
import {
  chainTable,
  describePlanReason,
  failureLines,
  planSummary,
  publishLines,
  runSummary,
  taskResult,
  timelineLines,
  totalsLine,
} from './report'

/**
 * A task.
 *
 * @param project - The chain's project
 * @param target - Which target of the project
 * @param needs - What it needs
 * @returns The task, on Linux, with one reason
 */
function task(project: string, target: string, needs: readonly string[] = []): PlanTask {
  return {
    id: `${project}:${target}`,
    project,
    target,
    environment: 'linux',
    needs,
    weight: target === 'build' ? 'heavy' : 'light',
    reasons: [{ rule: 'changed-input', file: `${project}/src/index.ts`, path: [], message: 'the file is an input of the task' }],
    command: taskCommand(`${project}:${target}`),
    env: {},
  }
}

/** A plan of two chains. */
const PLAN: Plan = {
  base: 'abcdef0123456789',
  head: null,
  mode: 'affected',
  main: false,
  targets: ['typecheck', 'build'],
  drift: [],
  chains: [
    { project: 'lib-a', environment: 'linux', order: 0, tasks: [task('lib-a', 'typecheck'), task('lib-a', 'build', ['lib-a:typecheck'])] },
    { project: 'lib-b', environment: 'linux', order: 1, tasks: [task('lib-b', 'typecheck')] },
  ],
  skipped: [{ task: 'lib-c:build', reasons: [planReason('unreachable', 'nothing reaches it', ['file:a', 'file:b'])] }],
  environments: ['linux'],
}

/**
 * A result.
 *
 * @param item - The task
 * @param outcome - How the task ended
 * @param start - When it started, or null when it did not
 * @returns The result as the run records it
 */
function result(item: PlanTask, outcome: TaskResult['outcome'], start: number | null): TaskResult {
  return {
    id: item.id,
    project: item.project,
    target: item.target,
    environment: 'linux',
    reasons: item.reasons,
    outcome,
    exitCode: outcome === 'success' ? 0 : null,
    detail: outcome === 'skipped' ? 'prerequisite-failed: lib-a:typecheck' : null,
    startedAt: start,
    endedAt: start === null ? null : start + 2500,
    durationMs: start === null ? 0 : 2500,
    log: start === null ? null : `logs/${item.id}.log`,
  }
}

/** A run of the plan. */
const RUN: RunResults = {
  environment: 'linux',
  base: PLAN.base,
  head: null,
  mode: 'affected',
  startedAt: 1000,
  endedAt: 9000,
  durationMs: 8000,
  complete: true,
  tasks: [
    result(task('lib-a', 'typecheck'), 'failure', 1000),
    result(task('lib-a', 'build'), 'skipped', null),
    result(task('lib-b', 'typecheck'), 'success', 1500),
  ],
}

describe('describePlanReason', () => {
  it('names the rule, the file and the sentence', () => {
    expect(describePlanReason({ rule: 'changed-input', file: 'a.ts', path: [], message: 'changed' })).toBe('changed-input a.ts: changed')
  })

  it('adds the path when there is one', () => {
    expect(describePlanReason(planReason('folded', 'moved', ['lib-a:build']))).toBe('folded: moved (via lib-a:build)')
  })
})

describe('planSummary', () => {
  it('heads with the counts and the range', () => {
    expect(planSummary(PLAN)[2]).toBe('Affected plan (abcdef012345 → working tree): 2 chains (2 linux), 3 tasks.')
  })

  it('tables the chains in scheduling order', () => {
    expect(planSummary(PLAN).slice(4, 8)).toEqual([
      '| # | chain | environment | tasks |',
      '| --- | --- | --- | --- |',
      '| 0 | lib-a | linux | `typecheck` `build` |',
      '| 1 | lib-b | linux | `typecheck` |',
    ])
  })

  it('explains every task with its needs and reasons', () => {
    expect(planSummary(PLAN)).toEqual(
      expect.arrayContaining([
        '- **lib-a (linux)**',
        '  - `lib-a:build` after lib-a:typecheck',
        '    - changed-input lib-a/src/index.ts: the file is an input of the task',
      ])
    )
  })

  it('lists the skipped tasks with their rules', () => {
    expect(planSummary(PLAN)).toEqual(
      expect.arrayContaining([
        '<details><summary>Skipped tasks (1)</summary>',
        '- `lib-c:build`',
        '  - unreachable: nothing reaches it (via file:a → file:b)',
      ])
    )
  })

  it('lists five reasons of a task and counts the rest', () => {
    const reasons = ['a', 'b', 'c', 'd', 'e', 'f', 'g'].map((name) => ({
      rule: 'changed-input' as const,
      file: `${name}.ts`,
      path: [],
      message: 'changed',
    }))
    const wide = { ...PLAN, chains: [{ ...PLAN.chains[1], tasks: [{ ...task('lib-b', 'typecheck'), reasons }] }] as Chain[] }
    const lines = planSummary(wide)
    expect(lines.slice(lines.indexOf('  - `lib-b:typecheck`') + 1, lines.indexOf('</details>') - 1)).toEqual([
      '    - changed-input a.ts: changed',
      '    - changed-input b.ts: changed',
      '    - changed-input c.ts: changed',
      '    - changed-input d.ts: changed',
      '    - changed-input e.ts: changed',
      '    - and 2 more',
    ])
  })

  it('says in one line how many changed files do not reach a skipped task, after its reasons of the other rules', () => {
    const unreachable = ['a.ts', 'b.ts', 'c.ts'].map((file) => ({ rule: 'unreachable' as const, file, path: [], message: 'not reachable' }))
    const aliases = { rule: 'same-aliases' as const, file: 'tsconfig.base.json', path: [], message: 'only its aliases changed' }
    const skipped = [{ task: 'lib-c:build', reasons: [unreachable[0], aliases, ...unreachable.slice(1)] as PlanReason[] }]
    expect(planSummary({ ...PLAN, skipped }).slice(-5, -2)).toEqual([
      '- `lib-c:build`',
      '  - same-aliases tsconfig.base.json: only its aliases changed',
      '  - unreachable: none of the 3 changed files reaches it',
    ])
  })

  it('stays under a megabyte for a change of many files that skips many tasks', () => {
    const files = Array.from({ length: 300 }, (_, index) => `libs/some-library/src/some/deep/module-${index}/implementation.ts`)
    const reasonsOf = (id: string, rule: PlanReason['rule']): PlanReason[] =>
      files.map((file) => ({ rule, file, path: [], message: `${file} ${rule} ${id}: ${file} and the files ${id} reads, at some length` }))
    const chains = Array.from({ length: 150 }, (_, index): Chain => {
      const tasks = ['typecheck', 'lint', 'test'].map((target) => {
        const planned = task(`lib-${index}`, target)
        return { ...planned, reasons: reasonsOf(planned.id, 'changed-input') }
      })
      return { project: `lib-${index}`, environment: 'linux', order: index, tasks }
    })
    const skipped = Array.from({ length: 80 }, (_, index) => ({
      task: `app-${index}:build`,
      reasons: reasonsOf(`app-${index}:build`, 'unreachable'),
    }))
    const bytes = Buffer.byteLength(planSummary({ ...PLAN, chains, skipped }).join('\n'))
    expect(bytes).toBeLessThan(1_000_000)
  })

  it('lists no skipped section when nothing was skipped', () => {
    expect(planSummary({ ...PLAN, skipped: [] }).slice(-1)).toEqual(['</details>'])
  })

  it('says when nothing runs', () => {
    expect(planSummary({ ...PLAN, chains: [], skipped: [], environments: [] })).toEqual([
      '## Pipeline plan',
      '',
      'Affected plan (abcdef012345 → working tree): 0 chains (), 0 tasks.',
      '',
      'Nothing to run.',
    ])
  })

  it('names the drift, the head and the publishing', () => {
    const lines = planSummary({ ...PLAN, head: '0123456789abcdef', main: true, drift: ['lib-a'] })
    expect(lines.slice(2, 5)).toEqual([
      'Affected plan (abcdef012345 → 0123456789ab): 2 chains (2 linux), 3 tasks, publishing.',
      '',
      'Registry drift: lib-a.',
    ])
  })

  it('describes a full plan without a range', () => {
    expect(planSummary({ ...PLAN, mode: 'all', base: 'all' })[2]).toBe(
      'Full plan (every project, every target): 2 chains (2 linux), 3 tasks.'
    )
  })
})

describe('totalsLine', () => {
  it('counts the outcomes and the times', () => {
    expect(totalsLine(RUN)).toBe('3 tasks (1 success, 1 failure, 1 skipped), wall-clock 8s, runner time 5s.')
  })
})

describe('chainTable', () => {
  it('tables the chain for its check run', () => {
    const chain = PLAN.chains[0] as Chain
    expect(chainTable(chain, RUN.tasks.slice(0, 2))).toEqual([
      'lib-a on linux, 2 tasks.',
      '',
      '| task | outcome | duration | detail |',
      '| --- | --- | --- | --- |',
      '| `lib-a:typecheck` | ❌ failure | 2.5s |  |',
      '| `lib-a:build` | ⏭️ skipped |  | prerequisite-failed: lib-a:typecheck |',
    ])
  })

  it('escapes backslashes and pipes in a detail', () => {
    const chain = PLAN.chains[0] as Chain
    const failed: TaskResult = { ...(RUN.tasks[0] as TaskResult), detail: 'C:\\x | y' }
    expect(chainTable(chain, [failed]).slice(-1)).toEqual(['| `lib-a:typecheck` | ❌ failure | 2.5s | C:\\\\x \\| y |'])
  })
})

describe('timelineLines', () => {
  it('draws one bar per task that ran, by chain', () => {
    expect(timelineLines(RUN, PLAN)).toEqual([
      '```mermaid',
      'gantt',
      '  title linux',
      '  dateFormat x',
      '  axisFormat %H:%M:%S',
      '  section lib-a',
      '  typecheck (2.5s) :crit, 1000, 3500',
      '  section lib-b',
      '  typecheck (2.5s) :done, 1500, 4000',
      '```',
    ])
  })

  it('leaves out the chains of another environment and the chains that never ran', () => {
    const other: Plan = {
      ...PLAN,
      chains: [
        { ...(PLAN.chains[0] as Chain), environment: 'windows' },
        { ...(PLAN.chains[1] as Chain), project: 'lib-z' },
      ],
    }
    expect(timelineLines(RUN, other)).toEqual([])
  })
})

describe('runSummary', () => {
  it('leaves the timeline out when the plan is not at hand', () => {
    expect(runSummary(RUN, null).some((line) => line.startsWith('```mermaid'))).toBe(false)
  })

  it('heads with the environment and the totals, then tables every task', () => {
    expect(runSummary(RUN, PLAN).slice(0, 7)).toEqual([
      '## Pipeline run (linux)',
      '',
      '3 tasks (1 success, 1 failure, 1 skipped), wall-clock 8s, runner time 5s.',
      '',
      '| chain | task | outcome | duration | detail |',
      '| --- | --- | --- | --- | --- |',
      '| lib-a | `lib-a:typecheck` | ❌ failure | 2.5s |  |',
    ])
  })

  it('ends with the timeline', () => {
    expect(runSummary(RUN, PLAN).slice(-1)).toEqual(['```'])
  })

  it('shows what each failed task printed before the timeline', () => {
    const run = { ...RUN, tasks: RUN.tasks.map((task, index) => (index === 0 ? { ...task, excerpt: 'error TS2322' } : task)) }
    const lines = runSummary(run, PLAN)
    expect(lines.indexOf('### Failures') < lines.indexOf('```mermaid') && lines.includes('error TS2322')).toBe(true)
  })
})

describe('publishLines', () => {
  /**
   * The publish of a package as a run's results hold it.
   *
   * @param project - The package's project
   * @param outcome - How the publish ended
   * @param detail - Why it did not run, when it did not
   * @returns The result
   */
  function publish(project: string, outcome: TaskResult['outcome'], detail: string | null = null): TaskResult {
    return { ...result(task(project, 'publish'), outcome, outcome === 'skipped' ? null : 1000), detail }
  }

  it('adds nothing for a leg that was to publish nothing', () => {
    expect(publishLines(RUN.tasks)).toEqual([])
  })

  it('tables what became of each publish, naming what held or failed each that did not go out', () => {
    const held = 'sibling-environment: lib-b (windows) did not succeed: lib-b:test failed'
    const tasks = [
      ...RUN.tasks,
      publish('lib-a', 'success'),
      publish('lib-b', 'skipped', held),
      publish('lib-c', 'skipped', `prerequisite-failed: lib-b:publish (${held})`),
      publish('lib-d', 'failure'),
      publish('lib-e', 'cancelled', 'cancelled: the run was interrupted while waiting on windows'),
    ]
    expect(publishLines(tasks)).toEqual([
      '### Publishes',
      '',
      '1 of 5 published.',
      '',
      '| package | publish | held or failed by |',
      '| --- | --- | --- |',
      '| lib-a | ✅ published |  |',
      `| lib-b | ⏭️ held | ${held} |`,
      `| lib-c | ⏭️ held | prerequisite-failed: lib-b:publish (${held}) |`,
      '| lib-d | ❌ failed | lib-d:publish failure |',
      '| lib-e | 🚫 cancelled | cancelled: the run was interrupted while waiting on windows |',
      '',
    ])
  })

  it('says a publish that succeeded in the words it is given, for a run that only rehearsed', () => {
    expect(publishLines([publish('lib-a', 'success')], 'would publish').filter((line) => line.includes('publish'))).toEqual([
      '1 of 1 would publish.',
      '| package | publish | held or failed by |',
      '| lib-a | ✅ would publish |  |',
    ])
  })
})

describe('runSummary of a leg that publishes', () => {
  it('shows what became of each publish after the task table', () => {
    const published = { ...result(task('lib-b', 'publish'), 'success', 2000) }
    const lines = runSummary({ ...RUN, tasks: [...RUN.tasks, published] }, null)
    expect(lines.slice(lines.indexOf('### Publishes'))).toEqual([
      '### Publishes',
      '',
      '1 of 1 published.',
      '',
      '| package | publish | held or failed by |',
      '| --- | --- | --- |',
      '| lib-b | ✅ published |  |',
      '',
    ])
  })
})

describe('failureLines', () => {
  it('adds nothing when no task carries an excerpt', () => {
    expect(failureLines(RUN.tasks)).toEqual([])
  })
})

describe('taskResult', () => {
  const scheduled = { id: 'lib-a:test', exitCode: 1, detail: null, startedAt: 0, endedAt: 5, durationMs: 5, log: 'logs/lib-a__test.log' }

  it("carries the excerpt of a failed task's log", () => {
    const result = taskResult(task('lib-a', 'test'), { ...scheduled, outcome: 'failure' }, () => 'boom')
    expect(result.excerpt).toBe('boom')
  })

  it('reads no log for a task that did not fail', () => {
    const read: string[] = []
    const result = taskResult(task('lib-a', 'test'), { ...scheduled, outcome: 'success', exitCode: 0 }, (path) => {
      read.push(path)
      return 'fine'
    })
    expect({ read, excerpt: 'excerpt' in result }).toEqual({ read: [], excerpt: false })
  })

  it('carries no excerpt for a failed task that printed nothing', () => {
    expect('excerpt' in taskResult(task('lib-a', 'test'), { ...scheduled, outcome: 'failure' }, () => '')).toBe(false)
  })
})
