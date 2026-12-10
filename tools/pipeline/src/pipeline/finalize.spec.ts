import type { RunSink } from '@hyperfrontend/forge/runs'
import type { RunStateWriter } from '@hyperfrontend/forge/runs/client'
import type { Plan, RunResults, TaskResult } from './model'
import { describe, expect, it } from '@hyperfrontend/testing'
import { sendLeg } from '../run-state/writer'
import { closeStopped, settleChecks } from './finalize'

/** A plan of two chains. */
const PLAN: Plan = {
  base: 'abc',
  head: null,
  mode: 'affected',
  main: false,
  targets: ['build'],
  drift: [],
  chains: [
    {
      project: 'lib-a',
      environment: 'linux',
      order: 0,
      tasks: [
        {
          id: 'lib-a:typecheck',
          project: 'lib-a',
          target: 'typecheck',
          environment: 'linux',
          needs: [],
          weight: 'light',
          reasons: [],
          command: [],
          env: {},
        },
        {
          id: 'lib-a:build',
          project: 'lib-a',
          target: 'build',
          environment: 'linux',
          needs: ['lib-a:typecheck'],
          weight: 'heavy',
          reasons: [],
          command: [],
          env: {},
        },
      ],
    },
    {
      project: 'lib-b',
      environment: 'linux',
      order: 1,
      tasks: [
        {
          id: 'lib-b:build',
          project: 'lib-b',
          target: 'build',
          environment: 'linux',
          needs: [],
          weight: 'heavy',
          reasons: [],
          command: [],
          env: {},
        },
      ],
    },
  ],
  skipped: [],
  environments: ['linux'],
}

/** The one task that had ended. */
const ENDED: TaskResult = {
  id: 'lib-a:typecheck',
  project: 'lib-a',
  target: 'typecheck',
  environment: 'linux',
  reasons: [],
  outcome: 'success',
  exitCode: 0,
  detail: null,
  startedAt: 0,
  endedAt: 500,
  durationMs: 500,
  log: null,
}

/** The partial results of a run that was killed. */
const RESULTS: RunResults = {
  environment: 'linux',
  base: 'abc',
  head: null,
  mode: 'affected',
  startedAt: 0,
  endedAt: 600,
  durationMs: 600,
  complete: false,
  tasks: [ENDED],
}

/**
 * An API recording its completions.
 *
 * @returns The API and the calls
 */
function recording(): { sink: RunSink; calls: unknown[] } {
  const calls: unknown[] = []
  return {
    calls,
    sink: {
      show: async (item) => {
        calls.push([item.handle, item.state, item.title, item.body.split(/\r?\n/).length])
        return item.handle ?? ''
      },
    },
  }
}

describe('closeStopped', () => {
  /** The partial results of a run that was building the first library when its job stopped. */
  const STOPPED: RunResults = {
    ...RESULTS,
    running: [{ id: 'lib-a:build', project: 'lib-a', target: 'build', environment: 'linux', reasons: [], startedAt: 550 }],
  }

  it('ends each running task as cancelled from its own start to now, with the log it left', () => {
    expect(closeStopped(STOPPED, 9000, (id) => `logs/${id}.log`).tasks).toEqual([
      ENDED,
      {
        id: 'lib-a:build',
        project: 'lib-a',
        target: 'build',
        environment: 'linux',
        reasons: [],
        outcome: 'cancelled',
        exitCode: null,
        detail: 'did not end: the job was stopped',
        startedAt: 550,
        endedAt: 9000,
        durationMs: 8450,
        log: 'logs/lib-a:build.log',
      },
    ])
  })

  it('ends the run now, with no task running and the results still incomplete', () => {
    const { endedAt, durationMs, complete, running } = closeStopped(STOPPED, 9000, () => null)
    expect({ endedAt, durationMs, complete, running }).toEqual({ endedAt: 9000, durationMs: 9000, complete: false, running: [] })
  })

  it('keeps the tasks of a file that names none as running', () => {
    expect(closeStopped(RESULTS, 9000, () => null).tasks).toEqual([ENDED])
  })

  it("gives the run-state writer each stopped task's end before the end of the leg", () => {
    const given: string[] = []
    const quiet = async (): Promise<void> => undefined
    const writer: RunStateWriter = {
      open: quiet,
      plan: quiet,
      phase: quiet,
      close: quiet,
      settle: async () => [],
      leg: async (_ref, report) => void given.push(`leg ${report.state}${report.state === 'ended' ? ` at ${report.endedAt}` : ''}`),
      tasks: async (_ref, _leg, reports) =>
        void given.push(...reports.map((report) => `task ${report.id} ${report.state === 'ended' ? report.outcome : report.state}`)),
    }
    sendLeg(
      { writer, ref: { host: 'github', run: '991', attempt: 1 } },
      closeStopped(STOPPED, 9000, () => null),
      'v24.18.0'
    )
    expect(given).toEqual(['leg running', 'task lib-a:typecheck success', 'task lib-a:build cancelled', 'leg ended at 9000'])
  })
})

describe('settleChecks', () => {
  it('completes the open check runs as cancelled with the tasks that had ended, and leaves the completed ones', async () => {
    const { sink, calls } = recording()
    const settlement = await settleChecks({
      records: {
        'lib-a (linux)': { handle: '1', completed: false },
        'lib-b (linux)': { handle: '2', completed: false },
        'lib-c (linux)': { handle: '3', completed: true },
      },
      plan: PLAN,
      results: RESULTS,
      sink,
      commit: 'abc',
    })
    expect({ calls, settlement }).toEqual({
      calls: [
        ['1', 'cancelled', 'the run ended before the chain finished; 1 of 2 tasks had ended', 5],
        ['2', 'cancelled', 'the run ended before the chain finished; no task of it had ended', 4],
      ],
      settlement: {
        records: {
          'lib-a (linux)': { handle: '1', completed: true },
          'lib-b (linux)': { handle: '2', completed: true },
          'lib-c (linux)': { handle: '3', completed: true },
        },
        settled: [
          { name: 'lib-a (linux)', conclusion: 'cancelled' },
          { name: 'lib-b (linux)', conclusion: 'cancelled' },
        ],
        unsettled: [],
        reason: null,
      },
    })
  })

  it('settles a check run whose plan is not at hand', async () => {
    const { sink, calls } = recording()
    await settleChecks({ records: { 'lib-a (linux)': { handle: '1', completed: false } }, plan: null, results: null, sink, commit: 'abc' })
    expect(calls).toEqual([['1', 'cancelled', 'the run ended before the chain finished', 1]])
  })

  it("completes with the chain's own conclusion a check run whose chain has a result for every task", async () => {
    const { sink, calls } = recording()
    const results = { ...RESULTS, complete: true, tasks: [ENDED, { ...ENDED, id: 'lib-a:build', target: 'build' }] }
    const settlement = await settleChecks({
      records: { 'lib-a (linux)': { handle: '1', completed: false } },
      plan: PLAN,
      results,
      sink,
      commit: 'abc',
    })
    expect({ calls, settled: settlement.settled }).toEqual({
      calls: [['1', 'success', '2 tasks, success', 6]],
      settled: [{ name: 'lib-a (linux)', conclusion: 'success' }],
    })
  })

  it('leaves open the check runs the API will not complete, and answers the first reason in place of throwing', async () => {
    const refused = ['PATCH check-runs/1 answered 403', 'PATCH check-runs/2 answered 429']
    const settlement = await settleChecks({
      records: { 'lib-a (linux)': { handle: '1', completed: false }, 'lib-b (linux)': { handle: '2', completed: false } },
      plan: PLAN,
      results: RESULTS,
      sink: { show: async (item) => Promise.reject(new Error(refused[Number(item.handle) - 1])) },
      commit: 'abc',
    })
    expect(settlement).toEqual({
      records: { 'lib-a (linux)': { handle: '1', completed: false }, 'lib-b (linux)': { handle: '2', completed: false } },
      settled: [],
      unsettled: ['lib-a (linux)', 'lib-b (linux)'],
      reason: 'PATCH check-runs/1 answered 403',
    })
  })

  it('does nothing when every check run was completed', async () => {
    const { sink, calls } = recording()
    const settlement = await settleChecks({
      records: { 'lib-a (linux)': { handle: '1', completed: true } },
      plan: PLAN,
      results: null,
      sink,
      commit: 'abc',
    })
    expect({ calls, settled: settlement.settled }).toEqual({ calls: [], settled: [] })
  })
})
