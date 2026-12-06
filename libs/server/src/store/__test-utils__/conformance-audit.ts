import type { AuditLog, AuditPage } from '../contract'
import type { ConformanceApi, Harness, Opened } from './conformance-api'
import { isInteger } from '@hyperfrontend/immutable-api-utils/built-in-copy/number'
import { keys } from '@hyperfrontend/immutable-api-utils/built-in-copy/object'
import { withStore } from './conformance-api'
import { auditFilterCases } from './conformance-audit-filters'
import { auditMemberCases } from './conformance-members'
import { codeOf, SAMPLE_ACTOR } from './harness'

/** One case of the run, given a log of its own. */
type Case = (opened: Opened<AuditLog>) => Promise<void>

/**
 * Appends records whose targets count up from 1.
 *
 * @param log - The log under test.
 * @param tenant - The tenant to append for.
 * @param count - How many records to append.
 */
async function appendMany(log: AuditLog, tenant: string, count: number): Promise<void> {
  for (let place = 1; place <= count; place += 1) {
    await log.append(tenant, { action: 'release.put', actor: null, target: `r-${place}` })
  }
}

/**
 * Lists the ids of a page.
 *
 * @param page - A page a read returned.
 * @returns The ids in the order of the page.
 */
function idsOf(page: AuditPage): string[] {
  return page.data.map((record) => record.id)
}

/**
 * Lists the ids from one place to another, both included, as a page newest first gives them.
 *
 * @param newest - The highest id.
 * @param oldest - The lowest id.
 * @returns The ids in descending order.
 */
function idsDown(newest: number, oldest: number): string[] {
  const ids: string[] = []
  for (let place = newest; place >= oldest; place -= 1) {
    ids.push(`${place}`)
  }
  return ids
}

/**
 * Walks a log down from its newest record by the `after` cursor of each page.
 *
 * @param log - The log under test.
 * @param tenant - The tenant to read.
 * @param limit - The size of a page.
 * @param between - Runs after the first page, for a case that writes while it walks.
 * @returns The ids visited, in order.
 */
async function walkDown(
  log: AuditLog,
  tenant: string,
  limit: number,
  between: () => Promise<void> = async () => undefined
): Promise<string[]> {
  const first = await log.read(tenant, { limit })
  await between()
  const visited = idsOf(first)
  for (let cursor = first.after; cursor !== undefined; ) {
    const page: AuditPage = await log.read(tenant, { limit, after: cursor })
    visited.push(...idsOf(page))
    cursor = page.after
  }
  return visited
}

/**
 * Registers the cases of appending and of the two cursors: A-1 to A-19.
 *
 * @param api - The test functions of whoever runs it.
 * @param harness - The implementation under test.
 */
function cursorCases(api: ConformanceApi, harness: Harness<AuditLog>): void {
  const run = (name: string, body: Case): void => api.it(name, () => withStore(harness, body))

  run('A-1 append resolves with the record: its action, actor, target and detail', async ({ store }) => {
    const record = await store.append('acme', { action: 'release.put', actor: SAMPLE_ACTOR, target: 'clock@1.4.0', detail: { files: 12 } })
    api
      .expect({ action: record.action, actor: record.actor, target: record.target, detail: record.detail, tenant: record.tenant })
      .toEqual({
        action: 'release.put',
        actor: { ...SAMPLE_ACTOR, credential: { ...SAMPLE_ACTOR.credential, via: null } },
        target: 'clock@1.4.0',
        detail: { files: 12 },
        tenant: 'acme',
      })
  })
  if (harness.exact) {
    run('A-2 createdAt is the clock at the append', async ({ store, pass }) => {
      const first = await store.append('acme', { action: 'push', actor: null })
      await pass(7)
      const second = await store.append('acme', { action: 'push', actor: null })
      api.expect(second.createdAt - first.createdAt).toEqual(7)
    })
  } else {
    run('A-2r createdAt is a positive integer not earlier than that of the record appended before', async ({ store }) => {
      const first = await store.append('acme', { action: 'push', actor: null })
      const second = await store.append('acme', { action: 'push', actor: null })
      api.expect(isInteger(second.createdAt) && second.createdAt > 0 && second.createdAt >= first.createdAt).toEqual(true)
    })
  }
  run('A-3 the ids of one tenant are 1, 2, 3 whatever another tenant appends between them', async ({ store }) => {
    const ids: string[] = []
    for (const tenant of ['acme', 'globex', 'acme', 'globex', 'globex', 'acme']) {
      const record = await store.append(tenant, { action: 'push', actor: null })
      ids.push(`${tenant}:${record.id}`)
    }
    api.expect(ids).toEqual(['acme:1', 'globex:1', 'acme:2', 'globex:2', 'globex:3', 'acme:3'])
  })
  run('A-4 a read with no cursor is newest first', async ({ store }) => {
    await appendMany(store, 'acme', 3)
    api.expect((await store.read('acme')).data.map((record) => record.target)).toEqual(['r-3', 'r-2', 'r-1'])
  })
  run('A-5 the default limit is 50', async ({ store }) => {
    await appendMany(store, 'acme', 60)
    api.expect(idsOf(await store.read('acme'))).toEqual(idsDown(60, 11))
  })
  run('A-6 a given limit is kept', async ({ store }) => {
    await appendMany(store, 'acme', 10)
    api.expect(idsOf(await store.read('acme', { limit: 4 }))).toEqual(['10', '9', '8', '7'])
  })
  run('A-7 after is present when an older record matches and absent on the last page', async ({ store }) => {
    await appendMany(store, 'acme', 5)
    const first = await store.read('acme', { limit: 3 })
    const last = await store.read('acme', { limit: 3, after: first.after })
    api.expect({ first: first.after, last: last.after, records: idsOf(last) }).toEqual({ first: '3', last: undefined, records: ['2', '1'] })
  })
  run('A-8 walking 120 records by after, 50 at a time, visits each once', async ({ store }) => {
    await appendMany(store, 'acme', 120)
    api.expect(await walkDown(store, 'acme', 50)).toEqual(idsDown(120, 1))
  })
  run('A-9 before is present on a page with a record', async ({ store }) => {
    await appendMany(store, 'acme', 3)
    api.expect((await store.read('acme', { limit: 2 })).before).toEqual('3')
  })
  run('A-10 a read with the before of the newest page is an empty page without cursors', async ({ store }) => {
    await appendMany(store, 'acme', 3)
    const page = await store.read('acme', { before: (await store.read('acme')).before })
    api.expect({ records: page.data.length, members: keys(page) }).toEqual({ records: 0, members: ['data'] })
  })
  run('A-11 after three appends, the same read returns the three, newest first', async ({ store }) => {
    await appendMany(store, 'acme', 3)
    const { before } = await store.read('acme')
    await appendMany(store, 'acme', 3)
    api.expect(idsOf(await store.read('acme', { before }))).toEqual(['6', '5', '4'])
  })
  run('A-12 with 120 records newer than a cursor, before returns the 50 nearest to it', async ({ store }) => {
    await appendMany(store, 'acme', 125)
    api.expect(idsOf(await store.read('acme', { before: '5' }))).toEqual(idsDown(55, 6))
  })
  run('a page read by before names after when an older record matches, and before as any page does', async ({ store }) => {
    await appendMany(store, 'acme', 10)
    const page = await store.read('acme', { before: '5', limit: 2 })
    api.expect({ ids: idsOf(page), after: page.after, before: page.before }).toEqual({ ids: ['7', '6'], after: '6', before: '7' })
  })
  run('A-13 walking upwards by before visits each record once', async ({ store }) => {
    await appendMany(store, 'acme', 125)
    const visited: string[] = []
    for (let cursor: string | undefined = '5'; cursor !== undefined; ) {
      const page: AuditPage = await store.read('acme', { before: cursor })
      visited.unshift(...idsOf(page))
      cursor = page.before
    }
    api.expect(visited).toEqual(idsDown(125, 6))
  })
  run('A-14 records appended between two pages of an after walk neither repeat nor shift a record', async ({ store }) => {
    await appendMany(store, 'acme', 10)
    api.expect(await walkDown(store, 'acme', 4, () => appendMany(store, 'acme', 3))).toEqual(idsDown(10, 1))
  })
  run('A-15 the id of a record used as after reads the records older than it', async ({ store }) => {
    await appendMany(store, 'acme', 5)
    const third = (await store.read('acme')).data[2]
    api.expect(idsOf(await store.read('acme', { after: third.id }))).toEqual(['2', '1'])
  })
  run('A-16 after with before is store-argument-invalid', async ({ store }) => {
    await appendMany(store, 'acme', 3)
    api.expect(await codeOf(store.read('acme', { after: '3', before: '1' }))).toEqual('store-argument-invalid')
  })
  for (const cursor of ['', '0', '-1', '1.5', 'abc', '1234567890123456']) {
    run(`A-17 the cursor "${cursor}" is store-cursor-invalid`, async ({ store }) => {
      api
        .expect([await codeOf(store.read('acme', { after: cursor })), await codeOf(store.read('acme', { before: cursor }))])
        .toEqual(['store-cursor-invalid', 'store-cursor-invalid'])
    })
  }
  run('A-18 a cursor past the newest record reads as no cursor does', async ({ store }) => {
    await appendMany(store, 'acme', 3)
    const page = await store.read('acme', { after: '999999999999999' })
    api.expect({ records: idsOf(page), newer: idsOf(await store.read('acme', { before: '999999999999999' })) }).toEqual({
      records: ['3', '2', '1'],
      newer: [],
    })
  })
  run('A-19 a record of one tenant is never in the read of another', async ({ store }) => {
    await store.append('acme', { action: 'push', actor: null, target: 'of-acme' })
    await store.append('globex', { action: 'push', actor: null, target: 'of-globex' })
    api
      .expect([(await store.read('acme')).data.map((record) => record.target), (await store.read('initech')).data.length])
      .toEqual([['of-acme'], 0])
  })
}

/**
 * Registers the conformance run of an audit log: one group named `AuditLog (<label>)` and one case per behaviour the interface promises.
 * It imports no test runner and never touches a clock, so an adapter in another repository runs it as a built-in does.
 *
 * @param api - The test functions of whoever runs it.
 * @param harness - The implementation under test.
 *
 * @example Running it against a built-in from a spec file
 * ```typescript
 * import { describe, expect, it } from '@hyperfrontend/testing'
 *
 * auditConformance({ describe, it, expect }, harness)
 * ```
 */
export function auditConformance(api: ConformanceApi, harness: Harness<AuditLog>): void {
  api.describe(`AuditLog (${harness.label})`, () => {
    cursorCases(api, harness)
    auditFilterCases(api, harness)
    auditMemberCases(api, harness)
  })
}
