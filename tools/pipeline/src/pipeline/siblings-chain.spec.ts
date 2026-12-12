import type { JobStatus } from './__test-utils__/polling'
import type { Outcome, PlanTask, RunResults } from './model'
import { createError } from '@hyperfrontend/immutable-api-utils/built-in-copy/error'
import { entries } from '@hyperfrontend/immutable-api-utils/built-in-copy/object'
import { promiseAll } from '@hyperfrontend/immutable-api-utils/built-in-copy/promise'
import { describe, expect, it } from '@hyperfrontend/testing'
import { polling, RUNNING } from './__test-utils__/polling'
import { siblingGate } from './siblings'

describe('siblingGate for the publish of one project', () => {
  const limits = { timeoutMs: 100, intervalMs: 1, sleep: async () => undefined, now: () => 0 }
  const TREE = 'fca0320ddef6edca6aa4e77b170acd872b12949f'

  /**
   * A planned task of a chain on Windows.
   *
   * @param id - The task id
   * @returns The task
   */
  function planned(id: string): PlanTask {
    const [project = '', target = ''] = id.split(':')
    return { id, project, target, environment: 'windows', needs: [], weight: 'light', reasons: [], command: [], env: {} }
  }

  /** A plan that gives two libraries a chain on Windows, and a third none. */
  const PLAN = {
    tested: { tree: TREE, head: null, base: null, merge: null },
    chains: [
      { project: 'lib-a', environment: 'windows', order: 0, tasks: [planned('lib-a:build'), planned('lib-a:test')] },
      { project: 'lib-b', environment: 'windows', order: 1, tasks: [planned('lib-b:test')] },
      { project: 'lib-c', environment: 'linux', order: 2, tasks: [{ ...planned('lib-c:lint'), environment: 'linux' }] },
    ],
  } as const

  /**
   * The results the Windows job left.
   *
   * @param outcomes - How each task that ended did, by id
   * @param complete - Whether the leg's run ended by itself
   * @returns The results
   */
  function left(outcomes: Readonly<Record<string, Outcome>>, complete = true): RunResults {
    const tasks = entries(outcomes).map(([id, outcome]) => {
      const { project, target, environment } = planned(id)
      const exitCode = outcome === 'success' ? 0 : 1
      return {
        id,
        project,
        target,
        environment,
        reasons: [],
        outcome,
        exitCode,
        detail: null,
        startedAt: 0,
        endedAt: 1,
        durationMs: 1,
        log: null,
      }
    })
    return {
      environment: 'windows',
      base: 'all',
      head: null,
      mode: 'all',
      startedAt: 0,
      endedAt: 1,
      durationMs: 1,
      complete,
      tasks,
      tested: PLAN.tested,
    }
  }

  /**
   * A reader of the results the job left that answers one read per call.
   *
   * @param reads - The results or the rejection each read sees; the last repeats
   * @returns The reader and the reads made so far
   */
  function reading(reads: readonly (RunResults | Error)[]): { readResults: (leg: string) => Promise<RunResults>; count: () => number } {
    let count = 0
    return {
      readResults: async () => {
        const answer = reads[count] ?? (reads[reads.length - 1] as RunResults | Error)
        count += 1
        if (answer instanceof Error) throw answer
        return answer
      },
      count: () => count,
    }
  }

  /**
   * The lister of a run whose Windows job ended.
   *
   * @param outcome - How the job ended
   * @returns The lister and the polls made so far
   */
  function endedAs(outcome: JobStatus['outcome']): ReturnType<typeof polling> {
    return polling([[{ ...RUNNING, state: 'ended', outcome }]])
  }

  const ONE_FAILED = left({ 'lib-a:build': 'success', 'lib-a:test': 'failure', 'lib-b:test': 'success' })

  it('opens for every project once the leg succeeded, without reading the results it left', async () => {
    const lister = endedAs('success')
    const reader = reading([createError('never read')])
    const gate = siblingGate({ ...limits, name: 'windows', plan: PLAN, fetchJobs: lister.fetchJobs, readResults: reader.readResults })
    expect({ a: await gate('lib-a'), b: await gate('lib-b'), polls: lister.count(), reads: reader.count() }).toEqual({
      a: null,
      b: null,
      polls: 1,
      reads: 0,
    })
  })

  it('holds back the project whose chain failed on the leg and no other', async () => {
    const lister = endedAs('failure')
    const reader = reading([ONE_FAILED])
    const gate = siblingGate({ ...limits, name: 'windows', plan: PLAN, fetchJobs: lister.fetchJobs, readResults: reader.readResults })
    expect({ a: await gate('lib-a'), b: await gate('lib-b') }).toEqual({
      a: 'sibling-environment: lib-a (windows) did not succeed: lib-a:test failed',
      b: null,
    })
  })

  it('waits for the job once and reads its results once, however many publishes ask together', async () => {
    const lister = polling([[RUNNING], [RUNNING], [{ ...RUNNING, state: 'ended', outcome: 'failure' }]])
    const reader = reading([ONE_FAILED])
    const gate = siblingGate({ ...limits, name: 'windows', plan: PLAN, fetchJobs: lister.fetchJobs, readResults: reader.readResults })
    const [a, b] = await promiseAll([gate('lib-a'), gate('lib-b')])
    expect({ a, b, polls: lister.count(), reads: reader.count() }).toEqual({
      a: 'sibling-environment: lib-a (windows) did not succeed: lib-a:test failed',
      b: null,
      polls: 3,
      reads: 1,
    })
  })

  it('lets a project the plan gives no chain on the leg publish, without asking the host', async () => {
    const lister = endedAs('failure')
    const gate = siblingGate({
      ...limits,
      name: 'windows',
      plan: PLAN,
      fetchJobs: lister.fetchJobs,
      readResults: reading([ONE_FAILED]).readResults,
    })
    expect({ closed: await gate('lib-c'), polls: lister.count() }).toEqual({ closed: null, polls: 0 })
  })

  it('opens for a chain that ended before the job was cancelled, and closes for one the job cut short', async () => {
    const reader = reading([left({ 'lib-b:test': 'success', 'lib-a:build': 'success' }, false)])
    const gate = siblingGate({
      ...limits,
      name: 'windows',
      plan: PLAN,
      fetchJobs: endedAs('cancelled').fetchJobs,
      readResults: reader.readResults,
    })
    expect({ a: await gate('lib-a'), b: await gate('lib-b') }).toEqual({
      a: 'sibling-environment: lib-a (windows) did not succeed: lib-a:test never started',
      b: null,
    })
  })

  it('closes for every chain of a leg whose results stand on another tree', async () => {
    const other = { ...ONE_FAILED, tested: { ...PLAN.tested, tree: '0123456789' } }
    const gate = siblingGate({
      ...limits,
      name: 'windows',
      plan: PLAN,
      fetchJobs: endedAs('failure').fetchJobs,
      readResults: reading([other]).readResults,
    })
    expect(await gate('lib-b')).toBe('sibling-environment: the results of windows stand on the tree 0123456, and the plan on fca0320')
  })

  it('judges a plan that named no tree by the tasks of the results alone', async () => {
    const gate = siblingGate({
      ...limits,
      name: 'windows',
      plan: { chains: PLAN.chains },
      fetchJobs: endedAs('failure').fetchJobs,
      readResults: reading([{ ...ONE_FAILED, tested: undefined }]).readResults,
    })
    expect(await gate('lib-b')).toBeNull()
  })

  it.each([
    ['null', { readResults: null }],
    ['absent', {}],
  ])('closes for every chain of a failed leg when the reader of its results is %s', async (_, reader) => {
    const gate = siblingGate({ ...limits, name: 'windows', plan: PLAN, fetchJobs: endedAs('failure').fetchJobs, ...reader })
    expect(await gate('lib-b')).toBe('sibling-environment: windows concluded failure, and the CI host cannot hand the results it left')
  })

  it('asks for the results again after a read that fails', async () => {
    const reader = reading([createError('the run holds no artifact pipeline-results-windows'), ONE_FAILED])
    const gate = siblingGate({
      ...limits,
      name: 'windows',
      plan: PLAN,
      fetchJobs: endedAs('failure').fetchJobs,
      readResults: reader.readResults,
    })
    expect({ closed: await gate('lib-b'), reads: reader.count() }).toEqual({ closed: null, reads: 2 })
  })

  it('pauses with a timer between two reads by default', async () => {
    const reader = reading([createError('not yet'), ONE_FAILED])
    const gate = siblingGate({
      timeoutMs: 100,
      intervalMs: 1,
      name: 'windows',
      plan: PLAN,
      fetchJobs: endedAs('failure').fetchJobs,
      readResults: reader.readResults,
    })
    expect({ closed: await gate('lib-b'), reads: reader.count() }).toEqual({ closed: null, reads: 2 })
  })

  it('closes for every chain when the results cannot be read, naming the last failure, after three tries', async () => {
    const reader = reading([createError('first'), createError('second'), createError('the run holds no artifact pipeline-results-windows')])
    const gate = siblingGate({
      ...limits,
      name: 'windows',
      plan: PLAN,
      fetchJobs: endedAs('failure').fetchJobs,
      readResults: reader.readResults,
    })
    const closed =
      'sibling-environment: windows concluded failure, and the results it left could not be read: the run holds no artifact pipeline-results-windows'
    expect({ a: await gate('lib-a'), b: await gate('lib-b'), reads: reader.count() }).toEqual({ a: closed, b: closed, reads: 3 })
  })

  it('stops asking for the results once the run is interrupted', async () => {
    const controller = new AbortController()
    let reads = 0
    const readResults = async (): Promise<RunResults> => {
      reads += 1
      controller.abort()
      throw createError('fetch failed')
    }
    const gate = siblingGate({
      ...limits,
      name: 'windows',
      plan: PLAN,
      fetchJobs: endedAs('failure').fetchJobs,
      readResults,
      signal: controller.signal,
    })
    expect({ closed: await gate('lib-a'), reads }).toEqual({
      closed: 'sibling-environment: windows concluded failure, and the results it left could not be read: fetch failed',
      reads: 1,
    })
  })

  it.each([
    ['did not end in time', polling([[RUNNING]]), 'sibling-environment: windows concluded timeout'],
    ['is not among the jobs of the run', polling([[]]), 'sibling-environment: windows concluded absent'],
    ['could not be asked about', polling(['offline']), 'sibling-environment: asking about windows failed: offline'],
  ])('closes for every chain of a leg that %s, without reading results', async (_, lister, closed) => {
    let clock = 0
    const reader = reading([ONE_FAILED])
    const gate = siblingGate({
      ...limits,
      now: () => (clock += 60),
      name: 'windows',
      plan: PLAN,
      fetchJobs: lister.fetchJobs,
      readResults: reader.readResults,
    })
    expect({ a: await gate('lib-a'), b: await gate('lib-b'), reads: reader.count() }).toEqual({ a: closed, b: closed, reads: 0 })
  })

  it('closes without a lister, naming the leg it could not ask about', async () => {
    const gate = siblingGate({ ...limits, name: 'windows', plan: PLAN, fetchJobs: null, readResults: reading([ONE_FAILED]).readResults })
    expect(await gate('lib-a')).toBe('sibling-environment: the CI host cannot be asked about windows')
  })

  it('closes as cancelled when the run is interrupted while it waits', async () => {
    const lister = polling([[RUNNING]])
    const gate = siblingGate({ ...limits, name: 'windows', plan: PLAN, fetchJobs: lister.fetchJobs, signal: AbortSignal.abort() })
    expect({ closed: await gate('lib-a'), polls: lister.count() }).toEqual({
      closed: 'cancelled: the run was interrupted while waiting on windows',
      polls: 0,
    })
  })

  it('holds a publish to the whole leg when the gate was built without a plan', async () => {
    const gate = siblingGate({
      ...limits,
      name: 'windows',
      fetchJobs: endedAs('failure').fetchJobs,
      readResults: reading([ONE_FAILED]).readResults,
    })
    expect(await gate('lib-b')).toBe('sibling-environment: windows concluded failure')
  })

  it('reports what the host said of the leg once, then what came of each publish', async () => {
    const lines: string[] = []
    const report = (line: string): void => void lines.push(line)
    const gate = siblingGate({
      ...limits,
      name: 'windows',
      plan: PLAN,
      fetchJobs: endedAs('failure').fetchJobs,
      readResults: reading([ONE_FAILED]).readResults,
      report,
    })
    await gate('lib-a')
    await gate('lib-b')
    await gate('lib-c')
    expect(lines).toEqual([
      'the publishes wait on windows: the CI host says failure, so each publish is judged by its own chain in the results the job left',
      'the publish of lib-a waited on its chain on windows: sibling-environment: lib-a (windows) did not succeed: lib-a:test failed',
      'the publish of lib-b waited on its chain on windows: it may run',
    ])
  })

  it('reports a leg that succeeded without a word on its results', async () => {
    const lines: string[] = []
    const gate = siblingGate({
      ...limits,
      name: 'windows',
      plan: PLAN,
      fetchJobs: endedAs('success').fetchJobs,
      report: (line) => lines.push(line),
    })
    await gate('lib-a')
    expect(lines).toEqual([
      'the publishes wait on windows: the CI host says success',
      'the publish of lib-a waited on its chain on windows: it may run',
    ])
  })
})
