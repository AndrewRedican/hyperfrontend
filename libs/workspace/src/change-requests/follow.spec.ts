import type { ChangeRequest } from '@hyperfrontend/forge'
import type { AttemptState, QueuedRun, RunPage, RunSummary } from '@hyperfrontend/forge/runs'
import type { AttemptSince } from '@hyperfrontend/forge/runs/client'
import type { MockFn } from '@hyperfrontend/testing'
import type { Followed } from './follow'
import { createError } from '@hyperfrontend/immutable-api-utils/built-in-copy/error'
import { promiseReject, promiseResolve } from '@hyperfrontend/immutable-api-utils/built-in-copy/promise'
import { describe, expect, it, jest } from '@hyperfrontend/testing'
import { attemptOf, COMMIT, legOf, queuedOf, summaryOf } from './__test-utils__/runs'
import { chosenRun, follow, PATIENCE_MS, POLL_MS } from './follow'

/** A change request whose id is 42. */
const CHANGE = { id: '42' } as ChangeRequest

/** What a fake client answers, read by read. */
interface Script {
  /** Each read of the runs. */
  readonly runs?: (RunPage | Error)[]
  /** Each read of the queued runs. */
  readonly queued?: (readonly QueuedRun[] | Error)[]
  /** Each read of the attempt. */
  readonly since?: (AttemptSince | Error | string)[]
}

/** A client whose reads a case scripts, each read a mock. */
interface FakeClient {
  /** Reads the runs. */
  readonly runs: MockFn<[], Promise<RunPage>>
  /** Reads the queued runs. */
  readonly queued: MockFn<[], Promise<readonly QueuedRun[]>>
  /** Reads the attempt. */
  readonly attemptSince: MockFn<[], Promise<AttemptSince>>
}

/** How a case follows. */
interface FollowOptions {
  /** The branch's change request; none when left out. */
  readonly change?: ChangeRequest | null
  /** Whether the state is printed once. */
  readonly once?: boolean
  /** What each pause answers in turn; true once they run out. */
  readonly pauses?: boolean[]
  /** How far the clock moves on each pause; a poll when left out. */
  readonly step?: number
  /** Aborted once following is interrupted; never when left out. */
  readonly signal?: AbortSignal
}

/** What following printed and answered. */
interface Outcome {
  /** The exit code. */
  readonly code: number
  /** The lines of the run. */
  readonly said: string[]
  /** The lines of the command. */
  readonly noted: string[]
}

/**
 * A client that answers reads in the order a case scripts them, the last answer again once the script runs out.
 *
 * @param script - The answers
 * @returns The client, and the calls of each read
 */
function clientOf(script: Script): FakeClient {
  const next = <T>(list: (T | Error | string)[]): Promise<T> => {
    const answer = list.length > 1 ? list.shift() : list[0]
    return answer instanceof Error || typeof answer === 'string' ? promiseReject(answer) : promiseResolve(answer as T)
  }
  return {
    runs: jest.fn(() => next<RunPage>(script.runs ?? [{ runs: [], next: null }])),
    queued: jest.fn(() => next<readonly QueuedRun[]>(script.queued ?? [[]])),
    attemptSince: jest.fn(() => next<AttemptSince>(script.since ?? [{ changed: false }])),
  }
}

/**
 * Follows with a fake client, a clock that moves a poll on each pause, and pauses that answer as a case says.
 *
 * @param client - The fake client
 * @param options - The change request, whether once, the answers of the pauses and how far the clock moves on each
 * @returns What it printed and answered
 */
async function followed(client: Followed['client'], options: FollowOptions = {}): Promise<Outcome> {
  const said: string[] = []
  const noted: string[] = []
  let clock = 0
  const pauses = options.pauses ?? []
  const code = await follow(
    { client, commit: COMMIT, change: options.change ?? null, once: options.once ?? false },
    {
      say: (line) => void said.push(line),
      note: (line) => void noted.push(line),
      now: () => clock,
      pause: async (ms) => {
        clock += options.step ?? ms
        return pauses.length === 0 ? true : (pauses.shift() as boolean)
      },
      signal: options.signal ?? new AbortController().signal,
    }
  )
  return { code, said, noted }
}

/**
 * A client whose read of one kind interrupts following while it is answered, as Ctrl-C during a read does.
 *
 * @param client - The fake client
 * @param read - The read during which following is interrupted
 * @param interruption - What is aborted
 * @returns The client
 */
function interruptedDuring(client: FakeClient, read: keyof FakeClient, interruption: AbortController): Followed['client'] {
  const during =
    <T>(answer: () => Promise<T>) =>
    (): Promise<T> => {
      interruption.abort()
      return answer()
    }
  return { ...client, [read]: during(client[read] as () => Promise<unknown>) } as Followed['client']
}

/**
 * A last page of runs.
 *
 * @param runs - What the page lists
 * @returns The page, with nothing after it
 */
const page = (...runs: RunSummary[]): RunPage => ({ runs, next: null })

/**
 * An answer that the attempt changed.
 *
 * @param state - The attempt as it is now
 * @param tag - The tag the answer carries
 * @returns What a read of the attempt answers
 */
const changed = (state: AttemptState, tag: string | null = 'tag'): AttemptSince => ({ changed: true, state, tag })

describe('chosenRun', () => {
  it("chooses the change request's own run over a newer main run", () => {
    const own = summaryOf({ kind: 'change', change: '42', run: '1' })
    expect(chosenRun([summaryOf({ startedAt: 9_000, run: '2' }), own], CHANGE)).toBe(own)
  })

  it('chooses the newest main run where the change request has no run of its own', () => {
    const main = summaryOf({ run: '2' })
    expect(chosenRun([summaryOf({ kind: 'change', change: '7', run: '1', startedAt: 9_000 }), main], CHANGE)).toBe(main)
  })

  it('leaves out a change run that names no change request', () => {
    const main = summaryOf({ run: '2' })
    expect(chosenRun([summaryOf({ kind: 'change', run: '1' }), main], CHANGE)).toBe(main)
  })

  it('chooses the newest run of any kind where there is no main run', () => {
    const newest = summaryOf({ kind: 'change', change: '7', run: '2', startedAt: 9_000 })
    expect(chosenRun([summaryOf({ kind: 'change', change: '7', run: '1' }), newest], null)).toBe(newest)
  })

  it('tells two runs that started together by the higher attempt', () => {
    const second = summaryOf({ attempt: 2 })
    expect(chosenRun([summaryOf({ attempt: 1 }), second], null)).toBe(second)
  })

  it('chooses nothing for a commit without runs', () => {
    expect(chosenRun([], CHANGE)).toBeNull()
  })
})

describe('follow before a run exists', () => {
  it('says once that the commit has no run yet, and exits 2 under once', async () => {
    expect(await followed(clientOf({}), { once: true })).toEqual({ code: 2, said: ['waiting: no run of a1b2c3d yet'], noted: [] })
  })

  it('says once what the host has queued for the commit', async () => {
    const client = clientOf({ queued: [[queuedOf('f'.repeat(40)), queuedOf()]] })
    expect((await followed(client, { once: true })).said).toEqual([
      'waiting: .ci/main.yml queued on the host since 2026-01-01T00:00:00.000Z',
    ])
  })

  it('reads again every five seconds, saying the same wait once, until a run starts', async () => {
    const run = summaryOf()
    const client = clientOf({ runs: [page(), page(), page(run)], since: [changed(attemptOf({ status: 'ended', outcome: 'success' }))] })
    expect((await followed(client)).said.slice(0, 2)).toEqual([
      'waiting: no run of a1b2c3d yet',
      'run https://ci.example.com/runs/7 (main, attempt 1)',
    ])
  })

  it('waits five seconds between reads', async () => {
    const client = clientOf({ runs: [page(), page(summaryOf())], since: [changed(attemptOf({ status: 'ended', outcome: 'success' }))] })
    const pause = jest.fn(async () => true)
    await follow(
      { client, commit: COMMIT, change: null, once: false },
      { say: () => undefined, note: () => undefined, now: () => 0, pause, signal: new AbortController().signal }
    )
    expect(pause.mock.calls).toEqual([[POLL_MS]])
  })

  it('reads every page of the runs', async () => {
    const client = clientOf({
      runs: [{ runs: [], next: 'after-1' }, page(summaryOf())],
      since: [changed(attemptOf({ status: 'ended', outcome: 'success' }))],
    })
    await followed(client)
    expect(client.runs.mock.calls).toEqual([[{ commit: COMMIT }], [{ commit: COMMIT, after: 'after-1' }]])
  })

  it('gives up after 30 minutes without a run or a queued run', async () => {
    expect(await followed(clientOf({}), { step: PATIENCE_MS / 2 })).toEqual({
      code: 2,
      said: ['waiting: no run of a1b2c3d yet'],
      noted: ['hf watch: no run of a1b2c3d started in 30 minutes'],
    })
  })

  it('counts a queued run as a run for the 30 minutes', async () => {
    const client = clientOf({ queued: [[queuedOf()], [queuedOf()], []] })
    await followed(client, { step: PATIENCE_MS / 2 })
    expect(client.queued.mock.calls.length).toBe(4)
  })

  it('ends with 130 when the wait is interrupted', async () => {
    expect((await followed(clientOf({}), { pauses: [false] })).code).toBe(130)
  })

  it('ends with 130, and says nothing, when interrupted while the runs that hold the run are read', async () => {
    const interruption = new AbortController()
    const client = interruptedDuring(clientOf({ runs: [page(summaryOf())] }), 'runs', interruption)
    const { code, said } = await followed(client, { signal: interruption.signal })
    expect({ code, said }).toEqual({ code: 130, said: [] })
  })

  it('ends with 130, and says nothing, when interrupted while the queued runs are read', async () => {
    const interruption = new AbortController()
    const client = interruptedDuring(clientOf({ queued: [[queuedOf()]] }), 'queued', interruption)
    const { code, said } = await followed(client, { signal: interruption.signal })
    expect({ code, said }).toEqual({ code: 130, said: [] })
  })

  it('says each read that fails, and ends with 2 after three in a row', async () => {
    const failing = createError('The run-state service did not answer.')
    expect(await followed(clientOf({ runs: [failing] }))).toEqual({
      code: 2,
      said: [],
      noted: [
        'hf watch: The run-state service did not answer.',
        'hf watch: The run-state service did not answer.',
        'hf watch: The run-state service did not answer.',
      ],
    })
  })

  it('starts counting again after a read that succeeds', async () => {
    const failing = createError('no answer')
    const client = clientOf({ runs: [failing, failing, page(), failing, failing, failing] })
    await followed(client)
    expect(client.runs.mock.calls.length).toBe(6)
  })

  it('says a failed read of the queued runs', async () => {
    expect(await followed(clientOf({ queued: [createError('no queue')] }), { once: true })).toEqual({
      code: 2,
      said: [],
      noted: ['hf watch: no queue'],
    })
  })

  it('ends with 2 after one failed read under once', async () => {
    expect((await followed(clientOf({ runs: [createError('no answer')] }), { once: true })).code).toBe(2)
  })
})

describe('follow once a run exists', () => {
  const run = summaryOf()

  it.each([
    ['a success', attemptOf({ status: 'ended', outcome: 'success' }), 0],
    ['a failure', attemptOf({ status: 'ended', outcome: 'failure' }), 1],
    ['a cancelled attempt', attemptOf({ status: 'ended', outcome: 'cancelled' }), 1],
    ['an incomplete attempt', attemptOf({ status: 'ended', outcome: 'incomplete' }), 1],
    ['an abandoned attempt', attemptOf({ status: 'abandoned', outcome: 'incomplete' }), 1],
  ])('exits as the attempt ended for %s', async (_, state, code) => {
    expect((await followed(clientOf({ runs: [page(run)], since: [changed(state)] }))).code).toBe(code)
  })

  it('prints the run, its changes and its end, one line each', async () => {
    const client = clientOf({
      runs: [page(run)],
      since: [
        changed(attemptOf()),
        { changed: false },
        changed(attemptOf({ status: 'ended', outcome: 'success', legs: [legOf('linux')] })),
      ],
    })
    expect((await followed(client)).said).toEqual([
      'run https://ci.example.com/runs/7 (main, attempt 1)',
      'planning',
      'linux started',
      'success: 0 succeeded, 0 failed, 0 skipped, 0 cancelled',
      'https://ci.example.com/runs/7',
    ])
  })

  it('reads the attempt with the tag of the last answer that changed', async () => {
    const client = clientOf({
      runs: [page(run)],
      since: [changed(attemptOf(), '"1"'), { changed: false }, changed(attemptOf({ status: 'ended', outcome: 'success' }), '"2"')],
    })
    await followed(client)
    expect(client.attemptSince.mock.calls.map((call) => (call as unknown[])[1])).toEqual([null, '"1"', '"1"'])
  })

  it('prints the state once and exits 3 under once while the attempt goes', async () => {
    expect(await followed(clientOf({ runs: [page(run)], since: [changed(attemptOf())] }), { once: true })).toEqual({
      code: 3,
      said: ['run https://ci.example.com/runs/7 (main, attempt 1)', 'planning'],
      noted: [],
    })
  })

  it('ends with 2 under once when the attempt cannot be read', async () => {
    expect((await followed(clientOf({ runs: [page(run)], since: [createError('no answer')] }), { once: true })).code).toBe(2)
  })

  it('says an attempt the service no longer holds is a failed read', async () => {
    expect((await followed(clientOf({ runs: [page(run)], since: [{ changed: true, state: null, tag: null }] }))).noted).toEqual([
      'hf watch: the run-state service holds no attempt 1 of run 7',
      'hf watch: the run-state service holds no attempt 1 of run 7',
      'hf watch: the run-state service holds no attempt 1 of run 7',
    ])
  })

  it('says a read that failed with something other than an error as text', async () => {
    expect((await followed(clientOf({ runs: [page(run)], since: ['gone'] }), { once: true })).noted).toEqual(['hf watch: gone'])
  })

  it('ends with 130 when the wait between reads is interrupted', async () => {
    expect((await followed(clientOf({ runs: [page(run)], since: [changed(attemptOf())] }), { pauses: [false] })).code).toBe(130)
  })

  it('ends with 130 when interrupted while the attempt is read, though it is seen ending', async () => {
    const interruption = new AbortController()
    const ended = changed(attemptOf({ status: 'ended', outcome: 'success' }))
    const client = interruptedDuring(clientOf({ runs: [page(run)], since: [ended] }), 'attemptSince', interruption)
    expect((await followed(client, { signal: interruption.signal })).code).toBe(130)
  })
})
