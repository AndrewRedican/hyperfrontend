import type { Answer, Running, Session } from '../__test-utils__/run'
import { after, before } from 'node:test'
import { from } from '@hyperfrontend/immutable-api-utils/built-in-copy/array'
import { promiseAll } from '@hyperfrontend/immutable-api-utils/built-in-copy/promise'
import { describe, expect, it } from '@hyperfrontend/testing'
import { CHANGE_HEADER, COMMIT, ended, endedPhase, endedTask, GRAPH, MAIN_PLAN, OTHER_COMMIT, running } from '../__test-utils__/documents'
import { runRunState, TENANT } from '../__test-utils__/run'

/**
 * Keeps what a spec compares of a read's caching.
 *
 * @param answer - What the service answered.
 * @returns Its status, how long it may be kept, and whether it carries a weak entity tag.
 */
function cached(answer: Answer): unknown {
  return {
    status: answer.status,
    cache: answer.headers.get('cache-control'),
    tagged: /^W\/"[0-9a-f]{32}"$/.test(answer.headers.get('etag') ?? ''),
  }
}

describe('the reads', () => {
  let service: Running
  let first: Session
  let second: Session

  before(async () => {
    service = await runRunState()
    first = service.session({ kind: 'main', run: '1' })
    await first.open()
    await first.plan()
    await first.leg(running('windows'))
    await first.tasks('windows', [endedTask('forge:test')])
    await first.leg(ended('windows'))
    await first.leg(running('linux'))
    await first.tasks('linux', [endedTask('server:test'), endedTask('forge:test')])
    await first.phase(endedPhase('release'))
    await first.phase(endedPhase('plan'))
    second = service.session({ kind: 'main', run: '1', attempt: 2 })
    await second.open()
    await second.plan()
    await second.leg(running('linux'))
    await second.leg(ended('linux'))
    await second.end()
    await second.graph(GRAPH)
  })

  after(async () => {
    await service.stop()
  })

  describe('every read', () => {
    it.each([
      ['R1', '/v1/acme-app/runs/ci/1/attempts/1', 'public, max-age=5'],
      ['R2', '/v1/acme-app/runs/ci/1/attempts/1/plan', 'public, max-age=86400'],
      ['R3', '/v1/acme-app/runs/ci/1', 'public, max-age=5'],
      ['R4', '/v1/acme-app/runs', 'public, max-age=5'],
      ['R5', `/v1/acme-app/planned?commit=${COMMIT}`, 'no-store'],
      ['R6', '/v1/acme-app/runs/ci/1/attempts/1/legs', 'no-store'],
      ['R7', '/v1/acme-app/runs/ci/1/attempts/1/legs/windows/results', 'public, max-age=300'],
      ['R8', '/v1/acme-app/status?project=lib-server', 'public, max-age=60'],
      ['R9', '/v1/acme-app/badge.svg?project=lib-server', 'public, max-age=300, stale-while-revalidate=600, stale-if-error=604800'],
      ['R10', '/v1/acme-app/graph', 'public, max-age=60'],
    ])('%s says how long it may be kept, and answers 304 to a reader that holds it', async (_name, path, cache) => {
      const first = await service.send('GET', path)
      const again = await service.send('GET', path, null, undefined, { 'If-None-Match': first.headers.get('etag') ?? '' })
      expect({ status: first.status, cache: first.headers.get('cache-control'), again: again.status }).toEqual({
        status: 200,
        cache,
        again: 304,
      })
    })
  })

  describe('of a tenant nobody may read', () => {
    it.each([
      '/v1/acme-private/runs',
      '/v1/acme-private/runs/ci/1',
      '/v1/acme-private/runs/ci/1/attempts/1',
      '/v1/acme-private/runs/ci/1/attempts/1/plan',
      '/v1/acme-private/runs/ci/1/attempts/1/legs',
      '/v1/acme-private/runs/ci/1/attempts/1/legs/linux/results',
      `/v1/acme-private/planned?commit=${COMMIT}`,
      '/v1/acme-private/status?project=lib-server',
      '/v1/acme-private/badge.svg?project=lib-server',
      '/v1/acme-private/graph',
      '/v1/acme-unknown/runs',
    ])('answers 404 to %s', async (path) => {
      expect((await service.send('GET', path)).status).toBe(404)
    })

    it('answers 400 to a tenant outside its shape', async () => {
      expect((await service.send('GET', '/v1/Acme/runs')).status).toBe(400)
    })
  })

  describe('of an attempt (R1)', () => {
    it('answers its legs in plan order, its tasks in plan order and its phases in the listed order', async () => {
      const { body } = await service.send('GET', service.paths.attempt(first.ref))
      const { legs, tasks, phases } = body as {
        legs: { leg: string }[]
        tasks: Record<string, { id: string }[]>
        phases: { phase: string }[]
      }
      expect({
        legs: legs.map(({ leg }) => leg),
        tasks: tasks['linux']?.map(({ id }) => id),
        phases: phases.map(({ phase }) => phase),
      }).toEqual({ legs: ['linux', 'windows'], tasks: ['forge:test', 'server:test'], phases: ['plan', 'release'] })
    })

    it('may be kept five seconds while the attempt goes on', async () => {
      expect(cached(await service.send('GET', service.paths.attempt(first.ref)))).toEqual({
        status: 200,
        cache: 'public, max-age=5',
        tagged: true,
      })
    })

    it('may be kept five minutes once the attempt ended', async () => {
      expect(cached(await service.send('GET', service.paths.attempt(second.ref)))).toEqual({
        status: 200,
        cache: 'public, max-age=300',
        tagged: true,
      })
    })

    it('shows the leg an earlier attempt ran as carried from it', async () => {
      const { body } = await service.send('GET', service.paths.attempt(second.ref))
      expect(
        (body as { legs: { leg: string; carriedFrom: number | null }[] }).legs.map(({ leg, carriedFrom }) => [leg, carriedFrom])
      ).toEqual([
        ['linux', null],
        ['windows', 1],
      ])
    })

    it.each([
      ['an attempt the run does not hold', '/v1/acme-app/runs/ci/1/attempts/9', 404],
      ['a run the service does not hold', '/v1/acme-app/runs/ci/2/attempts/1', 404],
      ['a host the tenant has no runs on', '/v1/acme-app/runs/nohost/1/attempts/1', 404],
      ['an attempt outside its shape', '/v1/acme-app/runs/ci/1/attempts/0', 400],
      ['a run outside its shape', '/v1/acme-app/runs/ci/a%20b/attempts/1', 400],
      ['a host outside its shape', '/v1/acme-app/runs/c-i/1/attempts/1', 400],
    ])('answers %s with %i', async (_name, path, status) => {
      expect((await service.send('GET', path)).status).toBe(status)
    })
  })

  describe('the entity tag', () => {
    it.each([
      ['the tag it was given', (tag: string) => tag],
      ['the tag without its weak mark', (tag: string) => tag.slice(2)],
      ['a list that holds the tag', (tag: string) => `"other", ${tag}`],
      ['any tag', () => '*'],
    ])('answers 304 to a reader that holds %s', async (_name, offer) => {
      const tag = (await service.send('GET', service.paths.attempt(first.ref))).headers.get('etag') ?? ''
      const again = await service.send('GET', service.paths.attempt(first.ref), null, undefined, { 'If-None-Match': offer(tag) })
      expect({ status: again.status, body: again.body, tag: again.headers.get('etag') }).toEqual({ status: 304, body: null, tag })
    })

    it('answers 200 to a reader that holds another tag', async () => {
      const again = await service.send('GET', service.paths.attempt(first.ref), null, undefined, { 'If-None-Match': 'W/"0"' })
      expect(again.status).toBe(200)
    })
  })

  describe('of a plan (R2)', () => {
    it('answers the plan, to be kept a day', async () => {
      const answer = await service.send('GET', service.paths.plan(first.ref))
      expect({ cached: cached(answer), body: answer.body }).toEqual({
        cached: { status: 200, cache: 'public, max-age=86400', tagged: true },
        body: MAIN_PLAN,
      })
    })

    it('answers 404 before the plan is written', async () => {
      const session = service.session({ kind: 'main', run: '3' })
      await session.open()
      expect((await service.send('GET', service.paths.plan(session.ref))).status).toBe(404)
    })
  })

  describe('of a run (R3)', () => {
    it('answers its newest attempt and a line for every attempt, to be kept five seconds', async () => {
      const answer = await service.send('GET', '/v1/acme-app/runs/ci/1')
      const { ref, attempts, tasksEnded } = answer.body as {
        ref: unknown
        attempts: { attempt: number; executed: string[] }[]
        tasksEnded: number
      }
      expect({ cached: cached(answer), ref, attempts: attempts.map(({ attempt, executed }) => [attempt, executed]), tasksEnded }).toEqual({
        cached: { status: 200, cache: 'public, max-age=5', tagged: true },
        ref: second.ref,
        attempts: [
          [1, ['linux', 'windows']],
          [2, ['linux']],
        ],
        tasksEnded: 1,
      })
    })

    it('answers 404 for a run the service does not hold', async () => {
      expect((await service.send('GET', '/v1/acme-app/runs/ci/404')).status).toBe(404)
    })
  })

  describe('of the legs (R6)', () => {
    it('answers the legs, own and carried, never to be kept', async () => {
      const answer = await service.send('GET', `${service.paths.attempt(second.ref)}/legs`)
      const { legs } = answer.body as { legs: { leg: string; outcome: string | null; carriedFrom: number | null }[] }
      expect({
        cache: answer.headers.get('cache-control'),
        legs: legs.map(({ leg, outcome, carriedFrom }) => [leg, outcome, carriedFrom]),
      }).toEqual({
        cache: 'no-store',
        legs: [
          ['linux', 'incomplete', null],
          ['windows', 'success', 1],
        ],
      })
    })

    it('answers 404 for an attempt the run does not hold', async () => {
      expect((await service.send('GET', '/v1/acme-app/runs/ci/1/attempts/7/legs')).status).toBe(404)
    })
  })

  describe('of the results of a leg (R7)', () => {
    it('answers the results of a leg an earlier attempt ran, naming that attempt', async () => {
      const answer = await service.send('GET', `${service.paths.attempt(second.ref)}/legs/windows/results`)
      const { ref, commit, leg, tasks } = answer.body as { ref: unknown; commit: string; leg: { outcome: string }; tasks: { id: string }[] }
      expect({ cache: answer.headers.get('cache-control'), ref, commit, outcome: leg.outcome, tasks: tasks.map(({ id }) => id) }).toEqual({
        cache: 'public, max-age=300',
        ref: first.ref,
        commit: COMMIT,
        outcome: 'success',
        tasks: ['forge:test'],
      })
    })

    it('answers only the tasks that ended', async () => {
      const session = service.session({ kind: 'main', run: '4' })
      await session.open()
      await session.plan()
      await session.leg(running('linux'))
      await session.tasks('linux', [endedTask('forge:test'), { id: 'forge:lint', state: 'running', startedAt: service.clock.now }])
      await session.leg(ended('linux'))
      const answer = await service.send('GET', `${service.paths.attempt(session.ref)}/legs/linux/results`)
      expect((answer.body as { tasks: { id: string }[] }).tasks.map(({ id }) => id)).toEqual(['forge:test'])
    })

    it.each([
      ['a leg that has not ended', '/v1/acme-app/runs/ci/1/attempts/1/legs/linux/results', 404],
      ['a leg the plan does not have', '/v1/acme-app/runs/ci/1/attempts/1/legs/macos/results', 404],
      ['an attempt the run does not hold', '/v1/acme-app/runs/ci/1/attempts/5/legs/linux/results', 404],
      ['a leg outside its shape', '/v1/acme-app/runs/ci/1/attempts/1/legs/Linux/results', 400],
    ])('answers %s with %i', async (_name, path, status) => {
      expect((await service.send('GET', path)).status).toBe(status)
    })
  })

  describe('of the planned commits (R5)', () => {
    it('answers the commits that were planned, in the order asked, never to be kept', async () => {
      const answer = await service.send('GET', `/v1/${TENANT}/planned?commit=${OTHER_COMMIT}&commit=${COMMIT}`)
      expect({ cache: answer.headers.get('cache-control'), body: answer.body }).toEqual({
        cache: 'no-store',
        body: { schema: 1, planned: [COMMIT] },
      })
    })

    it.each([
      ['no commit', ''],
      ['a commit outside its shape', '?commit=main'],
      ['65 commits', `?${from({ length: 65 }, () => `commit=${COMMIT}`).join('&')}`],
    ])('answers 400 to a question of %s', async (_name, query) => {
      expect((await service.send('GET', `/v1/${TENANT}/planned${query}`)).status).toBe(400)
    })

    it('answers a question of 64 commits', async () => {
      const query = from({ length: 64 }, () => `commit=${COMMIT}`).join('&')
      expect(((await service.send('GET', `/v1/${TENANT}/planned?${query}`)).body as { planned: string[] }).planned).toHaveLength(64)
    })
  })
})

describe('the list of runs (R4)', () => {
  let service: Running

  /**
   * Lists runs and keeps their ids.
   *
   * @param query - The query, after its `?`.
   * @returns The ids of the runs answered, and where the next page starts.
   */
  async function listed(query: string): Promise<{ runs: string[]; next: string | null; status: number }> {
    const answer = await service.send('GET', `/v1/${TENANT}/runs${query}`)
    const body = answer.body as { runs: { ref: { run: string } }[]; next: string | null }
    return { status: answer.status, runs: body.runs.map(({ ref }) => ref.run), next: body.next }
  }

  before(async () => {
    service = await runRunState()
    for (const [run, kind] of [
      ['10', 'main'],
      ['11', 'change'],
      ['12', 'main'],
      ['13', 'change'],
      ['14', 'main'],
    ] as const) {
      service.clock.now += 1000
      await service
        .session({ kind, run })
        .open(kind === 'change' && run === '13' ? { ...CHANGE_HEADER, change: { id: '218', title: 'x' }, commit: OTHER_COMMIT } : undefined)
    }
  })

  after(async () => {
    await service.stop()
  })

  it('answers every run, newest first', async () => {
    expect(await listed('')).toEqual({ status: 200, runs: ['14', '13', '12', '11', '10'], next: null })
  })

  it('answers a page of the size asked, and where the next starts', async () => {
    const page = await listed('?limit=2')
    expect({ runs: page.runs, next: typeof page.next }).toEqual({ runs: ['14', '13'], next: 'string' })
  })

  it('answers the next page from where the last ended', async () => {
    const { next } = await listed('?limit=2')
    expect(await listed(`?limit=2&after=${encodeURIComponent(next ?? '')}`)).toEqual(expect.objectContaining({ runs: ['12', '11'] }))
  })

  it('answers the last page without a next', async () => {
    const { next } = await listed('?limit=4')
    expect(await listed(`?limit=4&after=${encodeURIComponent(next ?? '')}`)).toEqual({ status: 200, runs: ['10'], next: null })
  })

  it.each([
    ['of one kind', '?kind=main', ['14', '12', '10']],
    ['of a commit', `?commit=${OTHER_COMMIT}`, ['13']],
    ['of a change request', '?change=218', ['13', '11']],
  ])('answers the runs %s', async (_name, query, runs) => {
    expect((await listed(query)).runs).toEqual(runs)
  })

  it('may be kept five seconds', async () => {
    expect(cached(await service.send('GET', `/v1/${TENANT}/runs`))).toEqual({ status: 200, cache: 'public, max-age=5', tagged: true })
  })

  it.each([
    ['two filters', `?kind=main&commit=${COMMIT}`],
    ['a kind it does not know', '?kind=other'],
    ['a commit outside its shape', '?commit=main'],
    ['a change request outside its shape', '?change=a%20b'],
    ['a limit of 0', '?limit=0'],
    ['a limit of 101', '?limit=101'],
    ['a limit that is no number', '?limit=ten'],
    ['a page start outside its shape', '?after=a%20b'],
    ['a page start of another index', '?kind=main&after=change%2F1'],
  ])('answers 400 to %s', async (_name, query) => {
    expect((await service.send('GET', `/v1/${TENANT}/runs${query}`)).status).toBe(400)
  })

  it('answers a limit of 100', async () => {
    expect((await listed('?limit=100')).runs).toHaveLength(5)
  })

  it('passes over an entry whose run is gone and fills the page from the entries after it', async () => {
    const run = await service.stores.metadata.get(TENANT, 'runs', 'ci/13')
    await service.stores.metadata.delete(TENANT, 'runs', 'ci/13', run?.version ?? 0)
    expect(await promiseAll([listed('?limit=2'), listed('?change=218')])).toEqual([
      expect.objectContaining({ runs: ['14', '12'] }),
      expect.objectContaining({ runs: ['11'] }),
    ])
  })
})
