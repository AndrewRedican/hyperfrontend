import type { WritableStores } from '../__test-utils__/faults'
import type { ArtifactHostSettings } from '../settings'
import { memoryAuditLog, memoryBlobStore, memoryKeyValueStore, memoryMetadataStore } from '@hyperfrontend/server/store'
import { describe, expect, it } from '@hyperfrontend/testing'
import { faultyStores } from '../__test-utils__/faults'
import { NOW, runArtifactHost, SETTINGS, TENANT } from '../__test-utils__/run'
import { sha256, shellTarball } from '../__test-utils__/shell'
import { documentBytes } from '../state/documents'
import { measuredPaths } from './publish'

/**
 * Writes a shell of the clock name.
 *
 * @param version - Its version.
 * @returns The shell.
 */
function clock(version: string): ReturnType<typeof shellTarball> {
  return shellTarball({ package: '@acme/clock-shell', version })
}

/**
 * Makes memory stores, as the specs' service runs on.
 *
 * @returns A metadata store, a blob store, an audit log and a key-value store, all in memory.
 */
function memoryStores(): WritableStores {
  return {
    metadata: memoryMetadataStore(),
    blobs: memoryBlobStore({ maxBytes: 67108864 }),
    audit: memoryAuditLog(),
    keyValue: memoryKeyValueStore(),
  }
}

/**
 * Reads the count of a tenant's bytes and the sum of the blobs it holds.
 *
 * @param stores - The stores the service wrote.
 * @returns Both.
 */
async function counts(stores: WritableStores): Promise<{ readonly counted: number; readonly held: number }> {
  const usage = await stores.metadata.get(TENANT, 'usage', 'bytes')
  const page = await stores.blobs.list(TENANT, { limit: 200 })
  return {
    counted: (usage?.value as { bytes?: number } | undefined)?.bytes ?? 0,
    held: page.data.reduce((sum, blob) => sum + blob.size, 0),
  }
}

/**
 * Makes settings whose tenant may hold a given number of bytes.
 *
 * @param quotaBytes - The tenant's quota.
 * @returns The settings.
 */
function quoted(quotaBytes: number): ArtifactHostSettings {
  return { ...SETTINGS, tenants: SETTINGS.tenants.map((tenant) => (tenant.tenant === TENANT ? { ...tenant, quotaBytes } : tenant)) }
}

describe('a workload token, spent on one release', () => {
  it('answers 403 token-spent to a token that published another release, before the body is read', async () => {
    const running = await runArtifactHost()
    const token = running.token()
    await running.publish('clock', '1.0.0', clock('1.0.0').bytes, { token })
    const answer = await running.publish('clock', '1.1.0', clock('1.1.0').bytes, { token })
    await running.stop()
    expect(answer.body).toEqual({ schema: 1, code: 'token-spent', member: null })
  })

  it('answers 200 to the same token sending its own release again', async () => {
    const running = await runArtifactHost()
    const token = running.token()
    await running.publish('clock', '1.0.0', clock('1.0.0').bytes, { token })
    const answer = await running.publish('clock', '1.0.0', clock('1.0.0').bytes, { token })
    await running.stop()
    expect(answer.status).toBe(200)
  })

  it('answers 403 token-spent to a token another release spent while it waited for the slot', async () => {
    const stores = memoryStores()
    let hidden = true
    // how: the early check reads nothing once, as if the other release spent the token after it looked
    const running = await runArtifactHost({
      stores: {
        ...stores,
        keyValue: {
          ...stores.keyValue,
          get: async (tenant, key) => (hidden ? ((hidden = false), null) : stores.keyValue.get(tenant, key)),
        },
      },
    })
    const token = running.token()
    await stores.keyValue.set(TENANT, `spent/${sha256(`bearer https://issuer.test token-1`)}`, Buffer.from('clock@2.0.0'))
    const answer = await running.publish('clock', '1.0.0', clock('1.0.0').bytes, { token })
    await running.stop()
    expect(answer.body).toEqual({ schema: 1, code: 'token-spent', member: null })
  })

  it('keeps the spent record for the issuer token lifetime and three minutes', async () => {
    const running = await runArtifactHost()
    await running.publish('clock', '1.0.0', clock('1.0.0').bytes, { token: running.token() })
    const record = await running.stores.keyValue.get(TENANT, `spent/${sha256('bearer https://issuer.test token-1')}`)
    await running.stop()
    expect(record?.expiresAt).toBe(NOW + 600000 + 180000)
  })

  it('spends no key', async () => {
    const running = await runArtifactHost()
    await running.publish('clock', '1.0.0', clock('1.0.0').bytes)
    const answer = await running.publish('clock', '1.1.0', clock('1.1.0').bytes)
    await running.stop()
    expect(answer.status).toBe(201)
  })
})

describe('a publish cut by a failed write, then sent again', () => {
  it.each([
    ['the spent record', 'keyValue:spent'],
    ['the count', 'metadata:usage'],
    ['a blob', 'blobs:put'],
    ['a path document', 'metadata:paths'],
    ['the pointer', 'metadata:digests'],
    ['the summary', 'metadata:releases'],
  ])('serves nothing after a failure at %s, counts high, and completes on the retry', async (_name, write) => {
    const stores = memoryStores()
    let armed = true
    const running = await runArtifactHost({ stores: faultyStores(stores, (where) => armed && where === write) })
    const token = running.token()
    const shell = clock('1.0.0')
    const crashed = await running.publish('clock', '1.0.0', shell.bytes, { token })
    const served = await running.send(`/v1/${TENANT}/releases/clock/1.0.0/manifest`)
    const after = await counts(stores)
    armed = false
    const retried = await running.publish('clock', '1.0.0', shell.bytes, { token })
    const final = await counts(stores)
    await running.stop()
    expect({
      crashed: crashed.status,
      served: served.status,
      high: after.counted >= after.held,
      retried: retried.status,
      still: final.counted >= final.held,
    }).toEqual({
      crashed: 500,
      served: 404,
      high: true,
      retried: 201,
      still: true,
    })
  })

  it('keeps a release whose audit record failed, and answers its retry 200', async () => {
    const stores = memoryStores()
    let armed = true
    const running = await runArtifactHost({ stores: faultyStores(stores, (where) => armed && where === 'audit:append') })
    const crashed = await running.publish('clock', '1.0.0', clock('1.0.0').bytes)
    armed = false
    const retried = await running.publish('clock', '1.0.0', clock('1.0.0').bytes)
    await running.stop()
    expect({ crashed: crashed.status, retried: retried.status }).toEqual({ crashed: 500, retried: 200 })
  })

  it('mends a file blob a power loss took when the release is sent again', async () => {
    const stores = memoryStores()
    let lost = false
    const shell = clock('1.0.0')
    const missing = sha256(shell.files['index.mjs'] as string)
    const running = await runArtifactHost({
      stores: {
        ...stores,
        blobs: { ...stores.blobs, exists: async (tenant, digest) => !(lost && digest === missing) && stores.blobs.exists(tenant, digest) },
      },
    })
    await running.publish('clock', '1.0.0', shell.bytes)
    lost = true
    const answer = await running.publish('clock', '1.0.0', shell.bytes)
    await running.stop()
    expect(answer.body).toEqual(expect.objectContaining({ applied: false }))
  })

  it('answers 409 release-differs when a summary with another digest was committed first by another writer', async () => {
    const stores = memoryStores()
    const other = clock('1.0.0')
    const running = await runArtifactHost({
      stores: {
        ...stores,
        metadata: {
          ...stores.metadata,
          put: async (tenant, collection, id, value, expected) => {
            if (collection === 'releases') {
              await stores.metadata.put(tenant, collection, id, { ...(value as object), release: 'f'.repeat(64) }, null)
            }
            return stores.metadata.put(tenant, collection, id, value, expected)
          },
        },
      },
    })
    const answer = await running.publish('clock', '1.0.0', other.bytes)
    await running.stop()
    expect(answer.body).toEqual({ schema: 1, code: 'release-differs', member: null })
  })

  it('answers 200 when the same release was committed first by another writer', async () => {
    const stores = memoryStores()
    const running = await runArtifactHost({
      stores: {
        ...stores,
        metadata: {
          ...stores.metadata,
          put: async (tenant, collection, id, value, expected) => {
            if (collection === 'releases') {
              await stores.metadata.put(tenant, collection, id, value, null)
            }
            return stores.metadata.put(tenant, collection, id, value, expected)
          },
        },
      },
    })
    const answer = await running.publish('clock', '1.0.0', clock('1.0.0').bytes)
    await running.stop()
    expect({ status: answer.status, applied: (answer.body as { applied: boolean }).applied }).toEqual({ status: 200, applied: false })
  })
})

describe('the quota of a tenant', () => {
  it('recounts a count left high by a crash and publishes', async () => {
    const stores = memoryStores()
    await stores.metadata.put(TENANT, 'usage', 'bytes', { schema: 1, bytes: 1048570 }, null)
    const running = await runArtifactHost({ settings: quoted(1048576), stores })
    const answer = await running.publish('clock', '1.0.0', clock('1.0.0').bytes)
    const after = await counts(stores)
    await running.stop()
    expect({ status: answer.status, exact: after.counted === after.held }).toEqual({ status: 201, exact: true })
  })

  it('answers 507 quota-exceeded when the blobs themselves fill the quota', async () => {
    const stores = memoryStores()
    const filler = Buffer.alloc(1048000)
    await stores.blobs.put(TENANT, sha256(filler), filler)
    await stores.metadata.put(TENANT, 'usage', 'bytes', { schema: 1, bytes: 1048000 }, null)
    const running = await runArtifactHost({ settings: quoted(1048576), stores })
    const answer = await running.publish('clock', '1.0.0', clock('1.0.0').bytes)
    await running.stop()
    expect(answer.body).toEqual({ schema: 1, code: 'quota-exceeded', member: null })
  })

  it('counts a blob two releases share once', async () => {
    const stores = memoryStores()
    const running = await runArtifactHost({ stores })
    await running.publish('clock', '1.0.0', clock('1.0.0').bytes)
    await running.publish('clock', '1.1.0', clock('1.1.0').bytes)
    const after = await counts(stores)
    await running.stop()
    expect(after.counted).toBe(after.held)
  })
})

describe('the audit of a publish', () => {
  it('records a publish with its actor, its target and what it added', async () => {
    const running = await runArtifactHost()
    const shell = clock('1.0.0')
    await running.publish('clock', '1.0.0', shell.bytes)
    const page = await running.stores.audit.read(TENANT)
    await running.stop()
    expect(
      page.data.map((record) => ({ action: record.action, subject: record.actor?.subject, target: record.target, detail: record.detail }))
    ).toEqual([
      {
        action: 'release.publish',
        subject: 'local',
        target: 'clock@1.0.0',
        detail: { release: shell.release.slice(0, 16), applied: true, files: 3, bytes: 141, added: expect.any(Number) },
      },
    ])
  })

  it('records a refusal with its code and member under the tenant of the path', async () => {
    const running = await runArtifactHost()
    await running.publish('clock', '1.0.0', shellTarball({ package: '@acme/other-shell', version: '1.0.0' }).bytes)
    const page = await running.stores.audit.read(TENANT)
    await running.stop()
    expect(page.data.map((record) => ({ action: record.action, target: record.target, detail: record.detail }))).toEqual([
      { action: 'release.refuse', target: 'clock@1.0.0', detail: { code: 'manifest-name', member: 'name' } },
    ])
  })

  it('records a refusal for a tenant the settings do not hold under the caller tenant', async () => {
    const running = await runArtifactHost()
    await running.publish('clock', '1.0.0', clock('1.0.0').bytes, { key: 'local' }, 'nowhere')
    const page = await running.stores.audit.read(TENANT)
    await running.stop()
    expect(page.data.map((record) => record.detail)).toEqual([{ code: 'forbidden' }])
  })

  it('records no 400', async () => {
    const running = await runArtifactHost()
    await running.publish('clock', '01.0.0', clock('1.0.0').bytes)
    const page = await running.stores.audit.read(TENANT)
    await running.stop()
    expect(page.data).toEqual([])
  })
})

describe('the documents of a release', () => {
  it('weighs the largest summary and path document the rules allow under 768 bytes', () => {
    const summary = {
      schema: 1,
      version: `1.0.0-${'a'.repeat(122)}`,
      package: `@${'a'.repeat(100)}/${'b'.repeat(112)}`,
      release: 'f'.repeat(64),
      tarball: 'f'.repeat(64),
      visibility: 'private',
      files: 1000,
      bytes: 67108864,
      manifestSize: 1048576,
      tarballSize: 16777216,
      receivedAt: 9999999999999,
    }
    const path = { schema: 1, path: '"'.repeat(256), size: 67108864, sha256: 'f'.repeat(64) }
    expect([documentBytes(summary), documentBytes(path)].every((bytes) => bytes <= 768)).toBe(true)
  })

  it('refuses to store a release whose document would pass its bound', () => {
    const file = { path: 'a'.repeat(800), size: 0, sha256: 'f'.repeat(64), bytes: new Uint8Array(0) }
    expect(() => measuredPaths({ release: 'f'.repeat(64), manifest: new Uint8Array(0), files: [file] }, null)).toThrow('passes its bound')
  })
})
