import type { RunKind, RunSummary } from './run-browser'
import { describe, expect, it } from 'vitest'
import { DEFAULT_QUERY, PAGE_SIZE, familiesOf, familyKey, queryRuns, supersededRuns } from './run-browser'

/**
 * A run as the browser lists one.
 *
 * @param id - The run id, which is also when it started
 * @param kind - What the run is for
 * @param pr - The pull request, or null
 * @param outcome - What it ended as
 * @returns The run, ended, with one attempt
 */
function run(id: number, kind: RunKind, pr: number | null, outcome: RunSummary['outcome'] = 'success'): RunSummary {
  return {
    id,
    number: id,
    workflow: kind === 'pull-request' ? 'pr' : 'ci',
    kind,
    pr,
    event: 'push',
    actor: null,
    scheduled: false,
    sha: `sha${id}`,
    branch: kind === 'pull-request' ? `branch-${pr ?? 'x'}` : 'main',
    title: null,
    url: '',
    attempt: 1,
    attempts: [],
    status: 'completed',
    outcome,
    conclusion: outcome,
    plan: null,
    startedAt: id,
    endedAt: id + 1,
    at: id,
  }
}

const runs = [
  run(7, 'merge', 227),
  run(6, 'pull-request', 227),
  run(5, 'merge', 226, 'failure'),
  run(4, 'pull-request', 226),
  run(3, 'pull-request', 226, 'failure'),
  run(2, 'push', null),
  run(1, 'full', null),
]

describe('familyKey', () => {
  it.each([
    [run(1, 'pull-request', 227), 'pr:227'],
    [run(2, 'merge', 227), 'pr:227'],
    [run(3, 'pull-request', null), 'branch:branch-x'],
    [{ ...run(4, 'pull-request', null), branch: null }, 'run:4'],
    [run(5, 'push', null), 'run:5'],
    [run(6, 'full', 227), 'run:6'],
  ])('gathers %o under %s', (summary, key) => {
    expect(familyKey(summary)).toBe(key)
  })
})

describe('familiesOf', () => {
  it('stands the newest run of a change on the ones before it, newest first', () => {
    expect(
      familiesOf([...runs].reverse()).map((family) => [family.key, family.head.id, family.earlier.map((earlier) => earlier.id)])
    ).toEqual([
      ['run:1', 1, []],
      ['run:2', 2, []],
      ['pr:226', 5, [4, 3]],
      ['pr:227', 7, [6]],
    ])
  })
})

describe('supersededRuns', () => {
  it('names every run a later run of the same change follows', () => {
    expect([...supersededRuns(runs)].sort()).toEqual([3, 4, 6])
  })
})

describe('queryRuns', () => {
  it('orders the families by their newest run', () => {
    expect(queryRuns(runs, DEFAULT_QUERY).rows.map((family) => family.head.id)).toEqual([7, 5, 2, 1])
  })

  it('counts the families and the runs it keeps apart', () => {
    expect(queryRuns(runs, DEFAULT_QUERY)).toEqual(expect.objectContaining({ total: 4, runs: 7, pages: 1, page: 0 }))
  })

  it('gathers what a filter keeps of a family under the newest run kept', () => {
    expect(
      queryRuns(runs, { ...DEFAULT_QUERY, filter: 'pr' }).rows.map((family) => [
        family.head.id,
        family.earlier.map((earlier) => earlier.id),
      ])
    ).toEqual([
      [6, []],
      [4, [3]],
    ])
  })

  it('orders the families by a column of their newest run', () => {
    expect(queryRuns(runs, { ...DEFAULT_QUERY, sort: 'outcome', descending: false }).rows.map((family) => family.head.id)).toEqual([
      5, 1, 2, 7,
    ])
  })

  it('pages by family, and stays within the pages', () => {
    const many = Array.from({ length: PAGE_SIZE + 2 }, (_, index) => run(index + 1, 'push', null))
    expect(queryRuns(many, { ...DEFAULT_QUERY, page: 9 })).toEqual(
      expect.objectContaining({ total: PAGE_SIZE + 2, pages: 2, page: 1, rows: [expect.anything(), expect.anything()] })
    )
  })
})
