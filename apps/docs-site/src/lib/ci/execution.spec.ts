import { fromLive, jobsAsChecks, outcomeOfConclusion, planCheckFor, workflowOf } from '@/host/github/live'
import { describe, expect, it } from 'vitest'
import { stringify } from '@hyperfrontend/immutable-api-utils/built-in-copy/json'
import { T0, checkRun, githubRun, sampleCheckRuns, samplePlan, sampleRecord } from './__test-utils__/fixtures'
import { allTasks, branchOf, conclusionOf, countStates, epochOf, fromRecord, spanOf } from './execution'

describe('fromRecord', () => {
  it('identifies the run with its branch and the ci workflow', () => {
    expect(fromRecord(sampleRecord()).run).toEqual(
      expect.objectContaining({ id: 1, number: 10, sha: 'abcdef1234567890', branch: 'main', event: 'push', workflow: 'ci' })
    )
  })

  it('gives every task its recorded outcome and timing', () => {
    const task = allTasks(fromRecord(sampleRecord())).find(
      (candidate) => candidate.id === 'lib-a:build' && candidate.environment === 'linux'
    )
    expect(task).toEqual(
      expect.objectContaining({ state: 'success', startedAt: T0 + 10_000, endedAt: T0 + 40_000, durationMs: 30_000, weight: 'heavy' })
    )
  })

  it('keeps the reasons a record holds', () => {
    expect(allTasks(fromRecord(sampleRecord()))[0]?.reasons).toEqual([expect.objectContaining({ rule: 'changed-input' })])
  })

  it('concludes a chain from its tasks', () => {
    expect(fromRecord(sampleRecord()).chains.map((chain) => [chain.project, chain.environment, chain.status])).toEqual([
      ['lib-a', 'linux', 'success'],
      ['lib-b', 'linux', 'failure'],
      ['lib-a', 'windows', 'success'],
    ])
  })

  it('spans a chain from its first start to its last end', () => {
    expect(fromRecord(sampleRecord()).chains[1]).toEqual(expect.objectContaining({ startedAt: T0, endedAt: T0 + 30_000 }))
  })

  it('completes every lane with its results', () => {
    expect(fromRecord(sampleRecord()).lanes).toEqual([
      expect.objectContaining({
        environment: 'linux',
        status: 'completed',
        conclusion: 'failure',
        startedAt: T0,
        endedAt: T0 + 60_000,
        complete: true,
      }),
      expect.objectContaining({ environment: 'windows', status: 'completed', conclusion: 'success', complete: true }),
    ])
  })

  it('runs the clock from the first lane start to the last lane end', () => {
    expect(fromRecord(sampleRecord()).clock).toEqual({ start: T0, end: T0 + 60_000 })
  })

  it('fails the run when a task failed', () => {
    expect(fromRecord(sampleRecord())).toEqual(expect.objectContaining({ status: 'completed', outcome: 'failure', source: 'record' }))
  })

  it('marks a run incomplete when a lane uploaded nothing', () => {
    const record = sampleRecord()
    const execution = fromRecord({ ...record, results: { linux: record.results.linux } })
    expect({ outcome: execution.outcome, windows: execution.lanes[1], task: execution.chains[2]?.tasks[0]?.state }).toEqual({
      outcome: 'incomplete',
      windows: expect.objectContaining({ complete: false, conclusion: null, startedAt: null }),
      task: 'unknown',
    })
  })

  it('counts the skipped tasks of the plan', () => {
    expect(fromRecord(sampleRecord()).plan).toEqual(expect.objectContaining({ mode: 'affected', main: true, skipped: 1, truncated: false }))
  })
})

describe('fromLive', () => {
  const readAt = T0 + 45_000

  it('reads the plan from its check run', () => {
    expect(fromLive(githubRun(), sampleCheckRuns(), readAt).plan).toEqual(
      expect.objectContaining({ mode: 'affected', skipped: 1, truncated: false, environments: ['linux', 'windows'] })
    )
  })

  it('leaves the plan null before it is published', () => {
    expect(fromLive(githubRun(), [checkRun('linux')], readAt).plan).toBeNull()
  })

  it('gives an ended task its outcome and timing', () => {
    const task = fromLive(githubRun(), sampleCheckRuns(), readAt).chains[0]?.tasks[1]
    expect(task).toEqual(
      expect.objectContaining({ id: 'lib-a:build', state: 'success', startedAt: T0 + 10_000, endedAt: T0 + 40_000, durationMs: 30_000 })
    )
  })

  it('marks a task ready when every need succeeded', () => {
    expect(fromLive(githubRun(), sampleCheckRuns(), readAt).chains[0]?.tasks[2]?.state).toBe('ready')
  })

  it('marks a task blocked while a need has not succeeded', () => {
    const checks = sampleCheckRuns().map((check) =>
      check.name === 'lib-a (linux)'
        ? { ...check, output: { ...check.output, text: check.output.text?.replace(/,\{"id":"lib-a:build"[^}]*\}/, '') ?? null } }
        : check
    )
    expect(fromLive(githubRun(), checks, readAt).chains[0]?.tasks.map((task) => task.state)).toEqual(['success', 'ready', 'blocked'])
  })

  it('marks the tasks of a chain without a check run queued', () => {
    expect(fromLive(githubRun(), sampleCheckRuns(), readAt).chains[2]?.tasks.map((task) => task.state)).toEqual(['queued', 'queued'])
  })

  it('marks a chain running while its check run is in progress', () => {
    expect(fromLive(githubRun(), sampleCheckRuns(), readAt).chains.map((chain) => chain.status)).toEqual(['running', 'running', 'queued'])
  })

  it('reads the lanes from the environment check runs', () => {
    expect(fromLive(githubRun(), sampleCheckRuns(), readAt).lanes).toEqual([
      expect.objectContaining({ environment: 'linux', status: 'running', url: 'https://example.test/checks/linux' }),
      expect.objectContaining({ environment: 'windows', status: 'queued', startedAt: null }),
    ])
  })

  it('keeps the other jobs as stages in start order', () => {
    expect(fromLive(githubRun(), sampleCheckRuns(), readAt).stages.map((stage) => [stage.name, stage.status])).toEqual([
      ['status', 'queued'],
      ['plan', 'completed'],
    ])
  })

  it('runs the clock to the read while the run is in progress', () => {
    expect(fromLive(githubRun(), sampleCheckRuns(), readAt).clock).toEqual({ start: epochOf('2023-11-14T22:13:20.000Z'), end: readAt })
  })

  it('ends the clock at the last job once completed', () => {
    const run = githubRun({ status: 'completed', conclusion: 'success', updated_at: '2023-11-14T22:20:00.000Z' })
    expect(fromLive(run, sampleCheckRuns(), readAt)).toEqual(
      expect.objectContaining({
        status: 'completed',
        outcome: 'success',
        clock: { start: epochOf(run.run_started_at), end: epochOf(run.updated_at) },
      })
    )
  })

  it('marks unended tasks unknown once their lane completed without listing them', () => {
    const checks = sampleCheckRuns().map((check) =>
      check.name === 'linux' ? { ...check, status: 'completed', conclusion: 'failure' } : check
    )
    expect(fromLive(githubRun(), checks, readAt).chains[0]?.tasks[2]?.state).toBe('unknown')
  })

  it('treats every unended task as ready when the plan dropped its needs', () => {
    const checks = sampleCheckRuns().map((check) =>
      check.name === 'pipeline plan'
        ? { ...check, output: { ...check.output, text: check.output.text?.replace('"truncated":false', '"truncated":true') ?? null } }
        : check
    )
    expect(fromLive(githubRun(), checks, readAt).plan?.truncated).toBe(true)
  })
})

describe('a rerun of some jobs, recorded', () => {
  const HOUR = 3_600_000
  const rerun = () => {
    const record = sampleRecord()
    const linux = record.results.linux as NonNullable<typeof record.results.linux>
    const windows = record.results.windows as NonNullable<typeof record.results.windows>
    return {
      ...record,
      run: { ...record.run, attempt: 2 },
      results: {
        linux: {
          ...linux,
          startedAt: linux.startedAt + HOUR,
          endedAt: linux.endedAt + HOUR,
          tasks: linux.tasks.map((task) => ({ ...task, startedAt: (task.startedAt ?? 0) + HOUR, endedAt: (task.endedAt ?? 0) + HOUR })),
          run: { id: 1, attempt: 2 },
        },
        windows: { ...windows, run: { id: 1, attempt: 1 } },
      },
    }
  }

  it('marks the environment the attempt did not run again as carried over from the attempt that ran it', () => {
    expect(fromRecord(rerun()).lanes.map((lane) => [lane.environment, lane.carried, lane.ranIn])).toEqual([
      ['linux', false, null],
      ['windows', true, 1],
    ])
  })

  it('runs the clock over what the attempt executed, not back to the attempt before it', () => {
    const execution = fromRecord(rerun())
    expect((execution.clock.end ?? 0) - (execution.clock.start ?? 0)).toBeLessThan(HOUR)
  })

  it('keeps the carried results, which still decide what the run stands as', () => {
    const execution = fromRecord(rerun())
    expect([execution.run.attempt, execution.outcome, countStates(allTasks(execution)).success]).toEqual([2, 'failure', 6])
  })

  it('carries nothing over in a record whose results name no attempt', () => {
    expect(fromRecord(sampleRecord()).lanes.every((lane) => !lane.carried)).toBe(true)
  })
})

describe('fromLive, one attempt among several', () => {
  const readAt = T0 + 7_200_000
  const first = '2023-11-14T22:13:30.000Z'
  const second = '2023-11-14T23:30:00.000Z'
  const state = (outcome: 'success' | 'failure') =>
    stringify({
      schema: 1,
      project: 'lib-a',
      environment: 'linux',
      total: 3,
      tasks: [{ id: 'lib-a:typecheck', outcome, exitCode: 0, detail: null, startedAt: T0, endedAt: T0 + 1 }],
    })
  const plan = checkRun('pipeline plan', {
    id: 1,
    status: 'completed',
    conclusion: 'success',
    started_at: first,
    output: { title: null, summary: null, text: stringify(samplePlan()) },
  })
  const rerun = githubRun({ run_attempt: 2, run_started_at: second, updated_at: second })
  const jobs = [
    checkRun('linux', { id: 20, started_at: second }),
    checkRun('windows', {
      id: 21,
      status: 'completed',
      conclusion: 'success',
      started_at: first,
      completed_at: '2023-11-14T22:40:00.000Z',
    }),
    checkRun('plan', { id: 22, status: 'completed', conclusion: 'success', started_at: first, completed_at: first }),
  ]
  const stale = checkRun('lib-a (linux)', {
    id: 10,
    status: 'completed',
    conclusion: 'failure',
    started_at: first,
    completed_at: first,
    output: { title: null, summary: null, text: state('failure') },
  })

  it('marks the jobs the attempt did not run again as carried over', () => {
    const execution = fromLive(rerun, [plan, ...jobs], readAt)
    expect([
      execution.lanes.map((lane) => [lane.environment, lane.carried, lane.ranIn]),
      execution.stages.map((stage) => [stage.name, stage.carried]),
    ]).toEqual([
      [
        ['linux', false, null],
        ['windows', true, 1],
      ],
      [['plan', true]],
    ])
  })

  it("never reads the chain an earlier attempt left on a runner this attempt runs again as this attempt's", () => {
    const execution = fromLive(rerun, [plan, ...jobs, stale], readAt)
    expect([execution.chains[0]?.status, execution.chains[0]?.tasks.map((task) => task.state)]).toEqual([
      'queued',
      ['queued', 'queued', 'queued'],
    ])
  })

  it('reads the chain of a carried runner from the attempt that ran it', () => {
    const kept = checkRun('lib-a (windows)', {
      id: 11,
      status: 'completed',
      conclusion: 'success',
      started_at: first,
      completed_at: first,
      output: { title: null, summary: null, text: state('success').replace('"linux"', '"windows"') },
    })
    const execution = fromLive(rerun, [plan, ...jobs, kept], readAt)
    expect(execution.chains.find((chain) => chain.environment === 'windows')?.tasks[0]?.state).toBe('success')
  })

  it('starts the clock at the attempt, not at the run', () => {
    expect(fromLive(rerun, [plan, ...jobs], readAt).clock).toEqual({ start: epochOf(second), end: readAt })
  })

  it('reads an earlier attempt from the check runs that started before the next one did', () => {
    const earlier = githubRun({ run_attempt: 1, status: 'completed', conclusion: 'failure', updated_at: '2023-11-14T22:50:00.000Z' })
    const fresh = checkRun('lib-a (linux)', {
      id: 30,
      started_at: '2023-11-14T23:31:00.000Z',
      output: { title: null, summary: null, text: state('success') },
    })
    const execution = fromLive(
      earlier,
      [
        plan,
        ...jobsAsChecks([
          {
            id: 5,
            name: 'linux',
            status: 'completed',
            conclusion: 'failure',
            started_at: first,
            completed_at: '2023-11-14T22:45:00.000Z',
            html_url: null,
          },
        ]),
        stale,
        fresh,
      ],
      readAt,
      {
        nextStartedAt: epochOf(second),
      }
    )
    expect([execution.run.attempt, execution.outcome, execution.chains[0]?.tasks[0]?.state, execution.lanes[0]?.carried]).toEqual([
      1,
      'failure',
      'failure',
      false,
    ])
  })

  it('goes by the run and attempt a check run names over any time', () => {
    const named = (id: number, origin: string, outcome: 'success' | 'failure') =>
      checkRun('lib-a (linux)', {
        id,
        external_id: origin,
        started_at: second,
        output: { title: null, summary: null, text: state(outcome) },
      })
    const execution = fromLive(
      rerun,
      [plan, ...jobs, named(40, '2/2', 'success'), named(41, '7/2', 'failure'), named(42, '2/3', 'failure')],
      readAt
    )
    expect(execution.chains[0]?.tasks[0]?.state).toBe('success')
  })

  it('ignores a check run another run on the same commit left before this one was created', () => {
    const other = checkRun('lib-a (linux)', {
      id: 50,
      started_at: '2023-11-14T21:00:00.000Z',
      output: { title: null, summary: null, text: state('failure') },
    })
    expect(fromLive(githubRun(), [plan, checkRun('linux'), other], readAt).chains[0]?.status).toBe('queued')
  })
})

describe('helpers', () => {
  it.each([
    ['refs/heads/main', 'main'],
    ['refs/tags/v1', null],
  ])('reads the branch of %s', (ref, branch) => {
    expect(branchOf(ref)).toBe(branch)
  })

  it.each([
    ['.github/workflows/ci-main.yml', 'ci'],
    ['.github/workflows/ci-pr.yml', 'pr'],
    ['.github/workflows/full-run.yml', 'other'],
  ])('names the workflow of %s', (path, workflow) => {
    expect(workflowOf(path)).toBe(workflow)
  })

  it.each([
    ['success', 'success'],
    ['cancelled', 'cancelled'],
    ['timed_out', 'failure'],
    ['neutral', null],
    [null, null],
  ])('maps the conclusion %s', (conclusion, outcome) => {
    expect(outcomeOfConclusion(conclusion)).toBe(outcome)
  })

  it('reads an ISO time', () => {
    expect(epochOf('2023-11-14T22:13:20.000Z')).toBe(1_700_000_000_000)
  })

  it('reads nothing from a missing time', () => {
    expect(epochOf(null)).toBeNull()
  })

  it('fails a conclusion over a skipped task', () => {
    expect(conclusionOf(['success', 'skipped'])).toBe('failure')
  })

  it('cancels a conclusion with no failure', () => {
    expect(conclusionOf(['success', 'cancelled'])).toBe('cancelled')
  })

  it('spans known times only', () => {
    expect(spanOf([null, 5, 3], [null, 9, 4])).toEqual({ start: 3, end: 9 })
  })

  it('picks the plan check run that started first after the run', () => {
    const candidates = [
      checkRun('pipeline plan', { id: 1, started_at: '2023-11-14T22:00:00.000Z' }),
      checkRun('pipeline plan', { id: 3, started_at: '2023-11-14T23:30:00.000Z' }),
      checkRun('pipeline plan', { id: 2, started_at: '2023-11-14T22:14:00.000Z' }),
    ]
    expect(planCheckFor(candidates, epochOf('2023-11-14T22:13:20.000Z'))?.id).toBe(2)
  })

  it('falls back to the newest plan check run', () => {
    const candidates = [
      checkRun('pipeline plan', { id: 1, started_at: '2023-11-14T22:00:00.000Z' }),
      checkRun('pipeline plan', { id: 2, started_at: '2023-11-14T22:14:00.000Z' }),
    ]
    expect(planCheckFor(candidates, epochOf('2023-11-15T00:00:00.000Z'))?.id).toBe(2)
  })

  it('picks the plan check run that names the run over any other', () => {
    const candidates = [
      checkRun('pipeline plan', { id: 1, started_at: '2023-11-14T22:14:00.000Z' }),
      checkRun('pipeline plan', { id: 2, started_at: '2023-11-14T22:15:00.000Z', external_id: '8/1' }),
      checkRun('pipeline plan', { id: 3, started_at: '2023-11-14T22:16:00.000Z', external_id: '9/1' }),
    ]
    expect([
      planCheckFor(candidates, epochOf('2023-11-14T22:13:20.000Z'), 9)?.id,
      planCheckFor(candidates, epochOf('2023-11-14T22:13:20.000Z'), 4)?.id,
    ]).toEqual([3, 1])
  })

  it('finds no plan check run among none', () => {
    expect(planCheckFor([], null)).toBeNull()
  })

  it('counts every state', () => {
    expect(countStates(allTasks(fromRecord(sampleRecord())))).toEqual(expect.objectContaining({ success: 6, failure: 1, unknown: 0 }))
  })
})
