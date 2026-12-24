import type { MetadataStore } from '@hyperfrontend/server/store'
import { createError } from '@hyperfrontend/immutable-api-utils/built-in-copy/error'
import { memoryMetadataStore } from '@hyperfrontend/server/store'
import { describe, expect, it, waitUntil } from '@hyperfrontend/testing'
import { NOW, refuseShield, runShield, SETTINGS, TENANT } from './__test-utils__/run'

const DAY = 86400000
// why: a schedule's turn runs on the real clock, so the wait only ends a hang; a loaded machine or a Windows runner takes several times an idle one's turn
const TURN_WAIT_MS = 10000

/**
 * Builds a memory store holding exclusions before the service starts: one indefinite, one that ends tomorrow and one that has ended.
 *
 * @returns The store.
 */
const seeded = async (): Promise<MetadataStore> => {
  const store = memoryMetadataStore({}, { now: () => NOW })
  const cause = { code: 'scan.php', at: NOW, evidence: null, note: null }
  await store.put(TENANT, 'exclusions', '203.0.113.1/32', { range: '203.0.113.1/32', reasons: [cause], since: NOW, until: null }, null)
  await store.put(TENANT, 'exclusions', '203.0.113.2/32', { range: '203.0.113.2/32', reasons: [cause], since: NOW, until: NOW + DAY }, null)
  await store.put(
    TENANT,
    'exclusions',
    '203.0.113.3/32',
    { range: '203.0.113.3/32', reasons: [cause], since: NOW - DAY, until: NOW - 1 },
    null
  )
  return store
}

describe('defineShield: start', () => {
  it('refuses settings that are wrong', async () => {
    expect((await refuseShield({ settings: { ...SETTINGS, tenant: '' } })).output).toContain(
      'Invalid shield settings:\n  - tenant must be 1 to 64 characters.'
    )
  })

  it('closes its stores when they cannot be read', async () => {
    let closed = false
    const failing: MetadataStore = { ...memoryMetadataStore(), list: async () => Promise.reject(createError('disk gone')) }
    await refuseShield({ stores: { metadata: failing, close: async () => void (closed = true) } })
    expect(closed).toBe(true)
  })

  it('closes its stores when it cannot listen', async () => {
    const first = await runShield()
    let closed = false
    await refuseShield({ env: { PORT: new URL(first.origin).port }, stores: { close: async () => void (closed = true) } })
    await first.stop()
    expect(closed).toBe(true)
  })

  it('reports a document that does not read', async () => {
    const store = memoryMetadataStore()
    await store.put(TENANT, 'exclusions', 'nonsense', 'text', null)
    const shield = await runShield({ stores: { metadata: store } })
    await shield.stop()
    expect(shield.written.join('')).toContain('failure code=document-unreadable')
  })

  it('is ready once its store answers', async () => {
    const shield = await runShield()
    const status = (await shield.send('/readyz')).status
    await shield.stop()
    expect(status).toBe(200)
  })

  it('stops cleanly', async () => {
    const shield = await runShield()
    expect(await shield.stop()).toBe(0)
  })

  it('boots before its keys are set', async () => {
    const shield = await runShield({
      env: { SHIELD_KEY_STATISTICS: undefined, SHIELD_KEY_RUN_STATE: undefined, SHIELD_KEY_OPERATOR: undefined },
    })
    const status = (await shield.send('/readyz')).status
    await shield.stop()
    expect(status).toBe(200)
  })

  it('refuses a caller whose key is not set', async () => {
    const shield = await runShield({ env: { SHIELD_KEY_STATISTICS: undefined } })
    const status = (await shield.send('/v1/exclusions', { key: 'statistics' })).status
    await shield.stop()
    expect(status).toBe(401)
  })
})

describe('defineShield: schedules', () => {
  it("reads GitHub's ranges at once", async () => {
    const shield = await runShield()
    await waitUntil(() => shield.meta.length > 0, { timeout: TURN_WAIT_MS })
    await shield.stop()
    expect(shield.meta[0]?.url).toBe('https://api.test/meta')
  })

  it("gives an offence from GitHub's ranges only its window", async () => {
    const shield = await runShield()
    await waitUntil(async () => (await shield.stores.metadata.get(TENANT, 'kin', 'published')) !== null, { timeout: TURN_WAIT_MS })
    await shield.send('/v1/offences', {
      method: 'POST',
      key: 'statistics',
      body: { offences: [{ address: '198.51.100.7', code: 'scan.php', evidence: { method: 'GET', path: '/x.php' } }] },
    })
    const listed = (await shield.send('/v1/exclusions', { key: 'statistics' })).body as { exclusions: { until: number | null }[] }
    await shield.stop()
    expect(listed.exclusions[0]?.until).toBe(NOW + DAY)
  })

  it('writes a turn that failed to the log', async () => {
    const shield = await runShield({ meta: { status: 503, body: '' } })
    await waitUntil(() => shield.written.some((line) => line.startsWith('turn schedule=kin outcome=failed')), { timeout: TURN_WAIT_MS })
    expect(await shield.stop()).toBe(0)
  })

  it('removes an exclusion that has ended', async () => {
    const store = await seeded()
    const shield = await runShield({ stores: { metadata: store } })
    await waitUntil(async () => (await store.get(TENANT, 'exclusions', '203.0.113.3/32')) === null, { timeout: TURN_WAIT_MS })
    expect(await shield.stop()).toBe(0)
  })

  it('pushes the exclusions in force to the edge with a token', async () => {
    const store = await seeded()
    const shield = await runShield({ stores: { metadata: store }, env: { SHIELD_RAILWAY_TOKEN: 'a-platform-token' } })
    await waitUntil(() => shield.edge.length >= 2, { timeout: TURN_WAIT_MS })
    await shield.stop()
    const written = shield.edge[1]?.body as { variables: { input: { edgeRules: { rules: { if: { value: string[] } }[] } } } }
    expect([...(written.variables.input.edgeRules.rules[0]?.if.value ?? [])].sort()).toEqual(['203.0.113.1/32', '203.0.113.2/32'])
  })

  it('writes the edge with the project token, not the account token, while both are set', async () => {
    const shield = await runShield({
      stores: { metadata: await seeded() },
      env: { SHIELD_RAILWAY_TOKEN: 'an-account-token', SHIELD_RAILWAY_PROJECT_TOKEN: 'a-project-token' },
    })
    await waitUntil(() => shield.edge.length >= 2, { timeout: TURN_WAIT_MS })
    await shield.stop()
    expect(shield.edge.map((call) => call.headers)).toEqual(
      shield.edge.map(() => ({ 'Project-Access-Token': 'a-project-token', 'Content-Type': 'application/json' }))
    )
  })

  it('pushes nothing to the edge without a token', async () => {
    const shield = await runShield()
    await waitUntil(() => shield.meta.length > 0, { timeout: TURN_WAIT_MS })
    await shield.stop()
    expect(shield.edge).toEqual([])
  })

  it('pushes nothing to the edge without an edge', async () => {
    const shield = await runShield({ settings: { ...SETTINGS, edge: null }, env: { SHIELD_RAILWAY_TOKEN: 'a-platform-token' } })
    await waitUntil(() => shield.meta.length > 0, { timeout: TURN_WAIT_MS })
    await shield.stop()
    expect(shield.edge).toEqual([])
  })

  it('reads no published ranges without a source', async () => {
    const shield = await runShield({
      settings: { ...SETTINGS, kin: { ranges: [], github: null } },
      env: { SHIELD_RAILWAY_TOKEN: 'a-platform-token' },
    })
    await waitUntil(() => shield.edge.length > 0, { timeout: TURN_WAIT_MS })
    await shield.stop()
    expect(shield.meta).toEqual([])
  })
})
