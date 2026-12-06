import type { Answer, Running } from '../__test-utils__/run'
import { request } from 'node:http'
import { after, before } from 'node:test'
import { stringify } from '@hyperfrontend/immutable-api-utils/built-in-copy/json'
import { floor } from '@hyperfrontend/immutable-api-utils/built-in-copy/math'
import { createPromise } from '@hyperfrontend/immutable-api-utils/built-in-copy/promise'
import { createURL } from '@hyperfrontend/immutable-api-utils/built-in-copy/url'
import { describe, expect, it } from '@hyperfrontend/testing'
import { CHANGE_HEADER, GRAPH, MAIN_HEADER, MAIN_PLAN, NOW, OTHER_COMMIT, PLAN } from '../__test-utils__/documents'
import { KEY_SECRET, runRunState, TENANT } from '../__test-utils__/run'

/** What a write a writer may not make is answered: its status and its refusal. */
const SCOPE = { status: 403, body: { schema: 1, code: 'scope', member: null } }
const BINDING = { status: 403, body: { schema: 1, code: 'binding', member: null } }

/**
 * Keeps what a spec compares of an answer.
 *
 * @param answer - What the service answered.
 * @returns Its status and its body.
 */
function seen(answer: Answer): Pick<Answer, 'status' | 'body'> {
  return { status: answer.status, body: answer.body }
}

describe('who may write', () => {
  let service: Running

  before(async () => {
    service = await runRunState()
  })

  after(async () => {
    await service.stop()
  })

  it('answers 401 to a write without a credential', async () => {
    const { paths } = service
    expect((await service.send('PUT', paths.attempt({ host: 'ci', run: '100', attempt: 1 }), null, MAIN_HEADER)).status).toBe(401)
  })

  it.each([
    ['of another repository', { repository_id: '99' }],
    ['whose ref no grant matches', { ref: 'refs/heads/feature' }],
    ['whose definition no grant matches', { workflow: 'acme/app/.github/workflows/other.yml@refs/heads/main' }],
    ['that lives longer than ten minutes', { exp: floor(NOW / 1000) + 601 }],
    ['that has no iat', { iat: undefined }],
  ])('answers 401 to a token %s', async (_name, claims) => {
    expect((await service.session({ kind: 'main', run: '101', claims }).open()).status).toBe(401)
  })

  it('answers 401 to a token that has expired', async () => {
    const session = service.session({ kind: 'main', run: '102' })
    service.clock.now += 600000
    const answer = await session.open()
    service.clock.now -= 600000
    expect(answer.status).toBe(401)
  })

  it('answers 401 to a key nobody holds', async () => {
    const answer = await service.send('PUT', service.paths.attempt({ host: 'keyed', run: '103', attempt: 1 }), null, CHANGE_HEADER, {
      'X-Api-Key': 'k'.repeat(40),
    })
    expect(answer.status).toBe(401)
  })

  it('answers 400 to a request that repeats its Authorization header', async () => {
    const session = service.session({ kind: 'main', run: '104' })
    const status = await createPromise<number | undefined>((resolve) => {
      const sent = request(createURL(service.paths.attempt(session.ref), service.origin), { method: 'PUT' }, (answer) => {
        answer.resume()
        answer.on('end', () => resolve(answer.statusCode))
      })
      sent.setHeader('Authorization', [`Bearer ${session.token}`, `Bearer ${session.token}`])
      sent.setHeader('Content-Type', 'application/json')
      sent.end(stringify(MAIN_HEADER))
    })
    expect(status).toBe(400)
  })

  it.each([
    ['another run', { host: 'ci', run: '106', attempt: 1 }],
    ['another try', { host: 'ci', run: '105', attempt: 2 }],
    ['another host', { host: 'loose', run: '105', attempt: 1 }],
  ])('refuses a path of %s than the token names', async (_name, ref) => {
    const { token } = service.session({ kind: 'main', run: '105' })
    expect(seen(await service.send('PUT', service.paths.attempt(ref), token, MAIN_HEADER))).toEqual(SCOPE)
  })

  it('refuses a path of another tenant than the token names', async () => {
    const { token, ref } = service.session({ kind: 'main', run: '107' })
    expect(seen(await service.send('PUT', `/v1/acme-private/runs/ci/${ref.run}/attempts/1`, token, MAIN_HEADER))).toEqual(SCOPE)
  })

  it('refuses a main run whose header names a change request', async () => {
    expect(seen(await service.session({ kind: 'main', run: '108' }).open(CHANGE_HEADER))).toEqual(BINDING)
  })

  it('refuses a main run whose header names another commit than the token carries', async () => {
    expect(seen(await service.session({ kind: 'main', run: '109' }).open({ ...MAIN_HEADER, commit: OTHER_COMMIT }))).toEqual(BINDING)
  })

  it('refuses a change run whose header names no change request', async () => {
    expect(seen(await service.session({ kind: 'change', run: '110' }).open(MAIN_HEADER))).toEqual(BINDING)
  })

  it('refuses a change run whose header names another change request than its ref', async () => {
    const header = { ...CHANGE_HEADER, change: { id: '219', title: 'Another' } }
    expect(seen(await service.session({ kind: 'change', run: '111' }).open(header))).toEqual(BINDING)
  })

  it('refuses a header whose address is not a page of the repository', async () => {
    const header = { ...MAIN_HEADER, url: 'https://elsewhere.example/runs/1' }
    expect(seen(await service.session({ kind: 'main', run: '112' }).open(header))).toEqual(BINDING)
  })

  it('takes a header without an address', async () => {
    expect((await service.session({ kind: 'main', run: '113' }).open({ ...MAIN_HEADER, url: null })).status).toBe(201)
  })

  it('takes a change run whose header names any commit, since its grant binds none', async () => {
    expect((await service.session({ kind: 'change', run: '114' }).open({ ...CHANGE_HEADER, commit: OTHER_COMMIT })).status).toBe(201)
  })

  it('refuses a plan that publishes from a change run', async () => {
    const session = service.session({ kind: 'change', run: '115' })
    await session.open()
    expect(seen(await session.plan(MAIN_PLAN))).toEqual(BINDING)
  })

  it('refuses the graph from a change run', async () => {
    const session = service.session({ kind: 'change', run: '116' })
    await session.open()
    expect(seen(await session.graph(GRAPH))).toEqual(SCOPE)
  })

  it('refuses the graph for an attempt a change run opened', async () => {
    await service.session({ kind: 'change', run: '117' }).open()
    expect(seen(await service.session({ kind: 'main', run: '117' }).graph(GRAPH))).toEqual(BINDING)
  })

  it('answers 409 attempt-differs to a main run writing a run a change run opened', async () => {
    await service.session({ kind: 'change', run: '118' }).open()
    expect(seen(await service.session({ kind: 'main', run: '118', attempt: 2 }).open())).toEqual({
      status: 409,
      body: { schema: 1, code: 'attempt-differs', member: null },
    })
  })

  it('answers 409 attempt-differs to a main run writing an attempt a change run opened', async () => {
    await service.session({ kind: 'change', run: '119' }).open()
    expect(seen(await service.session({ kind: 'main', run: '119' }).open())).toEqual({
      status: 409,
      body: { schema: 1, code: 'attempt-differs', member: null },
    })
  })

  it('records each refusal of a writer in the audit log', async () => {
    await service.session({ kind: 'main', run: '120' }).open(CHANGE_HEADER)
    const { data } = await service.stores.audit.read(TENANT, { limit: 1 })
    expect(data.map(({ action, target, detail, actor }) => ({ action, target, detail, subject: actor?.subject }))).toEqual([
      {
        action: 'attempt.open',
        target: '/v1/acme-app/runs/ci/120/attempts/1',
        detail: { result: 'refused', code: 'binding' },
        subject: 'ci:42:main',
      },
    ])
  })

  it.each([
    ['a run', '/v1/acme-app/runs/ci/a%20run/attempts/1'],
    ['an attempt with a leading zero', '/v1/acme-app/runs/ci/121/attempts/01'],
    ['an attempt of 1000', '/v1/acme-app/runs/ci/121/attempts/1000'],
    ['a host', '/v1/acme-app/runs/c-i/121/attempts/1'],
    ['a tenant', '/v1/Acme/runs/ci/121/attempts/1'],
    ['a leg', '/v1/acme-app/runs/ci/121/attempts/1/legs/Linux'],
  ])('answers 400 to a write whose path names %s outside its shape', async (_name, path) => {
    expect((await service.send('PUT', path, service.session({ kind: 'main', run: '121' }).token, MAIN_HEADER)).status).toBe(400)
  })

  it('answers 400 to the graph without the attempt in its query', async () => {
    const { token } = service.session({ kind: 'main', run: '122' })
    expect((await service.send('PUT', `/v1/${TENANT}/graph?host=ci&run=122`, token, GRAPH)).status).toBe(400)
  })

  describe('with a service key', () => {
    it('opens a change run of its host', async () => {
      expect(seen(await service.session({ kind: 'change', run: '130', host: 'keyed' }).open())).toEqual({
        status: 201,
        body: { schema: 1, applied: true, conflicts: [] },
      })
    })

    it('writes any change request, since a key is bound to none', async () => {
      const header = { ...CHANGE_HEADER, change: { id: '900', title: 'Any' } }
      expect((await service.session({ kind: 'change', run: '131', host: 'keyed' }).open(header)).status).toBe(201)
    })

    it('refuses a run of another host', async () => {
      const answer = await service.send('PUT', service.paths.attempt({ host: 'ci', run: '132', attempt: 1 }), null, CHANGE_HEADER, {
        'X-Api-Key': KEY_SECRET,
      })
      expect(seen(answer)).toEqual(SCOPE)
    })

    it('refuses a main run', async () => {
      expect(seen(await service.session({ kind: 'change', run: '133', host: 'keyed' }).open(MAIN_HEADER))).toEqual(BINDING)
    })

    it('opens a try only directly above one the service holds', async () => {
      expect(seen(await service.session({ kind: 'change', run: '134', host: 'keyed', attempt: 2 }).open())).toEqual(SCOPE)
    })

    it('opens the try above one it holds', async () => {
      await service.session({ kind: 'change', run: '135', host: 'keyed' }).open()
      expect((await service.session({ kind: 'change', run: '135', host: 'keyed', attempt: 2 }).open()).status).toBe(201)
    })

    it('writes the plan of its run', async () => {
      const session = service.session({ kind: 'change', run: '136', host: 'keyed' })
      await session.open()
      expect((await session.plan(PLAN)).body).toEqual({ schema: 1, applied: true, conflicts: [] })
    })
  })

  describe('with a token of an issuer that does not number its tries', () => {
    it('opens the first try', async () => {
      expect((await service.session({ kind: 'main', run: '140', host: 'loose' }).open()).status).toBe(201)
    })

    it('refuses a try above any the service holds', async () => {
      expect(seen(await service.session({ kind: 'main', run: '141', host: 'loose', attempt: 2 }).open())).toEqual(SCOPE)
    })

    it('opens the try directly above one the service holds', async () => {
      await service.session({ kind: 'main', run: '142', host: 'loose' }).open()
      expect((await service.session({ kind: 'main', run: '142', host: 'loose', attempt: 2 }).open()).status).toBe(201)
    })

    it('opens again a try it holds, above the first', async () => {
      await service.session({ kind: 'main', run: '143', host: 'loose' }).open()
      await service.session({ kind: 'main', run: '143', host: 'loose', attempt: 2 }).open()
      expect((await service.session({ kind: 'main', run: '143', host: 'loose', attempt: 2 }).open()).status).toBe(200)
    })
  })
})
