import type { Answer, Running } from '../__test-utils__/run'
import type { Writer } from '../identity/trust'
import type { StateStore } from '../state/store'
import { after, before } from 'node:test'
import { promiseAll, promiseResolve } from '@hyperfrontend/immutable-api-utils/built-in-copy/promise'
import { memoryMetadataStore } from '@hyperfrontend/server/store'
import { describe, expect, it } from '@hyperfrontend/testing'
import { CHANGE_HEADER, COMMIT, MAIN_HEADER, NOW, OTHER_COMMIT, RUN_PAGES } from '../__test-utils__/documents'
import { runRunState, TENANT } from '../__test-utils__/run'
import { stateStore } from '../state/store'
import { openAttempt } from './attempt'

/** A writer of the main runs of the specs' repository, for the run 1 at its first try. */
const WRITER: Writer = {
  place: { tenant: TENANT, host: 'ci', runPagePrefix: RUN_PAGES, phases: ['plan'], numbered: true },
  kind: 'main',
  run: '1',
  attempt: 1,
  change: null,
  commit: COMMIT,
}

/**
 * Keeps what a spec compares of an answer.
 *
 * @param answer - What the service answered.
 * @returns Its status and its body.
 */
function seen(answer: Answer): Pick<Answer, 'status' | 'body'> {
  return { status: answer.status, body: answer.body }
}

/** What a write that names another run than the attempt it finds is answered. */
const DIFFERS = { status: 409, body: { schema: 1, code: 'attempt-differs', member: null } }

describe('opening an attempt (W1)', () => {
  let service: Running

  before(async () => {
    service = await runRunState()
  })

  after(async () => {
    await service.stop()
  })

  it('answers 201 to the write that creates the attempt', async () => {
    expect(seen(await service.session({ kind: 'main', run: '200' }).open())).toEqual({
      status: 201,
      body: { schema: 1, applied: true, conflicts: [] },
    })
  })

  it('answers 200 and changes nothing when the same header is sent again', async () => {
    const session = service.session({ kind: 'main', run: '201' })
    await session.open()
    expect(seen(await session.open())).toEqual({ status: 200, body: { schema: 1, applied: false, conflicts: [] } })
  })

  it('keeps what the first writer said of everything but which run it is', async () => {
    const session = service.session({ kind: 'main', run: '202' })
    await session.open()
    const later = { ...MAIN_HEADER, title: 'Another title', actor: 'someone', startedAt: NOW + 1000, sequence: 9, merges: null, url: null }
    const answer = await session.open(later)
    const read = await service.send('GET', service.paths.attempt(session.ref))
    expect({ answer: answer.body, header: (read.body as { header: unknown }).header }).toEqual({
      answer: { schema: 1, applied: false, conflicts: [] },
      header: MAIN_HEADER,
    })
  })

  it.each([
    ['another commit', '203a', { ...CHANGE_HEADER, commit: OTHER_COMMIT }],
    ['another ref', '203b', { ...CHANGE_HEADER, ref: 'refs/pull/218/merge' }],
    ['another trigger', '203c', { ...CHANGE_HEADER, trigger: 'manual' as const }],
  ])('answers 409 attempt-differs to a header that names %s', async (_name, run, header) => {
    const session = service.session({ kind: 'change', run })
    await session.open()
    expect(seen(await session.open(header))).toEqual(DIFFERS)
  })

  it('answers 409 attempt-differs to a header that names another change request', async () => {
    const session = service.session({ kind: 'change', run: '204', host: 'keyed' })
    await session.open()
    expect(seen(await session.open({ ...CHANGE_HEADER, change: { id: '219', title: 'Another' } }))).toEqual(DIFFERS)
  })

  it('opens attempts out of order and lists them lowest first', async () => {
    await service.session({ kind: 'main', run: '205', attempt: 3 }).open()
    await service.session({ kind: 'main', run: '205', attempt: 1 }).open()
    const read = await service.send('GET', '/v1/acme-app/runs/ci/205')
    expect((read.body as { attempts: { attempt: number }[] }).attempts.map(({ attempt }) => attempt)).toEqual([1, 3])
  })

  it('creates an attempt once when two writes of it race', async () => {
    const [one, two] = [service.session({ kind: 'main', run: '206' }), service.session({ kind: 'main', run: '206' })]
    const answers = await promiseAll([one.open(), two.open()])
    expect(answers.map(({ status }) => status).sort()).toEqual([200, 201])
  })

  it('stores only the members the contract names', async () => {
    const session = service.session({ kind: 'main', run: '207' })
    await session.open({ ...MAIN_HEADER, note: 'kept nowhere', change: null } as typeof MAIN_HEADER)
    const read = await service.send('GET', service.paths.attempt(session.ref))
    expect((read.body as { header: unknown }).header).toEqual(MAIN_HEADER)
  })

  it.each([
    [
      'a commit outside its shape',
      { ...MAIN_HEADER, commit: 'main' },
      { status: 422, body: { schema: 1, code: 'invalid', member: 'commit' } },
    ],
    [
      'a schema it does not know',
      { ...MAIN_HEADER, schema: 2 },
      { status: 422, body: { schema: 1, code: 'schema-unknown', member: 'schema' } },
    ],
    ['no object', [MAIN_HEADER], { status: 422, body: { schema: 1, code: 'invalid', member: '' } }],
    [
      'a start more than five minutes ahead',
      { ...MAIN_HEADER, startedAt: NOW + 300001 },
      { status: 422, body: { schema: 1, code: 'invalid', member: 'startedAt' } },
    ],
    [
      'a start more than a day back',
      { ...MAIN_HEADER, startedAt: NOW - 86400001 },
      { status: 422, body: { schema: 1, code: 'invalid', member: 'startedAt' } },
    ],
  ])('refuses a header with %s', async (_name, header, refusal) => {
    expect(seen(await service.session({ kind: 'main', run: '208' }).open(header as typeof MAIN_HEADER))).toEqual(refusal)
  })
})

describe('openAttempt', () => {
  it('compares with the attempt another write stored first between its read and its own write', async () => {
    const base = stateStore(memoryMetadataStore(), TENANT)
    const ref = { host: 'ci', run: '1', attempt: 1 }
    const call = { state: base, writer: WRITER, ref, now: NOW, body: MAIN_HEADER, bytes: 512, part: '', annotate: () => undefined }
    await openAttempt(call)
    let hidden = true
    const late: StateStore = {
      ...base,
      read: (collection, id) => {
        const blind = hidden && collection === 'attempts'
        hidden = false
        return blind ? promiseResolve(null) : base.read(collection, id)
      },
    }
    expect(await openAttempt({ ...call, state: late })).toEqual({ status: 200, applied: false, conflicts: [] })
  })
})
