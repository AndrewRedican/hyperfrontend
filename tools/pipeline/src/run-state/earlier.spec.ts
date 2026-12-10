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

  it('takes each leg from the newest earlier run that stood on a tree, else from the CI host, and says where from', async () => {
    const lines: string[] = []
    const sources = await earlierSources({
      run: RUN,
      legs: ['linux', 'windows', 'macos'],
      service: {
        runs: async () => RUNS,
        results: async (ref, leg) => {
          if (leg === 'linux') return ref.run === '90' ? legResults('90', null) : legResults('80', TREE)
          if (ref.run === '90') throw createError('the run-state service did not answer')
          return null
        },
      },
      host: async (leg) => (leg === 'windows' ? { run: '70', results: { ...resultsOfLeg(legResults('70', TREE), 'linux', null) } } : null),
      now: NOW,
      say: (line) => lines.push(line),
    })
    expect({ legs: sources.map((source) => [source.environment, source.name, source.proofs.size]), lines }).toEqual({
      legs: [
        ['linux', 'run 80', 2],
        ['windows', 'run 70', 2],
      ],
      lines: ['linux may inherit from run 80', 'windows may inherit from run 70, as the CI host kept it'],
    })
  })

  it('asks the CI host when the service cannot list the runs, and passes over a file of another shape', async () => {
    const lines: string[] = []
    const sources = await earlierSources({
      run: RUN,
      legs: ['linux', 'windows'],
      service: { runs: async () => Promise.reject('offline'), results: async () => null },
      host: async (leg) =>
        leg === 'linux'
          ? { run: '70', results: { tested: { tree: TREE }, node: 'v24.0.0', tasks: 5 } }
          : Promise.reject(createError('403')),
      now: NOW,
      say: (line) => lines.push(line),
    })
    expect({ sources, lines }).toEqual({
      sources: [],
      lines: ['the run state could not list the earlier runs of the pull request (offline): the CI host is asked instead'],
    })
  })

  it('names the error the service failed to list the runs with', async () => {
    const lines: string[] = []
    await earlierSources({
      run: RUN,
      legs: [],
      service: { runs: async () => Promise.reject(createError('503')), results: async () => null },
      host: null,
      now: NOW,
      say: (line) => lines.push(line),
    })
    expect(lines).toEqual(['the run state could not list the earlier runs of the pull request (503): the CI host is asked instead'])
  })

  it('finds nothing with neither the service nor the host, and asks nothing for a run of no pull request', async () => {
    const asked: string[] = []
    const service = { runs: async (): Promise<RunPage> => (asked.push('runs'), RUNS), results: async () => null }
    const sources = [
      await earlierSources({ run: RUN, legs: ['linux'], service: null, host: null, now: NOW, say: () => undefined }),
      await earlierSources({ run: { ...RUN, change: null }, legs: ['linux'], service, host: null, now: NOW, say: () => undefined }),
    ]
    expect({ sources, asked }).toEqual({ sources: [[], []], asked: [] })
  })
})
