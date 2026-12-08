import type { AttemptRef, RunPlan } from '@hyperfrontend/forge/runs'
import type { RunStateClient, UndeliveredWrite } from '@hyperfrontend/forge/runs/client'
import type { Running } from './__test-utils__/run'
import { after, before } from 'node:test'
import { from } from '@hyperfrontend/immutable-api-utils/built-in-copy/array'
import { createError } from '@hyperfrontend/immutable-api-utils/built-in-copy/error'
import { parse } from '@hyperfrontend/immutable-api-utils/built-in-copy/json'
import { max } from '@hyperfrontend/immutable-api-utils/built-in-copy/math'
import { describe, expect, it } from '@hyperfrontend/testing'
import { clientOf } from './__test-utils__/client'
import {
  COMMIT,
  END,
  ended,
  endedPhase,
  endedTask,
  GRAPH,
  MAIN_HEADER,
  NOW,
  OTHER_COMMIT,
  planTask,
  running,
  runningPhase,
  runningTask,
} from './__test-utils__/documents'
import { runRunState } from './__test-utils__/run'

/** How many tasks the plan has on Linux: more than one write of task reports carries. */
const LINUX_TASKS = 600

/** The ids of those tasks. */
const LINUX_IDS = from({ length: LINUX_TASKS }, (_value, index) => `lib-a:t${index}`)

/** A main plan that publishes, with a leg too large for one write of task reports. */
const BIG_PLAN: RunPlan = {
  schema: 1,
  base: 'origin/main',
  head: null,
  mode: 'affected',
  main: true,
  legs: ['linux', 'windows'],
  chains: [
    { project: 'lib-a', leg: 'linux', order: 0, tasks: LINUX_IDS.map(planTask) },
    { project: 'lib-b', leg: 'windows', order: 0, tasks: [planTask('lib-b:test')] },
  ],
  skipped: [],
  tested: null,
}

describe('the published client, writing a whole main run and reading it back', () => {
  let service: Running
  let reader: RunStateClient
  let undelivered: readonly UndeliveredWrite[]
  const batches: number[] = []
  const ref: AttemptRef = { host: 'ci', run: '1', attempt: 1 }

  before(async () => {
    service = await runRunState()
    reader = clientOf(service).client
    const { client } = clientOf(service, {
      proof: { kind: 'main', run: '1' },
      fetch: (address, init) => {
        if (init.method === 'POST') {
          batches.push((parse(init.body as string) as { tasks: unknown[] }).tasks.length)
        }
        return fetch(address, init)
      },
    })
    const write = client.write
    if (write === null || client.putGraph === null) {
      throw createError('the client holds no writer')
    }
    await write.open(ref, MAIN_HEADER)
    await write.plan(ref, BIG_PLAN)
    await write.phase(ref, runningPhase('plan'))
    await write.phase(ref, endedPhase('plan'))
    await write.leg(ref, running('linux'))
    await write.leg(ref, running('windows'))
    await write.tasks(ref, 'linux', LINUX_IDS.map(runningTask))
    await write.tasks(
      ref,
      'linux',
      LINUX_IDS.map((id) => endedTask(id))
    )
    await write.tasks(ref, 'windows', [endedTask('lib-b:test')])
    await write.leg(ref, ended('linux'))
    await write.leg(ref, ended('windows'))
    await write.phase(ref, endedPhase('release'))
    await write.close(ref, END)
    await client.putGraph(ref, GRAPH)
    undelivered = await write.settle()
  })

  after(async () => {
    await service.stop()
  })

  it('delivers every write', () => {
    expect(undelivered).toEqual([])
  })

  it('cuts the task reports of a leg into writes of at most 500, and sends every one', () => {
    expect({ most: max(...batches), total: batches.reduce((sum, size) => sum + size, 0) }).toEqual({
      most: 500,
      total: 2 * LINUX_TASKS + 1,
    })
  })

  it('reads the attempt as ended in success, with every task of its plan', async () => {
    const attempt = await reader.attempt(ref)
    expect({
      status: attempt?.status,
      outcome: attempt?.outcome,
      linux: attempt?.tasks['linux']?.length,
      phases: attempt?.phases.map(({ phase }) => phase),
    }).toEqual({ status: 'ended', outcome: 'success', linux: LINUX_TASKS, phases: ['plan', 'release'] })
  })

  it('reads the plan as it was written', async () => {
    expect(await reader.plan(ref)).toEqual(BIG_PLAN)
  })

  it('reads the commit as planned, and another as not', async () => {
    expect(await reader.planned([OTHER_COMMIT, COMMIT])).toEqual([COMMIT])
  })

  it('reads the legs and what each ended as', async () => {
    expect((await reader.legs(ref)).map(({ leg, outcome }) => [leg, outcome])).toEqual([
      ['linux', 'success'],
      ['windows', 'success'],
    ])
  })

  it('reads the status of a project the run passed', async () => {
    expect(await reader.project('lib-a')).toEqual({
      schema: 1,
      project: 'lib-a',
      status: 'passing',
      ref,
      commit: COMMIT,
      endedAt: NOW,
      coverage: null,
    })
  })

  it('reads the results of a leg', async () => {
    const results = await reader.results(ref, 'linux')
    expect({ ref: results?.ref, outcome: results?.leg.outcome, tasks: results?.tasks.length }).toEqual({
      ref,
      outcome: 'success',
      tasks: LINUX_TASKS,
    })
  })

  it('reads the graph', async () => {
    expect(await reader.graph()).toEqual(GRAPH)
  })

  it('reads the run in the list of runs', async () => {
    const page = await reader.runs({ kind: 'main' })
    expect({ runs: page.runs.map((run) => run.ref), next: page.next }).toEqual({ runs: [ref], next: null })
  })

  it.each([
    ['an attempt', (client: RunStateClient) => client.attempt({ ...ref, attempt: 2 }), null],
    ['a plan', (client: RunStateClient) => client.plan({ ...ref, run: '404' }), null],
    ['the results of a leg the plan does not have', (client: RunStateClient) => client.results(ref, 'macos'), null],
    ['the legs of a run', (client: RunStateClient) => client.legs({ ...ref, run: '404' }), []],
    ['the planned commits of nothing', (client: RunStateClient) => client.planned([]), []],
    ['a page of runs of another commit', (client: RunStateClient) => client.runs({ commit: OTHER_COMMIT }), { runs: [], next: null }],
  ])('reads %s the service does not hold as nothing', async (_name, read, nothing) => {
    expect(await read(reader)).toEqual(nothing)
  })

  it('reads a project nothing ran as unknown', async () => {
    expect((await reader.project('lib-nothing')).status).toBe('unknown')
  })
})
