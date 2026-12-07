import type { Running } from './__test-utils__/run'
import type { ArtifactHostStores } from './artifact-host'
import { after, before } from 'node:test'
import { createURL } from '@hyperfrontend/immutable-api-utils/built-in-copy/url'
import { memoryAuditLog, memoryBlobStore, memoryKeyValueStore, memoryMetadataStore } from '@hyperfrontend/server/store'
import { describe, expect, it } from '@hyperfrontend/testing'
import { refuseArtifactHost, runArtifactHost, SETTINGS, TENANT } from './__test-utils__/run'
import { shellTarball } from './__test-utils__/shell'

/**
 * Makes memory stores that count how often they were closed.
 *
 * @returns The stores, and a reading of the count.
 */
function countedStores(): { stores: ArtifactHostStores; closed: () => number } {
  let closes = 0
  return {
    stores: {
      metadata: memoryMetadataStore(),
      audit: memoryAuditLog(),
      keyValue: memoryKeyValueStore(),
      blobs: memoryBlobStore(),
      close: async () => {
        closes += 1
      },
    },
    closed: () => closes,
  }
}

// note: the settings of the docs site's local build: no issuer, and the one key that publishes
const KEYS_ONLY = {
  ...SETTINGS,
  issuers: [],
  keys: SETTINGS.keys.filter((key) => key.tenant === TENANT),
  tenants: SETTINGS.tenants
    .filter((tenant) => tenant.tenant === TENANT)
    .map((tenant) => ({
      ...tenant,
      names: tenant.names.map((name) => ({
        ...name,
        readers: name.readers.filter((reader) => reader.startsWith('key:')),
        publishers: ['key:local'],
      })),
    })),
}

describe('the service', () => {
  it('refuses to start with settings that cannot hold its rules, naming each problem', async () => {
    const { exitCode, output } = await refuseArtifactHost({ settings: { ...SETTINGS, issuers: [], keys: [], tenants: [] } })
    expect({
      exitCode,
      said: output.includes('Invalid artifact-host settings:\n  - The settings must hold at least one issuer or one key.'),
    }).toEqual({
      exitCode: 1,
      said: true,
    })
  })

  it.each([
    ['without a data directory', { ARTIFACT_HOST_DATA_DIR: undefined }, 'ARTIFACT_HOST_DATA_DIR'],
    ['with a data directory that is no absolute path', { ARTIFACT_HOST_DATA_DIR: 'data' }, 'ARTIFACT_HOST_DATA_DIR'],
    ['without the secret of a key its settings name', { ARTIFACT_HOST_KEY_LOCAL: undefined }, 'ARTIFACT_HOST_KEY_LOCAL'],
    ['with a secret shorter than 32 characters', { ARTIFACT_HOST_KEY_LOCAL: 'short' }, 'ARTIFACT_HOST_KEY_LOCAL'],
    ['with a count of requests of zero', { ARTIFACT_HOST_REQUESTS_PER_MINUTE: '0' }, 'ARTIFACT_HOST_REQUESTS_PER_MINUTE'],
    ['with more than 16 trusted hops', { ARTIFACT_HOST_TRUSTED_PROXY_HOPS: '17' }, 'ARTIFACT_HOST_TRUSTED_PROXY_HOPS'],
  ])('refuses to start %s', async (_name, env, variable) => {
    const { exitCode, output } = await refuseArtifactHost({ env })
    expect({ exitCode, named: output.includes(variable) }).toEqual({ exitCode: 78, named: true })
  })

  it('never writes the value of a secret it refused', async () => {
    const { output } = await refuseArtifactHost({ env: { ARTIFACT_HOST_KEY_LOCAL: 'short-secret-value' } })
    expect(output.includes('short-secret-value')).toBe(false)
  })

  it('closes its stores when it cannot listen', async () => {
    const running = await runArtifactHost()
    const { stores, closed } = countedStores()
    const { exitCode } = await refuseArtifactHost({ env: { PORT: createURL(running.origin).port }, stores })
    await running.stop()
    expect({ exitCode, closed: closed() }).toEqual({ exitCode: 1, closed: 1 })
  })

  it('closes its stores once when it stops', async () => {
    const { stores, closed } = countedStores()
    const running = await runArtifactHost({ stores })
    expect({ exitCode: await running.stop(), closed: closed() }).toEqual({ exitCode: 0, closed: 1 })
  })

  it('answers a publish without a credential 401 without a challenge when it holds only keys', async () => {
    const running = await runArtifactHost({ settings: KEYS_ONLY })
    const answer = await running.publish('clock', '1.0.0', shellTarball({ package: '@acme/clock-shell', version: '1.0.0' }).bytes, null)
    await running.stop()
    expect({ status: answer.status, challenge: answer.headers.get('www-authenticate') }).toEqual({ status: 401, challenge: null })
  })

  it('publishes with its key when it holds only keys', async () => {
    const running = await runArtifactHost({ settings: KEYS_ONLY })
    const answer = await running.publish('clock', '1.0.0', shellTarball({ package: '@acme/clock-shell', version: '1.0.0' }).bytes)
    await running.stop()
    expect(answer.status).toBe(201)
  })

  it('reads no key when it holds only issuers, so a key is nobody', async () => {
    const settings = {
      ...SETTINGS,
      keys: [],
      tenants: SETTINGS.tenants.map((tenant) => ({
        ...tenant,
        names: tenant.names.map((name) => ({
          ...name,
          publishers: name.publishers.filter((reference) => !reference.startsWith('key:')),
          readers: name.readers.filter((reference) => !reference.startsWith('key:')),
        })),
      })),
    }
    const running = await runArtifactHost({ settings })
    const answer = await running.publish('clock', '1.0.0', shellTarball({ package: '@acme/clock-shell', version: '1.0.0' }).bytes)
    await running.stop()
    expect(answer.status).toBe(401)
  })
})

describe('the service, while it runs', () => {
  let running: Running

  before(async () => {
    running = await runArtifactHost()
  })

  after(async () => {
    await running.stop()
  })

  it.each(['/healthz', '/readyz'])('answers %s', async (path) => {
    expect((await running.send(path)).status).toBe(200)
  })

  it('answers 404 to a path it does not serve', async () => {
    expect((await running.send('/v1/acme/nothing')).status).toBe(404)
  })

  it('answers 405 to a known path under another method', async () => {
    expect((await running.send('/v1/acme/releases/clock/1.0.0', { method: 'DELETE' })).status).toBe(405)
  })
})
