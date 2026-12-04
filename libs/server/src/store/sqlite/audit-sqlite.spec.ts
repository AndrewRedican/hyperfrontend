import type { AuditQuery } from '../contract'
import { describe, expect, it } from '@hyperfrontend/testing'
import { useTempDir } from '@hyperfrontend/testing/fs'
import { auditConformance } from '../__test-utils__/conformance-audit'
import { codeOf, SAMPLE_ACTOR } from '../__test-utils__/harness'
import { auditReading } from '../audit-entry'
import { engine, openTempStores, sqliteAuditHarness, withHandle } from './__test-utils__/temp-stores'
import { auditIndex, auditOlderStatement, auditPageStatement } from './audit-sqlite'

const directory = useTempDir({ prefix: 'hf-sqlite-audit-' })

const ACTOR_FILTER = { issuer: SAMPLE_ACTOR.issuer, subject: SAMPLE_ACTOR.subject }

/**
 * Asks the engine how it would run the statement of a read, on a file of the stores.
 *
 * @param query - The query of the read.
 * @param statement - Which statement of the read to explain: the page's, or the probe for an older record.
 * @returns The plan, one line per step.
 */
const planOf = async (query: AuditQuery, statement: 'page' | 'older' = 'page'): Promise<string[]> => {
  const { stores, path } = openTempStores(directory.path)
  await stores.audit.append('acme', { action: 'push', actor: SAMPLE_ACTOR, target: 'clock' })
  const reading = auditReading(query)
  const { sql, parameters } = statement === 'page' ? auditPageStatement('acme', reading) : auditOlderStatement('acme', reading, 2)
  const plan = withHandle(path, (handle) => handle.prepare(`EXPLAIN QUERY PLAN ${sql}`).all(...parameters))
  await stores.close()
  return plan.map((step) => `${step['detail']}`)
}

describe('the SQLite audit log', () => {
  it('runs on a Node.js that provides node:sqlite', () => {
    expect(engine()).toBeDefined()
  })

  it('SQ-8 keeps its records across a reopen, and goes on counting where the tenant stopped', async () => {
    const first = openTempStores(directory.path)
    await first.stores.audit.append('acme', { action: 'push', actor: SAMPLE_ACTOR, target: 'clock', detail: { refs: 2 } })
    await first.stores.audit.append('globex', { action: 'push', actor: null })
    await first.stores.close()
    const { stores } = openTempStores(directory.path)
    const appended = await stores.audit.append('acme', { action: 'release.put', actor: null })
    const page = await stores.audit.read('acme')
    await stores.close()
    expect({ appended: appended.id, read: page.data }).toEqual({
      appended: '2',
      read: [
        { id: '2', tenant: 'acme', createdAt: 1700000000000, action: 'release.put', actor: null, target: null, detail: {} },
        {
          id: '1',
          tenant: 'acme',
          createdAt: 1700000000000,
          action: 'push',
          actor: { ...SAMPLE_ACTOR, credential: { kind: 'session', id: 'sid-7', via: null } },
          target: 'clock',
          detail: { refs: 2 },
        },
      ],
    })
  })

  it('SQ-8 reads a record through a cursor that was taken before the reopen', async () => {
    const first = openTempStores(directory.path)
    for (const target of ['one', 'two', 'three']) {
      await first.stores.audit.append('acme', { action: 'push', actor: null, target })
    }
    const cursor = (await first.stores.audit.read('acme', { limit: 1 })).after
    await first.stores.close()
    const { stores } = openTempStores(directory.path)
    const page = await stores.audit.read('acme', { after: cursor })
    await stores.close()
    expect(page.data.map((record) => record.target)).toEqual(['two', 'one'])
  })

  it('keeps the counter of a tenant in the file, one row per tenant', async () => {
    const { stores, path } = openTempStores(directory.path)
    await stores.audit.append('acme', { action: 'push', actor: null })
    await stores.audit.append('acme', { action: 'push', actor: null })
    await stores.audit.append('globex', { action: 'push', actor: null })
    const counters = withHandle(path, (handle) => handle.prepare('SELECT tenant, name, value FROM counters ORDER BY tenant').all())
    await stores.close()
    expect(counters).toEqual([
      { tenant: 'acme', name: 'audit', value: 2 },
      { tenant: 'globex', name: 'audit', value: 1 },
    ])
  })

  it('SQ-39 rejects the read of a record whose detail does not parse with store-corrupt', async () => {
    const { stores, path } = openTempStores(directory.path)
    await stores.audit.append('acme', { action: 'push', actor: null })
    withHandle(path, (handle) => handle.exec('UPDATE audit SET detail = \'{"cut":\''))
    const code = await codeOf(stores.audit.read('acme'))
    await stores.close()
    expect(code).toBe('store-corrupt')
  })

  it('reads a filter that holds a character no record can hold as an empty page', async () => {
    const { stores } = openTempStores(directory.path)
    await stores.audit.append('acme', { action: 'push', actor: SAMPLE_ACTOR, target: 'clock' })
    const pages = [
      await stores.audit.read('acme', { action: 'push\u0000' }),
      await stores.audit.read('acme', { target: 'clock\ud800' }),
      await stores.audit.read('acme', { actor: { issuer: SAMPLE_ACTOR.issuer, subject: 'user-41 ' } }),
    ]
    await stores.close()
    expect(pages).toEqual([{ data: [] }, { data: [] }, { data: [] }])
  })
})

describe('the index a read of the SQLite audit log names', () => {
  it.each([
    ['SQ-37 the actor filter', { actor: ACTOR_FILTER }, 'audit_actor'],
    ['SQ-37 the target filter', { target: 'clock' }, 'audit_target'],
    ['SQ-37 the action filter', { action: 'push' }, 'audit_action'],
    ['SQ-37 the actor and the action filters together', { actor: ACTOR_FILTER, action: 'push' }, 'audit_actor'],
    ['the actor and the target filters together', { actor: ACTOR_FILTER, target: 'clock' }, 'audit_actor'],
    ['the target and the action filters together', { target: 'clock', action: 'push' }, 'audit_target'],
  ])('%s: the plan names the index', async (_name, query, index) => {
    expect((await planOf(query)).filter((step) => !step.includes(`USING INDEX ${index} `))).toEqual([])
  })

  it.each([
    ['no filter', {}],
    ['a window of time alone', { from: 1700000000000, to: 1700000001000 }],
    ['a cursor alone', { after: '40' }],
  ])('SQ-37 %s: the plan names the primary key', async (_name, query) => {
    expect((await planOf(query)).filter((step) => !step.includes('USING PRIMARY KEY'))).toEqual([])
  })

  it.each([
    ['a read by after', { action: 'push', after: '40' }],
    ['a read by before', { action: 'push', before: '40' }],
    ['a read with a window of time', { action: 'push', from: 1700000000000 }],
  ])('%s uses the index of its filter', async (_name, query) => {
    expect((await planOf(query)).filter((step) => !step.includes('USING INDEX audit_action '))).toEqual([])
  })

  it('the probe for an older record uses the index of its filter', async () => {
    expect(await planOf({ target: 'clock', before: '1' }, 'older')).toEqual([
      'SEARCH audit USING COVERING INDEX audit_target (tenant=? AND target=? AND seq<?)',
    ])
  })

  it.each([
    ['an actor', { actor: ACTOR_FILTER, target: 'clock', action: 'push' }, 'audit_actor'],
    ['a target and no actor', { target: 'clock', action: 'push' }, 'audit_target'],
    ['an action alone', { action: 'push' }, 'audit_action'],
    ['none of the three filters', { from: 1700000000000, limit: 5 }, null],
  ])('auditIndex picks the index of a query with %s', (_name, query, index) => {
    expect(auditIndex(auditReading(query))).toBe(index)
  })

  it('binds the values of a read in the order of its conditions, one row past the limit', () => {
    expect(
      auditPageStatement(
        'acme',
        auditReading({ from: 10, to: 20, action: 'push', target: 'clock', actor: ACTOR_FILTER, after: '7', limit: 3 })
      )
    ).toEqual({
      sql:
        'SELECT seq, created_at, action, actor_issuer, actor_subject, actor_tenant, actor_kind, actor_id, actor_via, target, detail ' +
        'FROM audit INDEXED BY audit_actor WHERE tenant = ? AND created_at >= ? AND created_at < ? AND action = ? AND target = ? ' +
        'AND actor_issuer = ? AND actor_subject = ? AND seq < ? ORDER BY seq DESC LIMIT ?',
      parameters: ['acme', 10, 20, 'push', 'clock', SAMPLE_ACTOR.issuer, SAMPLE_ACTOR.subject, 7, 4],
    })
  })

  it('reads upwards from a cursor oldest first, with the limit as it is', () => {
    expect(auditPageStatement('acme', auditReading({ before: '7', limit: 3 }))).toEqual({
      sql:
        'SELECT seq, created_at, action, actor_issuer, actor_subject, actor_tenant, actor_kind, actor_id, actor_via, target, detail ' +
        'FROM audit WHERE tenant = ? AND seq > ? ORDER BY seq ASC LIMIT ?',
      parameters: ['acme', 7, 3],
    })
  })
})

auditConformance(
  { describe, it, expect },
  sqliteAuditHarness(() => directory.path)
)
