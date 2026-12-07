import type { Answer, Running } from '../__test-utils__/run'
import { after, before } from 'node:test'
import { promiseAll } from '@hyperfrontend/immutable-api-utils/built-in-copy/promise'
import { describe, expect, it } from '@hyperfrontend/testing'
import { COMMIT, MAIN_PLAN, NOW, PLAN } from '../__test-utils__/documents'
import { runRunState, TENANT } from '../__test-utils__/run'

/**
 * Keeps what a spec compares of an answer.
 *
 * @param answer - What the service answered.
 * @returns Its status and its body.
 */
function seen(answer: Answer): Pick<Answer, 'status' | 'body'> {
  return { status: answer.status, body: answer.body }
}

/** What a write that changed something is answered. */
const APPLIED = { status: 200, body: { schema: 1, applied: true, conflicts: [] } }

/** What a write that changed nothing is answered. */
const UNCHANGED = { status: 200, body: { schema: 1, applied: false, conflicts: [] } }

describe('writing a plan (W2)', () => {
  let service: Running

  before(async () => {
    service = await runRunState()
  })

  after(async () => {
    await service.stop()
  })

  it('answers 409 attempt-unknown before the attempt is opened', async () => {
    expect(seen(await service.session({ kind: 'main', run: '300' }).plan())).toEqual({
      status: 409,
      body: { schema: 1, code: 'attempt-unknown', member: null },
    })
  })

  it('stores the plan', async () => {
    const session = service.session({ kind: 'main', run: '301' })
    await session.open()
    expect(seen(await session.plan())).toEqual(APPLIED)
  })

  it('changes nothing when the same plan is sent again', async () => {
    const session = service.session({ kind: 'main', run: '302' })
    await session.open()
    await session.plan()
    expect(seen(await session.plan())).toEqual(UNCHANGED)
  })

  it('takes a plan that differs only in members the contract does not name as the same plan', async () => {
    const session = service.session({ kind: 'main', run: '303' })
    await session.open()
    await session.plan()
    expect(seen(await session.plan({ ...MAIN_PLAN, command: 'npm test' } as typeof MAIN_PLAN))).toEqual(UNCHANGED)
  })

  it('answers 409 plan-differs to another plan', async () => {
    const session = service.session({ kind: 'main', run: '304' })
    await session.open()
    await session.plan()
    expect(seen(await session.plan({ ...MAIN_PLAN, mode: 'all' }))).toEqual({
      status: 409,
      body: { schema: 1, code: 'plan-differs', member: null },
    })
  })

  it('answers the plan as it was stored', async () => {
    const session = service.session({ kind: 'main', run: '305' })
    await session.open()
    await session.plan({ ...MAIN_PLAN, command: 'npm test' } as typeof MAIN_PLAN)
    expect((await service.send('GET', service.paths.plan(session.ref))).body).toEqual(MAIN_PLAN)
  })

  it('refuses a plan that fails its check, naming the member', async () => {
    const session = service.session({ kind: 'main', run: '306' })
    await session.open()
    expect(seen(await session.plan({ ...MAIN_PLAN, legs: ['Linux'] }))).toEqual({
      status: 422,
      body: { schema: 1, code: 'invalid', member: 'legs[0]' },
    })
  })

  it('marks an attempt that ended without a plan as contradicted by a plan that arrives after', async () => {
    const session = service.session({ kind: 'main', run: '307' })
    await session.open()
    await session.end()
    const answer = await session.plan()
    const read = await service.send('GET', service.paths.attempt(session.ref))
    expect({ answer: seen(answer), conflict: (read.body as { conflict: boolean }).conflict }).toEqual({
      answer: { status: 200, body: { schema: 1, applied: false, conflicts: ['attempt'] } },
      conflict: true,
    })
  })

  it('keeps a note of the plan that arrived after the end, not the plan', async () => {
    const session = service.session({ kind: 'main', run: '320' })
    await session.open()
    await session.end()
    await session.plan()
    const stored = await service.stores.metadata.get(TENANT, 'attempts', 'ci/320/1')
    expect((stored?.value as { contradiction: unknown }).contradiction).toEqual({
      write: 'plan',
      report: { digest: expect.stringMatching(/^[0-9a-f]{64}$/) },
    })
  })

  it('changes nothing when the plan an ended attempt holds is sent again', async () => {
    const session = service.session({ kind: 'main', run: '308' })
    await session.open()
    await session.plan()
    await session.end()
    expect(seen(await session.plan())).toEqual(UNCHANGED)
  })

  it('counts the commit of a main run whose plan publishes as planned', async () => {
    const session = service.session({ kind: 'main', run: '309' })
    await session.open()
    await session.plan()
    expect((await service.send('GET', `/v1/${TENANT}/planned?commit=${COMMIT}`)).body).toEqual({ schema: 1, planned: [COMMIT] })
  })
})

describe('the planned commits', () => {
  let service: Running

  before(async () => {
    service = await runRunState()
  })

  after(async () => {
    await service.stop()
  })

  it('never counts a plan that does not publish', async () => {
    const main = service.session({ kind: 'main', run: '310' })
    await main.open()
    await main.plan(PLAN)
    const change = service.session({ kind: 'change', run: '311' })
    await change.open()
    await change.plan(PLAN)
    expect((await service.send('GET', `/v1/${TENANT}/planned?commit=${COMMIT}`)).body).toEqual({ schema: 1, planned: [] })
  })

  it('points a commit at the newest run that planned it, whichever plan arrives last', async () => {
    const older = service.session({ kind: 'main', run: '312' })
    await older.open()
    service.clock.now = NOW + 1000
    const newer = service.session({ kind: 'main', run: '313' })
    await newer.open()
    await newer.plan()
    await older.plan()
    const pointers = await promiseAll(
      [COMMIT, 'newest'].map(async (id) => (await service.stores.metadata.get(TENANT, 'planned', id))?.value)
    )
    expect(pointers).toEqual([
      { host: 'ci', run: '313', attempt: 1, runReceivedAt: NOW + 1000 },
      { host: 'ci', run: '313', attempt: 1, runReceivedAt: NOW + 1000 },
    ])
  })
})
