import type { Answer, Running, Session } from '../__test-utils__/run'
import type { StoredTasks } from '../state/documents'
import { after, before } from 'node:test'
import { from } from '@hyperfrontend/immutable-api-utils/built-in-copy/array'
import { stringify } from '@hyperfrontend/immutable-api-utils/built-in-copy/json'
import { promiseAll } from '@hyperfrontend/immutable-api-utils/built-in-copy/promise'
import { memoryMetadataStore } from '@hyperfrontend/server/store'
import { describe, expect, it } from '@hyperfrontend/testing'
import { ended, endedTask, running, runningTask } from '../__test-utils__/documents'
import { runRunState, TENANT } from '../__test-utils__/run'
import { faultyMetadata } from '../__test-utils__/stores'

/**
 * Keeps what a spec compares of an answer.
 *
 * @param answer - What the service answered.
 * @returns Its status and its body.
 */
function seen(answer: Answer): Pick<Answer, 'status' | 'body'> {
  return { status: answer.status, body: answer.body }
}

/**
 * Builds the answer of a write that was taken.
 *
 * @param applied - Whether it changed anything.
 * @param conflicts - What it contradicted.
 * @returns The status and the body.
 */
function taken(applied: boolean, conflicts: readonly string[] = []): unknown {
  return { status: 200, body: { schema: 1, applied, conflicts } }
}

/**
 * Builds a refusal as the service answers it.
 *
 * @param status - The HTTP status of the answer.
 * @param code - Why the write was refused.
 * @param member - The member that failed, or null.
 * @returns The status and the body.
 */
function refusal(status: number, code: string, member: string | null = null): unknown {
  return { status, body: { schema: 1, code, member } }
}

/**
 * Reads the tasks of an attempt's leg as a reader sees them.
 *
 * @param service - The running service.
 * @param session - The session of the attempt.
 * @param leg - Which leg of the plan.
 * @returns The tasks as the attempt's reading lists them.
 */
async function tasksOf(service: Running, session: Session, leg: string): Promise<unknown> {
  const read = await service.send('GET', service.paths.attempt(session.ref))
  return (read.body as { tasks: Record<string, unknown> }).tasks[leg]
}

describe('the reports of tasks (W4)', () => {
  let service: Running
  let runs = 500

  /**
   * Opens an attempt whose plan is written and whose Linux leg started.
   *
   * @param kind - The kind of run; a change run unless given.
   * @returns The session that wrote it.
   */
  async function started(kind: 'main' | 'change' = 'change'): Promise<Session> {
    runs += 1
    const session = service.session({ kind, run: `${runs}` })
    await session.open()
    await session.plan()
    await session.leg(running('linux'))
    return session
  }

  before(async () => {
    service = await runRunState()
  })

  after(async () => {
    await service.stop()
  })

  it('answers 409 attempt-unknown before the attempt is opened', async () => {
    expect(seen(await service.session({ kind: 'change', run: '499' }).tasks('linux', [runningTask('forge:test')]))).toEqual(
      refusal(409, 'attempt-unknown')
    )
  })

  it('answers 409 plan-unknown before the plan is written', async () => {
    const session = service.session({ kind: 'change', run: '498' })
    await session.open()
    expect(seen(await session.tasks('linux', [runningTask('forge:test')]))).toEqual(refusal(409, 'plan-unknown'))
  })

  it('answers 409 leg-unknown before the leg started', async () => {
    const session = service.session({ kind: 'change', run: '497' })
    await session.open()
    await session.plan()
    expect(seen(await session.tasks('linux', [runningTask('forge:test')]))).toEqual(refusal(409, 'leg-unknown'))
  })

  it.each([
    ['null', 'null'],
    ['a number', '5'],
  ])('refuses a body that is %s', async (_name, body) => {
    const session = await started()
    expect(seen(await service.send('POST', service.paths.tasks(session.ref, 'linux'), session.token, body))).toEqual(
      refusal(422, 'invalid', '')
    )
  })

  it('answers 409 leg-unknown for a leg named as a member every object inherits', async () => {
    const session = await started()
    expect(seen(await session.tasks('constructor', [runningTask('forge:test')]))).toEqual(refusal(409, 'leg-unknown'))
  })

  it('refuses a write without a report', async () => {
    expect(seen(await (await started()).tasks('linux', []))).toEqual(refusal(422, 'invalid', 'tasks'))
  })

  it('refuses a write of 501 reports', async () => {
    const reports = from({ length: 501 }, () => runningTask('forge:test'))
    expect(seen(await (await started()).tasks('linux', reports))).toEqual(refusal(422, 'invalid', 'tasks'))
  })

  it('refuses the whole write when one id is no task of the leg in the plan, naming it', async () => {
    const session = await started()
    const answer = await session.tasks('linux', [runningTask('forge:test'), runningTask('server:lint')])
    expect({ answer: seen(answer), stored: await tasksOf(service, session, 'linux') }).toEqual({
      answer: refusal(422, 'invalid', 'tasks[1].id'),
      stored: [],
    })
  })

  it('refuses a task the plan has on another leg', async () => {
    const session = await started()
    await session.leg(running('windows'))
    expect(seen(await session.tasks('windows', [runningTask('server:test')]))).toEqual(refusal(422, 'invalid', 'tasks[0].id'))
  })

  it('records a start', async () => {
    expect(seen(await (await started()).tasks('linux', [runningTask('forge:test')]))).toEqual(taken(true))
  })

  it('changes nothing when a start is sent again', async () => {
    const session = await started()
    await session.tasks('linux', [runningTask('forge:test')])
    expect(seen(await session.tasks('linux', [runningTask('forge:test')]))).toEqual(taken(false))
  })

  it('ends a task that started', async () => {
    const session = await started()
    await session.tasks('linux', [runningTask('forge:test')])
    expect(seen(await session.tasks('linux', [endedTask('forge:test')]))).toEqual(taken(true))
  })

  it('ends a task whose start never arrived', async () => {
    expect(seen(await (await started()).tasks('linux', [endedTask('forge:test')]))).toEqual(taken(true))
  })

  it('keeps the first end of a task and, beside its mark, the first report that contradicted it', async () => {
    const session = await started()
    await session.tasks('linux', [endedTask('forge:test')])
    await session.tasks('linux', [endedTask('forge:test', 'failure')])
    await session.tasks('linux', [endedTask('forge:test', 'cancelled')])
    const stored = (await service.stores.metadata.get(TENANT, 'tasks', `ci/${session.ref.run}/1/linux`))?.value as unknown as StoredTasks
    expect(stored.tasks).toEqual([
      { report: endedTask('forge:test'), conflict: true, contradiction: { write: 'tasks', report: endedTask('forge:test', 'failure') } },
    ])
  })

  it('changes nothing when the same end is sent again', async () => {
    const session = await started()
    await session.tasks('linux', [endedTask('forge:test')])
    expect(seen(await session.tasks('linux', [endedTask('forge:test')]))).toEqual(taken(false))
  })

  it('changes nothing when a start arrives after the end', async () => {
    const session = await started()
    await session.tasks('linux', [endedTask('forge:test')])
    expect(seen(await session.tasks('linux', [runningTask('forge:test')]))).toEqual(taken(false))
  })

  it('names the task an end that differs contradicts', async () => {
    const session = await started()
    await session.tasks('linux', [endedTask('forge:test')])
    expect(seen(await session.tasks('linux', [endedTask('forge:test', 'failure')]))).toEqual(taken(false, ['task:forge:test']))
  })

  it('applies each report of a write by itself', async () => {
    const session = await started()
    await session.tasks('linux', [endedTask('forge:test')])
    const answer = await session.tasks('linux', [endedTask('forge:test', 'failure'), endedTask('forge:lint')])
    expect(seen(answer)).toEqual(taken(true, ['task:forge:test']))
  })

  it('answers the tasks of a leg in plan order, whatever order they arrived in', async () => {
    const session = await started()
    await session.tasks('linux', [endedTask('server:test'), runningTask('forge:lint'), endedTask('forge:test')])
    const ids = ((await tasksOf(service, session, 'linux')) as { id: string }[]).map(({ id }) => id)
    expect(ids).toEqual(['forge:test', 'forge:lint', 'server:test'])
  })

  it('marks the leg when a task starts after the leg ended, and stores nothing of it', async () => {
    const session = await started()
    await session.leg(ended('linux'))
    const answer = await session.tasks('linux', [runningTask('forge:test')])
    expect({ answer: seen(answer), stored: await tasksOf(service, session, 'linux') }).toEqual({
      answer: taken(false, ['leg:linux']),
      stored: [],
    })
  })

  it('changes nothing when the end a leg that ended holds is sent again', async () => {
    const session = await started()
    await session.tasks('linux', [endedTask('forge:test')])
    await session.leg(ended('linux'))
    expect(seen(await session.tasks('linux', [endedTask('forge:test')]))).toEqual(taken(false))
  })

  it('names the task and the leg when an end that differs arrives after the leg ended', async () => {
    const session = await started()
    await session.tasks('linux', [endedTask('forge:test')])
    await session.leg(ended('linux'))
    expect(seen(await session.tasks('linux', [endedTask('forge:test', 'cancelled')]))).toEqual(
      taken(false, ['task:forge:test', 'leg:linux'])
    )
  })

  it('marks the attempt when a task ends after the attempt ended', async () => {
    const session = await started()
    await session.end()
    expect(seen(await session.tasks('linux', [endedTask('forge:test')]))).toEqual(taken(false, ['attempt']))
  })

  it('marks the leg and the attempt when both ended', async () => {
    const session = await started()
    await session.leg(ended('linux'))
    await session.end()
    expect(seen(await session.tasks('linux', [endedTask('forge:test')]))).toEqual(taken(false, ['leg:linux', 'attempt']))
  })

  it('takes the tasks of two legs written at once', async () => {
    const session = await started()
    await session.leg(running('windows'))
    await promiseAll([
      session.tasks('linux', [endedTask('forge:test'), endedTask('forge:lint')]),
      session.tasks('windows', [endedTask('forge:test')]),
    ])
    const read = await service.send('GET', service.paths.attempt(session.ref))
    const { tasks } = read.body as { tasks: Record<string, { id: string }[]> }
    expect({ linux: tasks['linux']?.length, windows: tasks['windows']?.length }).toEqual({ linux: 2, windows: 1 })
  })

  it('counts every end of two writes of one leg that race', async () => {
    const session = await started()
    await promiseAll([
      session.tasks('linux', [endedTask('forge:test')]),
      session.tasks('linux', [endedTask('forge:lint')]),
      session.tasks('linux', [endedTask('server:test')]),
    ])
    const read = await service.send('GET', `/v1/${TENANT}/runs/ci/${session.ref.run}`)
    expect((read.body as { tasksEnded: number }).tasksEnded).toBe(3)
  })

  it('writes failing for the project of a task that failed in a main run, before the run ends', async () => {
    const session = await started('main')
    await session.tasks('linux', [endedTask('server:test', 'failure')])
    const read = await service.send('GET', `/v1/${TENANT}/status?project=lib-server`)
    expect((read.body as { status: string }).status).toBe('failing')
  })

  it('takes a write of 500 reports', async () => {
    const reports = from({ length: 500 }, () => runningTask('forge:test'))
    expect(seen(await (await started()).tasks('linux', reports))).toEqual(taken(true))
  })

  it.each([
    ['takes', 524288, 200],
    ['answers 413 to', 524289, 413],
  ])('%s a write of %i bytes', async (_name, bytes, status) => {
    const session = await started()
    const text = stringify({ schema: 1, tasks: [runningTask('forge:test')] })
    const body = `${text.slice(0, -1)},"pad":"${'x'.repeat(bytes - text.length - 9)}"}`
    expect((await service.send('POST', service.paths.tasks(session.ref, 'linux'), session.token, body)).status).toBe(status)
  })
})

describe('the reports of tasks on a store that bounds its documents', () => {
  let service: Running

  before(async () => {
    service = await runRunState({ stores: { metadata: memoryMetadataStore({ maxDocumentBytes: 4096 }) } })
  })

  after(async () => {
    await service.stop()
  })

  it('keeps the marks and drops the reports that contradicted when both do not fit one document', async () => {
    const session = service.session({ kind: 'change', run: '600' })
    await session.open()
    await session.plan()
    await session.leg(running('linux'))
    const ids = ['forge:test', 'forge:lint', 'server:test']
    await session.tasks(
      'linux',
      ids.map((id) => ({ ...endedTask(id), detail: 'a'.repeat(512) }))
    )
    const answer = await session.tasks(
      'linux',
      ids.map((id) => ({ ...endedTask(id), detail: 'b'.repeat(512) }))
    )
    const stored = (await service.stores.metadata.get(TENANT, 'tasks', 'ci/600/1/linux'))?.value as unknown as StoredTasks
    expect({
      answer: seen(answer),
      contradictions: stored.tasks.map(({ conflict, contradiction }) => ({ conflict, contradiction })),
    }).toEqual({
      answer: taken(
        false,
        ids.map((id) => `task:${id}`)
      ),
      contradictions: ids.map(() => ({ conflict: true, contradiction: { write: 'tasks', report: null } })),
    })
  })
})

describe('the reports of tasks on a store that fails', () => {
  let service: Running

  before(async () => {
    const metadata = faultyMetadata(memoryMetadataStore(), { put: (collection) => (collection === 'tasks' ? 'fail' : undefined) })
    service = await runRunState({ stores: { metadata } })
  })

  after(async () => {
    await service.stop()
  })

  it('answers 500 when the tasks cannot be written', async () => {
    const session = service.session({ kind: 'change', run: '700' })
    await session.open()
    await session.plan()
    await session.leg(running('linux'))
    expect((await session.tasks('linux', [runningTask('forge:test')])).status).toBe(500)
  })
})
