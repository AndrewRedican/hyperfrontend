import type { AuditActor, AuditEntry, AuditLog } from '../contract'
import type { ConformanceApi, Harness, Opened } from './conformance-api'
import { fromEntries, isFrozen, keys } from '@hyperfrontend/immutable-api-utils/built-in-copy/object'
import { withStore } from './conformance-api'
import { codeOf, SAMPLE_ACTOR } from './harness'

/** One case of the run, given a log of its own. */
type Case = (opened: Opened<AuditLog>) => Promise<void>

const INVALID = 'store-argument-invalid'

// note: The same subject as the sample actor, vouched for by another issuer.
const OTHER_ISSUER: AuditActor = { ...SAMPLE_ACTOR, issuer: 'https://other.example' }

// note: Seventeen members, one more than a detail may hold.
const SEVENTEEN_DETAILS = fromEntries('abcdefghijklmnopq'.split('').map((name) => [name, 1]))

const BAD_ENTRIES: readonly (readonly [string, unknown])[] = [
  ['a bad action', { action: 'Release Put', actor: null }],
  ['an issuer with a space', { action: 'push', actor: { ...SAMPLE_ACTOR, issuer: 'id example' } }],
  [
    'a via of 65 characters',
    { action: 'push', actor: { ...SAMPLE_ACTOR, credential: { ...SAMPLE_ACTOR.credential, via: 'v'.repeat(65) } } },
  ],
  ['17 details', { action: 'push', actor: null, detail: SEVENTEEN_DETAILS }],
  ['a detail value of 257 units', { action: 'push', actor: null, detail: { note: 'n'.repeat(257) } }],
  ['a nested detail', { action: 'push', actor: null, detail: { nested: { deeper: 1 } } }],
]

/**
 * Appends the four records the filter cases read: two actions, two targets and two actors.
 *
 * @param log - The log under test.
 */
async function appendMixed(log: AuditLog): Promise<void> {
  await log.append('acme', { action: 'release.put', actor: SAMPLE_ACTOR, target: 'clock' })
  await log.append('acme', { action: 'push', actor: OTHER_ISSUER, target: 'clock' })
  await log.append('acme', { action: 'release.put', actor: null, target: 'koi' })
  await log.append('acme', { action: 'push', actor: SAMPLE_ACTOR, target: 'koi' })
}

/**
 * Registers the cases of the filters, of what a record keeps and of refused arguments, A-20 to A-37, inside the group `auditConformance` opens.
 *
 * @param api - The test functions of whoever runs it.
 * @param harness - The implementation under test.
 *
 * @example Registering them inside a run's group
 * ```typescript
 * api.describe(`AuditLog (${harness.label})`, () => {
 *   auditFilterCases(api, harness)
 * })
 * ```
 */
export function auditFilterCases(api: ConformanceApi, harness: Harness<AuditLog>): void {
  const { unitMs: unit } = harness
  const run = (name: string, body: Case): void => api.it(name, () => withStore(harness, body))
  const ids = async (log: AuditLog, query: Parameters<AuditLog['read']>[1]): Promise<string[]> =>
    (await log.read('acme', query)).data.map((record) => record.id)

  run('A-20 the action filter returns only its matches', async ({ store }) => {
    await appendMixed(store)
    api.expect(await ids(store, { action: 'release.put' })).toEqual(['3', '1'])
  })
  run('A-21 the target filter returns only its matches', async ({ store }) => {
    await appendMixed(store)
    api.expect(await ids(store, { target: 'koi' })).toEqual(['4', '3'])
  })
  run('A-22 the actor filter returns only its matches', async ({ store }) => {
    await appendMixed(store)
    api.expect(await ids(store, { actor: { issuer: SAMPLE_ACTOR.issuer, subject: SAMPLE_ACTOR.subject } })).toEqual(['4', '1'])
  })
  run('A-23 the actor filter does not match the same subject at another issuer', async ({ store }) => {
    await appendMixed(store)
    api.expect(await ids(store, { actor: { issuer: OTHER_ISSUER.issuer, subject: SAMPLE_ACTOR.subject } })).toEqual(['2'])
  })
  run('A-24 from includes its instant', async ({ store, pass }) => {
    await store.append('acme', { action: 'push', actor: null })
    await pass(10 * unit)
    const second = await store.append('acme', { action: 'push', actor: null })
    await pass(10 * unit)
    await store.append('acme', { action: 'push', actor: null })
    api.expect(await ids(store, { from: second.createdAt })).toEqual(['3', '2'])
  })
  run('A-25 to excludes its own instant', async ({ store, pass }) => {
    await store.append('acme', { action: 'push', actor: null })
    await pass(10 * unit)
    const second = await store.append('acme', { action: 'push', actor: null })
    await pass(10 * unit)
    await store.append('acme', { action: 'push', actor: null })
    api.expect(await ids(store, { to: second.createdAt })).toEqual(['1'])
  })
  run('A-26 two filters and a cursor combine', async ({ store }) => {
    await appendMixed(store)
    await appendMixed(store)
    api.expect(await ids(store, { action: 'push', target: 'koi', after: '8' })).toEqual(['4'])
  })
  run('A-27 an actor passed with further members and a via is read back as exactly the six values', async ({ store }) => {
    const passed = {
      ...SAMPLE_ACTOR,
      roles: ['admin'],
      credential: { ...SAMPLE_ACTOR.credential, scopes: ['write'], via: 'gateway-1' },
    }
    await store.append('acme', { action: 'push', actor: passed })
    api.expect((await store.read('acme')).data[0].actor).toEqual({
      issuer: SAMPLE_ACTOR.issuer,
      subject: SAMPLE_ACTOR.subject,
      tenant: SAMPLE_ACTOR.tenant,
      credential: { kind: SAMPLE_ACTOR.credential.kind, id: SAMPLE_ACTOR.credential.id, via: 'gateway-1' },
    })
  })
  run('A-27 the members a record drops are gone, not undefined', async ({ store }) => {
    const passed = { ...SAMPLE_ACTOR, roles: ['admin'], credential: { ...SAMPLE_ACTOR.credential, scopes: ['write'] } }
    await store.append('acme', { action: 'push', actor: passed })
    const actor = (await store.read('acme')).data[0].actor
    api.expect(actor === null ? null : [keys(actor).sort(), keys(actor.credential).sort()]).toEqual([
      ['credential', 'issuer', 'subject', 'tenant'],
      ['id', 'kind', 'via'],
    ])
  })
  run('A-27b an actor passed without via is read back with via: null', async ({ store }) => {
    await store.append('acme', { action: 'push', actor: SAMPLE_ACTOR })
    api.expect((await store.read('acme')).data[0].actor?.credential.via).toEqual(null)
  })
  run('A-28 actor: null is read back as null', async ({ store }) => {
    await store.append('acme', { action: 'push', actor: null })
    api.expect((await store.read('acme')).data[0].actor).toEqual(null)
  })
  run('A-29 an omitted target is read back as null', async ({ store }) => {
    await store.append('acme', { action: 'push', actor: null })
    api.expect((await store.read('acme')).data[0].target).toEqual(null)
  })
  run('A-30 a detail with a non-ASCII string and a lone surrogate is read back equal', async ({ store }) => {
    const detail = { note: 'déjà vu \u{1F41F}', broken: 'half \uD83D', count: 3, sent: true }
    await store.append('acme', { action: 'push', actor: null, detail })
    api.expect((await store.read('acme')).data[0].detail).toEqual(detail)
  })
  run('A-31 changing the entry after append does not change the record', async ({ store }) => {
    const entry = { action: 'push', actor: { ...SAMPLE_ACTOR, credential: { ...SAMPLE_ACTOR.credential } }, detail: { count: 1 } }
    await store.append('acme', entry)
    entry.actor.subject = 'someone-else'
    entry.actor.credential.id = 'other-id'
    entry.detail.count = 2
    const record = (await store.read('acme')).data[0]
    api.expect({ subject: record.actor?.subject, id: record.actor?.credential.id, detail: record.detail }).toEqual({
      subject: SAMPLE_ACTOR.subject,
      id: SAMPLE_ACTOR.credential.id,
      detail: { count: 1 },
    })
  })
  for (const [name, entry] of BAD_ENTRIES) {
    run(`A-32 ${name} is store-argument-invalid`, async ({ store }) => {
      api.expect(await codeOf(store.append('acme', entry as AuditEntry))).toEqual(INVALID)
    })
  }
  for (const limit of [0, 201, 1.5]) {
    run(`A-33 a limit of ${limit} is store-argument-invalid`, async ({ store }) => {
      api.expect(await codeOf(store.read('acme', { limit }))).toEqual(INVALID)
    })
  }
  if (harness.exact) {
    run('A-34 a record appended after the clock was set back is still read first', async ({ store, pass }) => {
      await store.append('acme', { action: 'push', actor: null, target: 'before' })
      await pass(-60000)
      await store.append('acme', { action: 'push', actor: null, target: 'after' })
      api.expect((await store.read('acme')).data.map((record) => record.target)).toEqual(['after', 'before'])
    })
  }
  run('A-35 records and pages are frozen', async ({ store }) => {
    await store.append('acme', { action: 'push', actor: SAMPLE_ACTOR, detail: { count: 1 } })
    const page = await store.read('acme')
    const [record] = page.data
    api
      .expect({
        page: isFrozen(page),
        data: isFrozen(page.data),
        record: isFrozen(record),
        actor: isFrozen(record.actor),
        credential: isFrozen(record.actor?.credential),
        detail: isFrozen(record.detail),
      })
      .toEqual({ page: true, data: true, record: true, actor: true, credential: true, detail: true })
  })
  run('A-36 from at or above to reads an empty page without cursors', async ({ store }) => {
    const record = await store.append('acme', { action: 'push', actor: null })
    const page = await store.read('acme', { from: record.createdAt, to: record.createdAt })
    api.expect({ records: page.data.length, members: keys(page) }).toEqual({ records: 0, members: ['data'] })
  })
  run('A-37 an actor whose tenant holds | is accepted and read back', async ({ store }) => {
    await store.append('acme', { action: 'push', actor: { ...SAMPLE_ACTOR, tenant: 'acme|eu' } })
    api.expect((await store.read('acme')).data[0].actor?.tenant).toEqual('acme|eu')
  })
}
