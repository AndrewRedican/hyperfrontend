import type { RunIndex } from './model'
import type { Observation } from './run-browser'
import { fromLive } from '@/host/github/live'
import { WORKFLOW_ACTOR, kindOf, mergeRuns, observeAttempt, pullOfTitle } from '@/host/github/runs'
import { describe, expect, it } from 'vitest'
import { githubRun, sampleCheckRuns, sampleRecord } from './__test-utils__/fixtures'
import { fromRecord } from './execution'
import {
  DEFAULT_QUERY,
  PAGE_SIZE,
  attemptKey,
  durationOf,
  matchesText,
  newestRun,
  observe,
  outcomeRank,
  passesFilter,
  queryRuns,
  runRef,
} from './run-browser'

const index: RunIndex = {
  schema: 1,
  runs: [
    {
      id: 2,
      number: 11,
      attempt: 1,
      sha: 'fedcba0987654321',
      ref: 'refs/heads/main',
      event: 'push',
      url: 'https://example.test/runs/2',
      recordedAt: 1_700_000_900_000,
      mode: 'affected',
      main: true,
      environments: ['linux', 'windows'],
      chains: 3,
      tasks: 7,
      outcome: 'failure',
    },
    {
      id: 1,
      number: 10,
      attempt: 1,
      sha: 'abcdef1234567890',
      ref: 'refs/heads/main',
      event: 'push',
      url: 'https://example.test/runs/1',
      recordedAt: 1_699_999_000_000,
      mode: 'all',
      main: true,
      environments: ['linux'],
      chains: 2,
      tasks: 4,
      outcome: 'success',
    },
  ],
}

const listed = [
  githubRun({ status: 'completed', conclusion: 'failure', updated_at: '2023-11-14T22:30:00.000Z' }),
  githubRun({
    id: 3,
    run_number: 12,
    path: '.github/workflows/ci-pr.yml',
    head_branch: 'feature',
    event: 'pull_request',
    created_at: '2023-11-14T23:00:00.000Z',
    run_started_at: '2023-11-14T23:00:00.000Z',
  }),
]

describe('mergeRuns', () => {
  it('lists every run once, newest first', () => {
    expect(mergeRuns(index, listed).map((run) => run.id)).toEqual([3, 2, 1])
  })

  it('joins a record with its listing', () => {
    expect(mergeRuns(index, listed)[1]).toEqual(
      expect.objectContaining({
        recorded: true,
        listed: true,
        plan: expect.objectContaining({ tasks: 7, chains: 3 }),
        outcome: 'failure',
        startedAt: 1_700_000_000_000,
        endedAt: 1_700_001_000_000,
        title: 'feat: something',
      })
    )
  })

  it('orders a record alone by its recording, and cannot say whether GitHub still has a run older than those it listed', () => {
    expect(mergeRuns(index, listed)[2]).toEqual(
      expect.objectContaining({ recorded: true, listed: null, at: 1_699_999_000_000, startedAt: null })
    )
  })

  it('keeps a listing alone with what GitHub knows, its plan unread', () => {
    expect(mergeRuns(index, listed)[0]).toEqual(
      expect.objectContaining({
        workflow: 'pr',
        kind: 'pull-request',
        status: 'in_progress',
        recorded: false,
        plan: null,
        branch: 'feature',
      })
    )
  })

  it('lists nothing before either source is read', () => {
    expect(mergeRuns(null, null)).toEqual([])
  })

  it('reads the times the index keeps for a run GitHub does not list', () => {
    const timed: RunIndex = { schema: 1, runs: [{ ...(index.runs[1] as RunIndex['runs'][number]), startedAt: 10, endedAt: 70 }] }
    expect(durationOf(mergeRuns(timed, null)[0] as never)).toBe(60)
  })

  it('knows a run GitHub no longer has: its number falls among those listed, and it is not', () => {
    const around = [githubRun({ id: 7, run_number: 9, status: 'completed' }), githubRun({ id: 8, run_number: 12, status: 'completed' })]
    const known = mergeRuns(index, around).map((run) => [run.number, run.listed] as const)
    expect([...known].sort((left, right) => left[0] - right[0])).toEqual([
      [9, true],
      [10, false],
      [11, false],
      [12, true],
    ])
  })
})

describe('attempts', () => {
  const rerun = githubRun({
    run_attempt: 2,
    status: 'in_progress',
    created_at: '2023-11-14T22:13:20.000Z',
    run_started_at: '2023-11-15T10:00:00.000Z',
    triggering_actor: { login: 'someone' },
  })
  const [run] = mergeRuns(index, [rerun]).filter((candidate) => candidate.id === 2)

  it('never words a running attempt with the record of the one before it', () => {
    expect({ attempt: run?.attempt, status: run?.status, outcome: run?.outcome, recorded: run?.recorded }).toEqual({
      attempt: 2,
      status: 'in_progress',
      outcome: null,
      recorded: false,
    })
  })

  it('lists each attempt with its own state, source and start', () => {
    expect(
      run?.attempts.map((attempt) => [attempt.attempt, attempt.status, attempt.outcome, attempt.record, attempt.startedAt, attempt.actor])
    ).toEqual([
      [1, 'completed', 'failure', 'runs/2.json', 1_700_000_000_000, null],
      [2, 'in_progress', null, null, 1_700_042_400_000, 'someone'],
    ])
  })

  it('lists an attempt nothing is known of as unread', () => {
    const later = mergeRuns(null, [githubRun({ run_attempt: 3, status: 'completed', conclusion: 'success' })])[0]
    expect(later?.attempts.map((attempt) => [attempt.attempt, attempt.status])).toEqual([
      [1, null],
      [2, null],
      [3, 'completed'],
    ])
  })

  it('reads the attempts an index entry lists, each from its own record', () => {
    const entry = index.runs[0] as RunIndex['runs'][number]
    const apart: RunIndex = {
      schema: 1,
      runs: [
        {
          ...entry,
          attempt: 2,
          outcome: 'success',
          attempts: [
            { attempt: 1, recordedAt: 5, outcome: 'failure', startedAt: 100, endedAt: 400, executed: ['linux', 'windows'] },
            { attempt: 2, recordedAt: 9, outcome: 'success', startedAt: 900, endedAt: 1000, executed: ['linux'], actor: 'someone' },
          ],
        },
      ],
    }
    const [merged] = mergeRuns(apart, null)
    expect(
      merged?.attempts.map((attempt) => [attempt.record, attempt.outcome, attempt.executed, attempt.actor, durationOf(attempt)])
    ).toEqual([
      ['runs/2-1.json', 'failure', ['linux', 'windows'], null, 300],
      ['runs/2-2.json', 'success', ['linux'], 'someone', 100],
    ])
  })
})

describe('observations', () => {
  const observation = (over: Partial<Observation>): Observation => ({
    id: 2,
    attempt: 1,
    status: 'completed',
    outcome: 'success',
    conclusion: 'success',
    startedAt: 1,
    endedAt: 2,
    plan: { mode: 'affected', main: false, environments: ['linux'], chains: 4, tasks: 9 },
    progress: null,
    executed: ['linux'],
    live: true,
    readAt: 500,
    ...over,
  })
  const watch = (seen: Observation, listedAt: number | null) =>
    mergeRuns(null, [githubRun({ status: 'in_progress' })], new Map([[attemptKey(seen.id, seen.attempt), seen]]), listedAt)[0]

  it('completes a row the moment a read sees its run complete, whatever an older list says', () => {
    expect(watch(observation({ readAt: 500 }), 900)).toEqual(expect.objectContaining({ status: 'completed', outcome: 'success' }))
  })

  it('goes by the newer of a read and the list while the run is under way', () => {
    const running = observation({ status: 'in_progress', outcome: null, conclusion: null, endedAt: null, progress: { ended: 3, total: 9 } })
    expect([
      watch({ ...running, readAt: 950 }, 900)?.attempts[0]?.progress,
      watch({ ...running, readAt: 500 }, 900)?.attempts[0]?.progress,
    ]).toEqual([{ ended: 3, total: 9 }, null])
  })

  it('gives a run its plan once any read has seen it', () => {
    expect(watch(observation({}), 900)?.plan).toEqual(expect.objectContaining({ chains: 4, tasks: 9 }))
  })

  it('learns of an attempt the list has not caught up with', () => {
    expect(watch(observation({ attempt: 2, status: 'in_progress', outcome: null, endedAt: null }), 100)?.attempt).toBe(2)
  })

  it("lists how an earlier attempt ended from GitHub's word on it alone", () => {
    const word = observeAttempt(
      githubRun({ run_attempt: 1, status: 'completed', conclusion: 'failure', updated_at: '2023-11-14T22:30:00.000Z' }),
      5
    )
    const [run] = mergeRuns(null, [githubRun({ run_attempt: 2 })], new Map([[attemptKey(word.id, word.attempt), word]]), 900)
    expect(
      run?.attempts.map((attempt) => [attempt.attempt, attempt.status, attempt.outcome, durationOf(attempt), attempt.executed])
    ).toEqual([
      [1, 'completed', 'failure', 1_000_000, null],
      [2, 'in_progress', null, null, null],
    ])
  })

  it('observes a record and a live read alike', () => {
    const recorded = observe(fromRecord(sampleRecord()))
    const live = observe(fromLive(githubRun(), sampleCheckRuns(), 1_700_000_100_000))
    expect([
      [recorded.live, recorded.status, recorded.plan?.tasks, recorded.progress, recorded.executed],
      [live.live, live.status, live.endedAt, typeof live.progress?.ended],
    ]).toEqual([
      [false, 'completed', 7, { ended: 7, total: 7 }, ['linux', 'windows']],
      [true, 'in_progress', null, 'number'],
    ])
  })
})

describe('kinds and pull requests', () => {
  it.each([
    ['pr', 'pull_request', null, null, false, 'pull-request'],
    ['ci', 'push', 'someone', 'affected', true, 'merge'],
    ['ci', 'push', 'someone', 'affected', false, 'push'],
    ['ci', 'workflow_dispatch', WORKFLOW_ACTOR, null, false, 'full'],
    ['ci', 'workflow_dispatch', null, 'all', false, 'full'],
    ['ci', 'workflow_dispatch', 'someone', 'affected', false, 'dispatch'],
    ['ci', 'workflow_dispatch', 'someone', null, false, 'dispatch'],
  ] as const)('reads %s on %s by %s planning %s as %s', (workflow, event, actor, mode, merges, kind) => {
    expect(kindOf(workflow, event, actor, mode, merges)).toBe(kind)
  })

  it.each([
    ['Merge pull request #215 from owner/week-1', { number: 215, branch: 'week-1' }],
    ['Add the thing (#42)', { number: 42, branch: null }],
    ['feat: something', null],
    [null, null],
  ])('reads the pull request of %j', (title, pull) => {
    expect(pullOfTitle(title)).toEqual(pull)
  })

  it('ties a pull request run to the merge of its branch, and names the merge by the pull request title', () => {
    const merge = githubRun({ id: 9, run_number: 20, status: 'completed', display_title: 'Merge pull request #215 from owner/feature' })
    const check = githubRun({
      id: 3,
      run_number: 382,
      path: '.github/workflows/ci-pr.yml',
      event: 'pull_request',
      head_branch: 'feature',
      display_title: 'Add the thing',
      created_at: '2023-11-14T20:00:00.000Z',
      run_started_at: '2023-11-14T20:00:00.000Z',
    })
    expect(mergeRuns(null, [merge, check]).map((run) => [runRef(run), run.kind, run.pr, run.title])).toEqual([
      ['ci #20', 'merge', 215, 'Add the thing'],
      ['pr #382', 'pull-request', 215, 'Add the thing'],
    ])
  })

  it('takes the pull request GitHub names while it is open', () => {
    const open = githubRun({ path: '.github/workflows/ci-pr.yml', event: 'pull_request', head_branch: 'x', pull_requests: [{ number: 7 }] })
    expect(mergeRuns(null, [open])[0]?.pr).toBe(7)
  })
})

describe('newestRun', () => {
  it('picks the newest', () => {
    expect(newestRun(mergeRuns(index, listed))?.id).toBe(3)
  })

  it('picks nothing from nothing', () => {
    expect(newestRun([])).toBeNull()
  })
})

describe('queryRuns', () => {
  const runs = mergeRuns(index, listed)

  it('keeps the failed runs', () => {
    expect(queryRuns(runs, { ...DEFAULT_QUERY, filter: 'failed' }).rows.map((run) => run.id)).toEqual([2])
  })

  it('keeps the active runs', () => {
    expect(queryRuns(runs, { ...DEFAULT_QUERY, filter: 'active' }).rows.map((run) => run.id)).toEqual([3])
  })

  it('finds text in the branch', () => {
    expect(queryRuns(runs, { ...DEFAULT_QUERY, text: 'FEAT' }).rows.map((run) => run.id)).toEqual([3, 2])
  })

  it('orders by the tasks planned, a run whose plan is unread last', () => {
    expect(queryRuns(runs, { ...DEFAULT_QUERY, sort: 'tasks', descending: true }).rows.map((run) => run.id)).toEqual([2, 1, 3])
  })

  it('orders by outcome with failures first', () => {
    expect(queryRuns(runs, { ...DEFAULT_QUERY, sort: 'outcome', descending: false }).rows.map((run) => run.id)).toEqual([2, 3, 1])
  })

  it('orders by duration with unknown durations last', () => {
    expect(queryRuns(runs, { ...DEFAULT_QUERY, sort: 'duration', descending: true }).rows.map((run) => run.id)).toEqual([2, 3, 1])
  })

  it('pages the rows', () => {
    const many = [...new Array(25).keys()].map((offset) => ({
      ...(runs[0] as (typeof runs)[number]),
      id: 100 + offset,
      number: 100 + offset,
      at: offset,
    }))
    expect(queryRuns(many, { ...DEFAULT_QUERY, page: 2 })).toEqual(
      expect.objectContaining({ total: 25, pages: 3, page: 2, rows: expect.any(Array) })
    )
  })

  it('holds a page to the last one', () => {
    expect(queryRuns(runs, { ...DEFAULT_QUERY, page: 9 }).page).toBe(0)
  })

  it('fills a page with at most the page size', () => {
    const many = [...new Array(25).keys()].map((offset) => ({ ...(runs[0] as (typeof runs)[number]), id: 100 + offset, at: offset }))
    expect(queryRuns(many, DEFAULT_QUERY).rows).toHaveLength(PAGE_SIZE)
  })
})

describe('helpers', () => {
  it('ranks an active run between a cancellation and an incomplete record', () => {
    expect(mergeRuns(index, listed).map(outcomeRank)).toEqual([2, 0, 5])
  })

  it('reads a duration from the start and end', () => {
    expect(durationOf(mergeRuns(index, listed)[1] as never)).toBe(1_000_000)
  })

  it('passes the ci filter for a main workflow run', () => {
    expect(passesFilter(mergeRuns(index, listed)[1] as never, 'ci')).toBe(true)
  })

  it('numbers a run in its own workflow', () => {
    expect(mergeRuns(index, listed).map(runRef)).toEqual(['pr #12', 'ci #11', 'ci #10'])
  })

  it('matches a run by its number in its workflow, and a pull request by its number alone', () => {
    const merge = mergeRuns(null, [githubRun({ display_title: 'Merge pull request #215 from owner/feature' })])[0] as never
    expect([matchesText(merge, 'ci #11'), matchesText(merge, '#215'), matchesText(merge, '#21'), matchesText(merge, '#11')]).toEqual([
      true,
      true,
      false,
      false,
    ])
  })
})
