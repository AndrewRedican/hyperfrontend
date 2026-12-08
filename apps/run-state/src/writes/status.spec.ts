import type { EndedTaskReport, ProjectStatus } from '@hyperfrontend/forge/runs'
import type { Running, Session } from '../__test-utils__/run'
import { after, before } from 'node:test'
import { describe, expect, it } from '@hyperfrontend/testing'
import { COMMIT, ended, endedPhase, endedTask, NOW, RUN_PAGES, running, TREE } from '../__test-utils__/documents'
import { runRunState, TENANT } from '../__test-utils__/run'

/** What every task of the sample plan ends as in a run that passes. */
const PASSING: Readonly<Record<string, readonly EndedTaskReport[]>> = {
  linux: [endedTask('forge:test'), endedTask('forge:lint'), endedTask('server:test')],
  windows: [endedTask('forge:test')],
}

describe('the status of a project', () => {
  let service: Running
  let runs = 900

  /**
   * Reads what the service says of a project.
   *
   * @param project - The project's name.
   * @returns Its status.
   */
  async function statusOf(project: string): Promise<ProjectStatus['status']> {
    return ((await service.send('GET', `/v1/${TENANT}/status?project=${encodeURIComponent(project)}`)).body as ProjectStatus).status
  }

  /**
   * Reads what the service says of each project of the sample plan.
   *
   * @returns The status of each, by name.
   */
  async function statuses(): Promise<Record<string, ProjectStatus['status']>> {
    return { '@acme/forge': await statusOf('@acme/forge'), 'lib-server': await statusOf('lib-server') }
  }

  /**
   * Opens and plans a run heard of a second after the one before.
   *
   * @param kind - The kind of run.
   * @param attempt - Which try.
   * @param run - The run's id; a new one when omitted.
   * @returns The session.
   */
  async function planned(kind: 'main' | 'change' = 'main', attempt = 1, run = `${(runs += 1)}`): Promise<Session> {
    service.clock.now += 1000
    const session = service.session({ kind, run, attempt })
    await session.open()
    await session.plan()
    return session
  }

  /**
   * Runs both legs of a session with the tasks given.
   *
   * @param session - The writes of the attempt.
   * @param tasks - What each leg's tasks end as.
   * @returns A promise that resolves once both legs ended.
   */
  async function runLegs(session: Session, tasks: Readonly<Record<string, readonly EndedTaskReport[]>> = PASSING): Promise<void> {
    for (const leg of ['linux', 'windows']) {
      await session.leg(running(leg))
      await session.tasks(leg, tasks[leg] ?? [])
      await session.leg(ended(leg))
    }
  }

  before(async () => {
    service = await runRunState()
  })

  after(async () => {
    await service.stop()
  })

  it('is unknown for a project nothing ran', async () => {
    expect((await service.send('GET', `/v1/${TENANT}/status?project=lib-nothing`)).body).toEqual({
      schema: 1,
      project: 'lib-nothing',
      status: 'unknown',
      ref: null,
      commit: null,
      endedAt: null,
      coverage: null,
    })
  })

  it('waits for the end before it says passing', async () => {
    await runLegs(await planned())
    expect(await statuses()).toEqual({ '@acme/forge': 'unknown', 'lib-server': 'unknown' })
  })

  it('says passing for each project once a main run that passed ends', async () => {
    const session = await planned()
    await runLegs(session)
    await session.end()
    expect((await service.send('GET', `/v1/${TENANT}/status?project=lib-server`)).body).toEqual({
      schema: 1,
      project: 'lib-server',
      status: 'passing',
      ref: session.ref,
      commit: COMMIT,
      endedAt: service.clock.now,
      coverage: null,
    })
  })

  it('says failing at once for the project of a task that failed', async () => {
    const session = await planned()
    await session.leg(running('linux'))
    await session.tasks('linux', [endedTask('server:test', 'failure')])
    expect(await statuses()).toEqual({ '@acme/forge': 'passing', 'lib-server': 'failing' })
  })

  it('says failing at the end for every project with a task on a leg that failed', async () => {
    const session = await planned()
    await runLegs(session, { ...PASSING, linux: [endedTask('forge:test'), endedTask('forge:lint'), endedTask('server:test', 'skipped')] })
    await session.end()
    expect(await statuses()).toEqual({ '@acme/forge': 'failing', 'lib-server': 'failing' })
  })

  it('says failing at the end for the projects of a leg that did not end complete', async () => {
    const session = await planned()
    await session.leg(running('linux'))
    await session.tasks('linux', PASSING['linux'] ?? [])
    await session.leg({ ...ended('linux'), complete: false })
    await session.leg(running('windows'))
    await session.tasks('windows', PASSING['windows'] ?? [])
    await session.leg(ended('windows'))
    await session.end()
    expect(await statuses()).toEqual({ '@acme/forge': 'failing', 'lib-server': 'failing' })
  })

  it('says passing again after a later run passes', async () => {
    const session = await planned()
    await session.phase(endedPhase('plan'))
    await runLegs(session)
    await session.end()
    expect(await statuses()).toEqual({ '@acme/forge': 'passing', 'lib-server': 'passing' })
  })

  it('says failing at once for every project of the plan when a main run stores a conflict', async () => {
    const session = await planned()
    await session.phase(endedPhase('plan'))
    await session.phase(endedPhase('plan', 'failure'))
    expect(await statuses()).toEqual({ '@acme/forge': 'failing', 'lib-server': 'failing' })
  })

  it('says failing at the end for every project of an attempt that holds a conflict', async () => {
    const session = await planned()
    await runLegs(session)
    await session.tasks('linux', [endedTask('forge:test', 'failure')])
    await session.end()
    expect(await statuses()).toEqual({ '@acme/forge': 'failing', 'lib-server': 'failing' })
  })

  it('never turns a failing a run said into passing at its own end', async () => {
    const reset = await planned()
    await runLegs(reset)
    await reset.end()
    const session = await planned()
    const origin = {
      ref: { host: 'ci', run: '1', attempt: 1 },
      commit: COMMIT,
      url: `${RUN_PAGES}1`,
      tree: TREE,
      node: 'v24.11.0',
      endedAt: NOW,
    }
    await runLegs(session, { ...PASSING, windows: [{ ...endedTask('forge:test', 'failure'), inherited: origin }] })
    await session.end()
    expect(await statuses()).toEqual({ '@acme/forge': 'failing', 'lib-server': 'passing' })
  })

  it('never lets a change run say anything', async () => {
    const passed = await planned()
    await runLegs(passed)
    await passed.end()
    const change = await planned('change')
    await change.leg(running('linux'))
    await change.tasks('linux', [endedTask('server:test', 'failure')])
    expect(await statuses()).toEqual({ '@acme/forge': 'passing', 'lib-server': 'passing' })
  })

  it('never lets a run heard of earlier say anything over a later one', async () => {
    const earlier = await planned()
    const later = await planned()
    await runLegs(later)
    await later.end()
    await earlier.leg(running('linux'))
    await earlier.tasks('linux', [endedTask('server:test', 'failure')])
    expect(await statuses()).toEqual({ '@acme/forge': 'passing', 'lib-server': 'passing' })
  })

  it('never lets a lower attempt of a run say anything over a higher one', async () => {
    const first = await planned('main', 1, '990')
    const second = await planned('main', 2, '990')
    await runLegs(second)
    await second.end()
    await first.leg(running('linux'))
    await first.tasks('linux', [endedTask('server:test', 'failure')])
    expect(await statuses()).toEqual({ '@acme/forge': 'passing', 'lib-server': 'passing' })
  })

  it('lets only the first attempt of a host that does not number its tries say anything', async () => {
    service.clock.now += 1000
    await service.session({ kind: 'main', run: '991', host: 'loose' }).open()
    const second = service.session({ kind: 'main', run: '991', host: 'loose', attempt: 2 })
    await second.open()
    await second.plan()
    await second.leg(running('linux'))
    await second.tasks('linux', [endedTask('server:test', 'failure')])
    await second.phase(endedPhase('plan'))
    await second.phase(endedPhase('plan', 'failure'))
    await second.end()
    expect(await statuses()).toEqual({ '@acme/forge': 'passing', 'lib-server': 'passing' })
  })

  it('lets the first attempt of a host that does not number its tries say failing', async () => {
    service.clock.now += 1000
    const first = service.session({ kind: 'main', run: '992', host: 'loose' })
    await first.open()
    await first.plan()
    await first.leg(running('linux'))
    await first.tasks('linux', [endedTask('server:test', 'failure')])
    expect(await statuses()).toEqual({ '@acme/forge': 'passing', 'lib-server': 'failing' })
  })

  it('answers 400 to a project outside its shape', async () => {
    expect((await service.send('GET', `/v1/${TENANT}/status?project=a%20b`)).status).toBe(400)
  })

  it('answers 400 to a question without a project', async () => {
    expect((await service.send('GET', `/v1/${TENANT}/status`)).status).toBe(400)
  })
})

describe('the badge of a project (R9)', () => {
  let service: Running

  before(async () => {
    service = await runRunState()
  })

  after(async () => {
    await service.stop()
  })

  it('draws no status for a project nothing ran', async () => {
    const answer = await service.send('GET', `/v1/${TENANT}/badge.svg?project=lib-nothing`)
    expect({
      status: answer.status,
      type: answer.headers.get('content-type'),
      cache: answer.headers.get('cache-control'),
      title: (answer.body as string).includes('<title>build: no status</title>'),
    }).toEqual({
      status: 200,
      type: 'image/svg+xml; charset=utf-8',
      cache: 'public, max-age=300, stale-while-revalidate=600, stale-if-error=604800',
      title: true,
    })
  })

  it('draws failing for a project whose task failed', async () => {
    const session = service.session({ kind: 'main', run: '1' })
    await session.open()
    await session.plan()
    await session.leg(running('linux'))
    await session.tasks('linux', [endedTask('server:test', 'failure')])
    const answer = await service.send('GET', `/v1/${TENANT}/badge.svg?project=lib-server`)
    expect((answer.body as string).includes('<title>build: failing</title>')).toBe(true)
  })

  it('answers 400 with no image to a project outside its shape', async () => {
    const answer = await service.send('GET', `/v1/${TENANT}/badge.svg?project=a%20b`)
    expect({ status: answer.status, type: answer.headers.get('content-type')?.startsWith('image/') ?? false }).toEqual({
      status: 400,
      type: false,
    })
  })

  it('answers 304 to a reader that holds the image', async () => {
    const first = await service.send('GET', `/v1/${TENANT}/badge.svg?project=lib-nothing`)
    const again = await service.send('GET', `/v1/${TENANT}/badge.svg?project=lib-nothing`, null, undefined, {
      'If-None-Match': first.headers.get('etag') ?? '',
    })
    expect(again.status).toBe(304)
  })
})
