import type { Plan, PlanReason, RunResults, TaskResult } from './model'
import type { AttemptEntry, RecordStore, RunIdentity, RunIndex, RunIndexEntry, RunRecord } from './records'
import { describe, expect, it } from '@hyperfrontend/testing'
import {
  attemptEntry,
  executedBy,
  indexEntry,
  recordOutcome,
  recordPath,
  recordedPlan,
  runLabels,
  runRecord,
  singleRecordPath,
  staleRuns,
  updateIndex,
  writeRunRecord,
} from './records'

/** Which workflow run the records are of. */
const RUN: RunIdentity = {
  id: 10,
  number: 3,
  attempt: 1,
  sha: 'abc',
  ref: 'refs/heads/main',
  event: 'push',
  url: 'https://example/runs/10',
}

/** A plan with a chain on each environment. */
const PLAN: Plan = {
  base: 'base',
  head: 'abc',
  mode: 'affected',
  main: true,
  targets: ['test'],
  drift: [],
  chains: [
    {
      project: 'lib-a',
      environment: 'linux',
      order: 0,
      tasks: [
        {
          id: 'lib-a:test',
          project: 'lib-a',
          target: 'test',
          environment: 'linux',
          needs: [],
          weight: 'light',
          reasons: [],
          command: [],
          env: {},
        },
      ],
    },
    {
      project: 'lib-a',
      environment: 'windows',
      order: 1,
      tasks: [
        {
          id: 'lib-a:test',
          project: 'lib-a',
          target: 'test',
          environment: 'windows',
          needs: [],
          weight: 'light',
          reasons: [],
          command: [],
          env: {},
        },
      ],
    },
  ],
  skipped: [],
  environments: ['linux', 'windows'],
}

/** When an environment ran and which attempt wrote its results. */
interface Written {
  /** When it started; 0 by default. */
  readonly startedAt?: number
  /** When it ended; 10 by default. */
  readonly endedAt?: number
  /** The attempt the file names, null for a run on this machine; absent when the file names none. */
  readonly attempt?: number | null
}

/**
 * The results of one environment.
 *
 * @param environment - Linux or Windows
 * @param outcome - How its one task ended
 * @param complete - Whether the run ended
 * @param written - When it ran and, when the file says so, which attempt wrote it
 * @returns The results of its one task
 */
function results(environment: 'linux' | 'windows', outcome: TaskResult['outcome'], complete = true, written: Written = {}): RunResults {
  const { startedAt = 0, endedAt = 10, attempt } = written
  return {
    environment,
    base: 'base',
    head: 'abc',
    mode: 'affected',
    startedAt,
    endedAt,
    durationMs: endedAt - startedAt,
    complete,
    ...(attempt === undefined ? {} : { run: attempt === null ? null : { id: 10, attempt, sha: 'abc', url: null } }),
    tasks: [
      {
        id: 'lib-a:test',
        project: 'lib-a',
        target: 'test',
        environment,
        reasons: [],
        outcome,
        exitCode: outcome === 'success' ? 0 : 1,
        detail: null,
        startedAt: 0,
        endedAt: 10,
        durationMs: 10,
        log: null,
      },
    ],
  }
}

describe('recordOutcome', () => {
  it.each([
    [{ linux: results('linux', 'success'), windows: results('windows', 'success') }, 'success'],
    [{ linux: results('linux', 'failure'), windows: results('windows', 'success') }, 'failure'],
    [{ linux: results('linux', 'success'), windows: results('windows', 'skipped') }, 'failure'],
    [{ linux: results('linux', 'cancelled'), windows: results('windows', 'success') }, 'cancelled'],
    [{ linux: results('linux', 'success') }, 'incomplete'],
    [{ linux: results('linux', 'success'), windows: results('windows', 'success', false) }, 'incomplete'],
  ])('reads %j as %s', (environments, outcome) => {
    expect(recordOutcome(runRecord(RUN, PLAN, environments, 99))).toBe(outcome)
  })
})

describe('executedBy', () => {
  it.each([
    ['results that name no run', { linux: results('linux', 'success'), windows: results('windows', 'success') }, ['linux', 'windows']],
    ['results written on this machine', { linux: results('linux', 'success', true, { attempt: null }) }, ['linux']],
    [
      'a rerun of one job, the other carried over',
      { linux: results('linux', 'success', true, { attempt: 2 }), windows: results('windows', 'success', true, { attempt: 1 }) },
      ['linux'],
    ],
    ['a rerun that uploaded nothing of its own', { windows: results('windows', 'success', true, { attempt: 1 }) }, []],
  ])('counts %s', (_name, environments, executed) => {
    expect(executedBy(runRecord({ ...RUN, attempt: 2 }, PLAN, environments, 99))).toEqual(executed)
  })
})

describe('attemptEntry', () => {
  it('spans the environments the attempt executed itself and says who started it', () => {
    const record = runRecord(
      { ...RUN, attempt: 2, actor: 'someone' },
      PLAN,
      {
        linux: results('linux', 'success', true, { startedAt: 500, endedAt: 900, attempt: 2 }),
        windows: results('windows', 'success', true, { startedAt: 20, endedAt: 80, attempt: 1 }),
      },
      99
    )
    expect(attemptEntry(record)).toEqual({
      attempt: 2,
      recordedAt: 99,
      outcome: 'success',
      startedAt: 500,
      endedAt: 900,
      executed: ['linux'],
      actor: 'someone',
    })
  })

  it('has no times when the attempt executed no environment', () => {
    const record = runRecord({ ...RUN, attempt: 2 }, PLAN, { windows: results('windows', 'success', true, { attempt: 1 }) }, 99)
    expect(attemptEntry(record)).toEqual({
      attempt: 2,
      recordedAt: 99,
      outcome: 'incomplete',
      startedAt: null,
      endedAt: null,
      executed: [],
    })
  })
})

describe('indexEntry', () => {
  const own: AttemptEntry = { attempt: 1, recordedAt: 99, outcome: 'success', startedAt: 0, endedAt: 10, executed: ['linux', 'windows'] }

  it('lists the run with its counts, outcome, times and its one attempt', () => {
    expect(indexEntry(runRecord(RUN, PLAN, { linux: results('linux', 'success'), windows: results('windows', 'success') }, 99))).toEqual({
      ...RUN,
      recordedAt: 99,
      mode: 'affected',
      main: true,
      environments: ['linux', 'windows'],
      chains: 2,
      tasks: 2,
      outcome: 'success',
      startedAt: 0,
      endedAt: 10,
      attempts: [own],
    })
  })

  it('lists the attempts before it, oldest first, and replaces one recorded again', () => {
    const second = runRecord(
      { ...RUN, attempt: 2 },
      PLAN,
      { linux: results('linux', 'success'), windows: results('windows', 'success') },
      120
    )
    const earlier: AttemptEntry[] = [{ ...own, attempt: 3, outcome: 'failure' }, { ...own, attempt: 2, recordedAt: 1 }, own]
    expect(indexEntry(second, earlier).attempts?.map((attempt) => [attempt.attempt, attempt.recordedAt])).toEqual([
      [1, 99],
      [2, 120],
      [3, 99],
    ])
  })
})

describe('updateIndex', () => {
  const entry = (id: number, number: number): RunIndexEntry => ({
    ...RUN,
    id,
    number,
    recordedAt: 0,
    mode: 'affected',
    main: true,
    environments: ['linux'],
    chains: 1,
    tasks: 1,
    outcome: 'success',
  })

  it('starts an index', () => {
    expect(updateIndex(null, entry(10, 3))).toEqual({ schema: 1, runs: [entry(10, 3)] })
  })

  it('keeps the newest first, replaces a run recorded again and keeps no more than the limit', () => {
    const index = updateIndex({ schema: 1, runs: [entry(12, 5), entry(10, 3)] }, entry(11, 4), 2)
    expect(index.runs.map((run) => run.number)).toEqual([5, 4])
  })

  it('replaces a run recorded again', () => {
    const index = updateIndex({ schema: 1, runs: [entry(10, 3)] }, { ...entry(10, 3), outcome: 'failure' })
    expect(index.runs).toEqual([{ ...entry(10, 3), outcome: 'failure' }])
  })
})

/** A records directory held in memory. */
interface MemoryStore extends RecordStore {
  /** Every file, by path. */
  readonly files: Map<string, unknown>
  /** The paths written, in order. */
  readonly written: string[]
  /** The paths removed, in order. */
  readonly removed: string[]
}

/**
 * A records directory held in memory.
 *
 * @param files - What it holds to start with, by path
 * @returns The store, with what was written and removed
 */
function memoryStore(files: Record<string, unknown> = {}): MemoryStore {
  const held = new Map<string, unknown>(Object.entries(files))
  const written: string[] = []
  const removed: string[] = []
  return {
    files: held,
    written,
    removed,
    write: (path, value) => {
      written.push(path)
      held.set(path, value)
    },
    readIndex: () => (held.get('index.json') as RunIndex | undefined) ?? null,
    read: (path) => (held.get(path) as RunRecord | undefined) ?? null,
    list: (directory) =>
      // why: the keys are record paths as the writer words them, always with forward slashes, never paths of this machine
      [...held.keys()].flatMap((key) => {
        const [parent, name] = key.split('/')
        return parent === directory && name !== undefined ? [name] : []
      }),
    remove: (path) => {
      removed.push(path)
      held.delete(path)
    },
  }
}

/**
 * A run as the index listed it before it kept attempts apart, and before it kept times.
 *
 * @param entry - The run as the index lists it now
 * @param timed - Whether the entry keeps its times
 * @returns The entry without its attempts and, unless timed, without its times
 */
function before(entry: RunIndexEntry, timed = false): RunIndexEntry {
  const dropped = timed ? ['attempts'] : ['attempts', 'startedAt', 'endedAt']
  return Object.fromEntries(Object.entries(entry).filter(([key]) => !dropped.includes(key))) as unknown as RunIndexEntry
}

describe('writeRunRecord', () => {
  it('writes the record of the attempt, the index with the run listed, and the graph document', () => {
    const store = memoryStore()
    const index = writeRunRecord(
      { run: RUN, plan: PLAN, results: { linux: results('linux', 'success') }, explorer: { schema: 1 } as never, recordedAt: 5 },
      store
    )
    expect({ paths: store.written, listed: index.runs.map((run) => [run.id, run.outcome]) }).toEqual({
      paths: ['runs/10-1.json', 'index.json', 'graph/latest.json'],
      listed: [[10, 'incomplete']],
    })
  })

  it('writes no graph document when the run uploaded none', () => {
    const store = memoryStore({ 'index.json': { schema: 1, runs: [] } })
    writeRunRecord({ run: RUN, plan: PLAN, results: {}, explorer: null, recordedAt: 5 }, store)
    expect(store.written).toEqual(['runs/10-1.json', 'index.json'])
  })

  it('removes the records of the runs the index no longer lists', () => {
    const store = memoryStore({ 'runs/9.json': {}, 'runs/8-2.json': {}, 'runs/.gitkeep': '' })
    writeRunRecord({ run: RUN, plan: PLAN, results: {}, explorer: null, recordedAt: 5 }, store)
    expect(store.removed).toEqual(['runs/9.json', 'runs/8-2.json'])
  })

  it('records a rerun beside the attempt before it, never over it', () => {
    const store = memoryStore()
    const both = { linux: results('linux', 'failure', true, { attempt: 1 }), windows: results('windows', 'success', true, { attempt: 1 }) }
    writeRunRecord({ run: RUN, plan: PLAN, results: both, explorer: null, recordedAt: 5 }, store)
    const first = store.files.get('runs/10-1.json')
    const rerun = { ...both, linux: results('linux', 'success', true, { startedAt: 100, endedAt: 130, attempt: 2 }) }
    const index = writeRunRecord({ run: { ...RUN, attempt: 2 }, plan: PLAN, results: rerun, explorer: null, recordedAt: 9 }, store)
    const [run] = index.runs as [RunIndexEntry]
    expect({
      first: store.files.get('runs/10-1.json') === first,
      files: [...store.files.keys()].sort(),
      run: [run.attempt, run.outcome, run.startedAt, run.endedAt],
      attempts: run.attempts?.map((attempt) => [attempt.attempt, attempt.outcome, attempt.executed]),
    }).toEqual({
      first: true,
      files: ['index.json', 'runs/10-1.json', 'runs/10-2.json'],
      run: [2, 'success', 100, 130],
      attempts: [
        [1, 'failure', ['linux', 'windows']],
        [2, 'success', ['linux']],
      ],
    })
  })

  it('moves the one record of a run recorded before attempts were kept apart to its own attempt', () => {
    const old = runRecord(RUN, PLAN, { linux: results('linux', 'failure'), windows: results('windows', 'success') }, 5)
    const store = memoryStore({ 'index.json': { schema: 1, runs: [before(indexEntry(old))] }, [singleRecordPath(10)]: old })
    const index = writeRunRecord({ run: { ...RUN, attempt: 2 }, plan: PLAN, results: {}, explorer: null, recordedAt: 9 }, store)
    expect({
      moved: store.files.get(recordPath(10, 1)) === old,
      files: [...store.files.keys()].sort(),
      attempts: index.runs[0]?.attempts?.map((attempt) => [attempt.attempt, attempt.outcome]),
    }).toEqual({
      moved: true,
      files: ['index.json', 'runs/10-1.json', 'runs/10-2.json'],
      attempts: [
        [1, 'failure'],
        [2, 'incomplete'],
      ],
    })
  })

  it('replaces the one record of a run when the same attempt is recorded again', () => {
    const old = runRecord(RUN, PLAN, { linux: results('linux', 'failure') }, 5)
    const store = memoryStore({ 'index.json': { schema: 1, runs: [before(indexEntry(old), true)] }, [singleRecordPath(10)]: old })
    const index = writeRunRecord({ run: RUN, plan: PLAN, results: {}, explorer: null, recordedAt: 9 }, store)
    expect({ files: [...store.files.keys()].sort(), attempts: index.runs[0]?.attempts?.map((attempt) => attempt.recordedAt) }).toEqual({
      files: ['index.json', 'runs/10-1.json'],
      attempts: [9],
    })
  })

  it('lists a run the index names without a record as if nothing came before it', () => {
    const store = memoryStore({ 'index.json': { schema: 1, runs: [before(indexEntry(runRecord(RUN, PLAN, {}, 5)), true)] } })
    const index = writeRunRecord({ run: { ...RUN, attempt: 2 }, plan: PLAN, results: {}, explorer: null, recordedAt: 9 }, store)
    expect(index.runs[0]?.attempts?.map((attempt) => attempt.attempt)).toEqual([2])
  })

  it('gives every run the index lists without times the times of its record, or none when it cannot be read', () => {
    const timed = runRecord(
      { ...RUN, id: 8, number: 1 },
      PLAN,
      { linux: results('linux', 'success', true, { startedAt: 3, endedAt: 7 }) },
      1
    )
    const bare = (id: number, number: number): RunIndexEntry => before(indexEntry(runRecord({ ...RUN, id, number }, PLAN, {}, 1)))
    const store = memoryStore({ 'index.json': { schema: 1, runs: [bare(9, 2), bare(8, 1), bare(7, 0)] }, 'runs/8.json': timed })
    const index = writeRunRecord(
      { run: RUN, plan: PLAN, results: {}, explorer: null, recordedAt: 9 },
      {
        ...store,
        read: (path) => {
          if (path === 'runs/7.json') throw new Error('not JSON')
          return store.read(path)
        },
      }
    )
    expect(index.runs.map((run) => [run.id, run.startedAt, run.endedAt])).toEqual([
      [10, null, null],
      [9, null, null],
      [8, 3, 7],
      [7, null, null],
    ])
  })
})

describe('staleRuns', () => {
  it('names every record of a run the index does not list and leaves other files alone', () => {
    const index = { schema: 1 as const, runs: [{ id: 10 }, { id: 12 }] as RunIndexEntry[] }
    const files = [
      '8.json',
      '10.json',
      '10-2.json',
      '11-1.json',
      '11-2.json',
      '12-1.json',
      '.gitkeep',
      'notes.json',
      '9-x.json',
      '9-1-2.json',
      '9.txt',
    ]
    expect(staleRuns(index, files)).toEqual(['runs/8.json', 'runs/11-1.json', 'runs/11-2.json'])
  })
})

describe('runLabels', () => {
  it.each([
    ['someone', 'Merge pull request #1 from o/b\r\n\r\nA body', { actor: 'someone', title: 'Merge pull request #1 from o/b' }],
    ['', '  ', {}],
    [undefined, undefined, {}],
    [undefined, 'one line', { title: 'one line' }],
  ])('keeps %j and the first line of %j', (actor, message, labels) => {
    expect(runLabels(actor, message)).toEqual(labels)
  })
})

describe('recordedPlan', () => {
  const reason = (index: number): PlanReason => ({ rule: 'global-config', file: `f${index}`, path: [], message: `m${index}` })
  const task = PLAN.chains[0]?.tasks[0] as Plan['chains'][number]['tasks'][number]
  const wide: Plan = {
    ...PLAN,
    chains: [{ ...(PLAN.chains[0] as Plan['chains'][number]), tasks: [{ ...task, reasons: [0, 1, 2, 3].map(reason) }] }],
    skipped: [{ task: 'lib-b:test', reasons: [reason(0)] }],
  }

  it('keeps the first reasons of every task and skip and counts the rest', () => {
    const recorded = recordedPlan(wide, 2)
    expect({
      task: recorded.chains[0]?.tasks[0]?.reasons.map((kept) => kept.file),
      omitted: recorded.chains[0]?.tasks[0]?.reasonsOmitted,
      skip: [recorded.skipped[0]?.reasons.length, recorded.skipped[0]?.reasonsOmitted],
    }).toEqual({ task: ['f0', 'f1'], omitted: 2, skip: [1, 0] })
  })

  it('records the results without the reasons their plan tasks give', () => {
    const record = runRecord(
      RUN,
      wide,
      {
        linux: { ...results('linux', 'success'), tasks: [{ ...results('linux', 'success').tasks[0], reasons: [reason(0)] } as TaskResult] },
      },
      1
    )
    expect('reasons' in (record.results.linux?.tasks[0] ?? {})).toBe(false)
  })
})
