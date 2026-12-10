import type { CiRun } from '@hyperfrontend/forge'
import type { AttemptRef, LegResults, RunPage, RunSummary } from '@hyperfrontend/forge/runs'
import { createError } from '@hyperfrontend/immutable-api-utils/built-in-copy/error'
import { describe, expect, it } from '@hyperfrontend/testing'
import { earlierSources, inheritanceRefusal, resultsOfLeg } from './earlier'

/** When the specs count the proofs' age to. */
const NOW = 1_765_000_000_000

/** A tree an earlier run stood on. */
const TREE = 'c'.repeat(40)

/** A change run of pull request 7, its first attempt. */
const RUN: CiRun = {
  id: '100',
  attempt: 1,
  sequence: 12,
  url: null,
  commit: 'a'.repeat(40),
  ref: null,
  trigger: 'change',
  actor: null,
  change: { id: '7', head: 'a'.repeat(40), headBranch: 'feature', baseBranch: 'main', fork: false, labels: ['docs'], checkout: 'merged' },
}

/**
 * A leg's results as the service holds them: one task that ran and passed, one inherited, one contradicted.
 *
 * @param run - The run's id
 * @param tree - The tree the leg stood on, or null
 * @returns The results of its Linux leg
 */
function legResults(run: string, tree: string | null): LegResults {
  const ref: AttemptRef = { host: 'github', run, attempt: 1 }
  return {
    schema: 1,
    ref,
    commit: 'd'.repeat(40),
    leg: {
      schema: 1,
      leg: 'linux',
      state: 'ended',
      startedAt: NOW - 2000,
      endedAt: NOW - 1000,
      complete: true,
      node: 'v24.0.0',
      tested: tree === null ? null : { tree, head: null, base: null, merge: null },
      outcome: 'success',
      carriedFrom: null,
      conflict: false,
    },
    tasks: [
      {
        id: 'lib-a:test',
        state: 'ended',
        outcome: 'success',
        exitCode: 0,
        detail: null,
        startedAt: NOW - 1900,
        endedAt: NOW - 1500,
        inherited: null,
        conflict: false,
      },
      {
        id: 'lib-a:build',
        state: 'ended',
        outcome: 'success',
        exitCode: null,
        detail: null,
        startedAt: null,
        endedAt: null,
        inherited: {
          ref: { host: 'github', run: '50', attempt: 2 },
          commit: 'e'.repeat(40),
          url: null,
          tree: TREE,
          node: 'v24.0.0',
          endedAt: NOW - 5000,
        },
        conflict: false,
      },
      {
        id: 'lib-b:lint',
        state: 'ended',
        outcome: 'success',
        exitCode: 0,
        detail: null,
        startedAt: NOW - 1900,
        endedAt: NOW - 1500,
        inherited: { ref: null, commit: null, url: null, tree: TREE, node: 'v24.0.0', endedAt: NOW - 5000 },
        conflict: true,
      },
    ],
  }
}

/**
 * A run of the pull request as the service lists it.
 *
 * @param run - The run's id
 * @returns The summary
 */
function listed(run: string): RunSummary {
  return {
    ref: { host: 'github', run, attempt: 1 },
    header: {
      schema: 1,
      commit: 'a'.repeat(40),
      ref: null,
      trigger: 'change',
      change: { id: '7', title: null },
      merges: null,
      actor: null,
      title: null,
      url: `https://host.example/runs/${run}`,
      sequence: null,
      startedAt: NOW,
    },
    kind: 'change',
    status: 'ended',
    outcome: 'success',
    planned: null,
    tasksEnded: 0,
    endedAt: NOW,
    runReceivedAt: NOW,
    attempts: [],
  }
}

describe('inheritanceRefusal', () => {
  it.each([
    ['a rerun', { ...RUN, attempt: 2 }, 'nothing is inherited: attempt 2 proves again everything the pull request reaches'],
    ['a run of no pull request', { ...RUN, change: null }, 'nothing is inherited: the run checks no pull request'],
    [
      'a fork',
      { ...RUN, change: { ...(RUN.change as NonNullable<CiRun['change']>), fork: true } },
      'nothing is inherited: the pull request comes from a fork',
    ],
    [
      'the label that asks for every task',
      { ...RUN, change: { ...(RUN.change as NonNullable<CiRun['change']>), labels: ['pipeline-run-all'] } },
      'nothing is inherited: the pull request carries the label pipeline-run-all',
    ],
    ['a host that hands no labels', { ...RUN, change: { ...(RUN.change as NonNullable<CiRun['change']>), labels: null } }, null],
    ['the first attempt of a pull request', RUN, null],
  ])('answers for %s', (_case, run, refusal) => {
    expect(inheritanceRefusal(run, 'pipeline-run-all')).toBe(refusal)
  })
})

describe('resultsOfLeg', () => {
  it('reads a leg the service holds as a results file: each origin in the pipeline words, a contradicted task failed', () => {
    const file = resultsOfLeg(legResults('90', TREE), 'linux', 'https://host.example/runs/90')
    expect({
      run: file.run,
      tested: file.tested,
      tasks: file.tasks.map((task) => [task.project, task.target, task.outcome, task.durationMs, task.inherited]),
    }).toEqual({
      run: { id: 90, attempt: 1, sha: 'd'.repeat(40), url: 'https://host.example/runs/90' },
      tested: { tree: TREE, head: null, base: null, merge: null },
      tasks: [
        ['lib-a', 'test', 'success', 400, undefined],
        [
          'lib-a',
          'build',
          'success',
          0,
          { run: 50, attempt: 2, sha: 'e'.repeat(40), url: null, tree: TREE, node: 'v24.0.0', endedAt: NOW - 5000 },
        ],
        ['lib-b', 'lint', 'failure', 400, undefined],
      ],
    })
  })

  it('names no tree for a leg that stood on none', () => {
    expect('tested' in resultsOfLeg(legResults('90', null), 'linux', null)).toBe(false)
  })

  it('reads an origin of a run on no host', () => {
    const held = legResults('90', TREE)
    const task = { ...(held.tasks[2] as LegResults['tasks'][number]), conflict: false }
    expect(resultsOfLeg({ ...held, tasks: [task] }, 'linux', null).tasks[0]?.inherited).toEqual({
      run: null,
      attempt: null,
      sha: null,
      url: null,
      tree: TREE,
      node: 'v24.0.0',
      endedAt: NOW - 5000,
    })
  })
})

describe('earlierSources', () => {
  /** The runs of the pull request: this one, then 90 and 80. */
  const RUNS: RunPage = { runs: [listed('100'), listed('90'), listed('80')], next: null }

  it('takes each leg from the newest earlier run that stood on a tree, and says where from', async () => {
    const lines: string[] = []
    const sources = await earlierSources({
      run: RUN,
      legs: ['linux', 'windows', 'macos'],
      service: {
        runs: async () => RUNS,
        results: async (ref, leg) => {
          if (leg === 'linux') return ref.run === '90' ? legResults('90', null) : legResults('80', TREE)
          return leg === 'macos' ? legResults(ref.run, TREE) : null
        },
      },
      now: NOW,
      say: (line) => lines.push(line),
    })
    expect({ legs: sources?.map((source) => [source.environment, source.name, source.proofs.size]), lines }).toEqual({
      legs: [
        ['linux', 'run 80', 2],
        ['macos', 'run 90', 2],
      ],
      lines: ['linux may inherit from run 80', 'macos may inherit from run 90'],
    })
  })

  it('asks for the results of the earlier runs alone, newest first, until one stands on a tree', async () => {
    const asked: string[] = []
    await earlierSources({
      run: RUN,
      legs: ['linux', 'windows'],
      service: {
        runs: async () => RUNS,
        results: async (ref, leg) => {
          asked.push(`${leg} of ${ref.run}`)
          return leg === 'linux' ? legResults(ref.run, TREE) : null
        },
      },
      now: NOW,
      say: () => undefined,
    })
    expect(asked).toEqual(['linux of 90', 'windows of 90', 'windows of 80'])
  })

  it('inherits nothing and says so in one line when the service cannot list the runs', async () => {
    const lines: string[] = []
    const sources = await earlierSources({
      run: RUN,
      legs: ['linux', 'windows'],
      service: { runs: async () => Promise.reject('offline'), results: async () => legResults('90', TREE) },
      now: NOW,
      say: (line) => lines.push(line),
    })
    expect({ sources, lines }).toEqual({ sources: null, lines: ['nothing is inherited: the run state could not be read (offline)'] })
  })

  it('inherits nothing on any leg, and says so in one line, when the results of one cannot be read', async () => {
    const lines: string[] = []
    const sources = await earlierSources({
      run: RUN,
      legs: ['linux', 'windows'],
      service: {
        runs: async () => RUNS,
        results: async (ref, leg) => (leg === 'linux' ? legResults(ref.run, TREE) : Promise.reject(createError('503'))),
      },
      now: NOW,
      say: (line) => lines.push(line),
    })
    expect({ sources, lines }).toEqual({ sources: null, lines: ['nothing is inherited: the run state could not be read (503)'] })
  })

  it('finds nothing, and asks nothing, for a run of no pull request', async () => {
    const asked: string[] = []
    const service = { runs: async (): Promise<RunPage> => (asked.push('runs'), RUNS), results: async () => null }
    const sources = await earlierSources({ run: { ...RUN, change: null }, legs: ['linux'], service, now: NOW, say: () => undefined })
    expect({ sources, asked }).toEqual({ sources: [], asked: [] })
  })
})
