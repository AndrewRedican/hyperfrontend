import type { RunStateStores } from './run-state'
import { after, before } from 'node:test'
import { createURL } from '@hyperfrontend/immutable-api-utils/built-in-copy/url'
import { memoryAuditLog, memoryKeyValueStore, memoryMetadataStore } from '@hyperfrontend/server/store'
import { describe, expect, it } from '@hyperfrontend/testing'
import { CHANGE_HEADER } from './__test-utils__/documents'
import { KEY_SECRET, refuseRunState, runRunState, SETTINGS, SITE } from './__test-utils__/run'

/**
 * Makes memory stores that count how often they were closed.
 *
 * @returns The stores, and a reading of the count.
 */
function countedStores(): { stores: RunStateStores; closed: () => number } {
  let closes = 0
  return {
    stores: {
      metadata: memoryMetadataStore(),
      audit: memoryAuditLog(),
      limits: memoryKeyValueStore(),
      close: async () => {
        closes += 1
      },
    },
    closed: () => closes,
  }
}

describe('the service', () => {
  it('refuses to start with settings that cannot hold its rules, naming each problem', async () => {
    const { exitCode, output } = await refuseRunState({ settings: { ...SETTINGS, publicTenants: ['Acme'] } })
    expect({ exitCode, said: output.includes('Invalid run-state settings:\n  - "publicTenants" must hold tenants\' names.') }).toEqual({
      exitCode: 1,
      said: true,
    })
  })

  it.each([
    ['without a data directory', { RUN_STATE_DATA_DIR: undefined }, 'RUN_STATE_DATA_DIR'],
    ['with a data directory that is no absolute path', { RUN_STATE_DATA_DIR: 'data' }, 'RUN_STATE_DATA_DIR'],
    ['without the origins that may read it', { RUN_STATE_ALLOWED_ORIGINS: undefined }, 'RUN_STATE_ALLOWED_ORIGINS'],
    ['without the secret of a key its settings name', { RUN_STATE_KEY_KEYED: undefined }, 'RUN_STATE_KEY_KEYED'],
    ['with a secret shorter than 32 characters', { RUN_STATE_KEY_KEYED: 'short' }, 'RUN_STATE_KEY_KEYED'],
    ['with a silence under a minute', { RUN_STATE_ABANDONED_AFTER: '30s' }, 'RUN_STATE_ABANDONED_AFTER'],
  ])('refuses to start %s', async (_name, env, variable) => {
    const { exitCode, output } = await refuseRunState({ env })
    expect({ exitCode, named: output.includes(variable) }).toEqual({ exitCode: 78, named: true })
  })

  it('closes its stores when it cannot listen', async () => {
    const running = await runRunState()
    const { stores, closed } = countedStores()
    const { exitCode } = await refuseRunState({ env: { PORT: createURL(running.origin).port }, stores })
    await running.stop()
    expect({ exitCode, closed: closed() }).toEqual({ exitCode: 1, closed: 1 })
  })

  it('closes its stores when it cannot read the names it holds', async () => {
    const { stores, closed } = countedStores()
    const failing = { ...stores, metadata: { ...stores.metadata, list: () => Promise.reject(new Error('the disk is gone')) } }
    const { exitCode } = await refuseRunState({ stores: failing })
    expect({ exitCode, closed: closed() }).toEqual({ exitCode: 1, closed: 1 })
  })

  it('closes its stores once when it stops', async () => {
    const { stores, closed } = countedStores()
    const running = await runRunState({ stores })
    expect({ exitCode: await running.stop(), closed: closed() }).toEqual({ exitCode: 0, closed: 1 })
  })

  it('starts without keys, and then answers 401 to a key', async () => {
    const running = await runRunState({ settings: { ...SETTINGS, keys: [] }, env: { RUN_STATE_KEY_KEYED: undefined } })
    const answer = await running.send('PUT', '/v1/acme-app/runs/keyed/1/attempts/1', null, CHANGE_HEADER, { 'X-Api-Key': KEY_SECRET })
    await running.stop()
    expect(answer.status).toBe(401)
  })
})

describe('the service, while it runs', () => {
  let running: Awaited<ReturnType<typeof runRunState>>

  before(async () => {
    running = await runRunState()
  })

  after(async () => {
    await running.stop()
  })

  it.each(['/healthz', '/readyz'])('answers %s', async (path) => {
    expect((await running.send('GET', path)).status).toBe(200)
  })

  it('lets the docs site read it from a browser', async () => {
    const answer = await running.send('GET', '/v1/acme-app/status?project=lib-server', null, undefined, { Origin: SITE })
    expect(answer.headers.get('access-control-allow-origin')).toBe(SITE)
  })

  it('lets no other site read it from a browser', async () => {
    const answer = await running.send('GET', '/v1/acme-app/status?project=lib-server', null, undefined, { Origin: 'https://other.example' })
    expect(answer.headers.get('access-control-allow-origin')).toBeNull()
  })

  it('answers 404 to a path it does not serve', async () => {
    expect((await running.send('GET', '/v1/acme-app/nothing')).status).toBe(404)
  })
})

describe('the service, allowed to a pattern of sites', () => {
  let running: Awaited<ReturnType<typeof runRunState>>

  before(async () => {
    running = await runRunState({ env: { RUN_STATE_ALLOWED_ORIGINS: `${SITE}, https://docs-*-team.host.example` } })
  })

  after(async () => {
    await running.stop()
  })

  it('lets a site the pattern matches read it from a browser', async () => {
    const origin = 'https://docs-4f2a9c1de-team.host.example'
    const answer = await running.send('GET', '/v1/acme-app/status?project=lib-server', null, undefined, { Origin: origin })
    expect(answer.headers.get('access-control-allow-origin')).toBe(origin)
  })

  it('lets no site that differs only after the pattern read it from a browser', async () => {
    const origin = 'https://docs-4f2a9c1de-team.host.example.attacker.example'
    const answer = await running.send('GET', '/v1/acme-app/status?project=lib-server', null, undefined, { Origin: origin })
    expect(answer.headers.get('access-control-allow-origin')).toBeNull()
  })
})
