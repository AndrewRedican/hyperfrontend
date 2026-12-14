import type { OwnedForge } from '../__test-utils__/owner'
import type { S3StandIn } from '../__test-utils__/s3'
import type { ForgeOptions } from '../runtime'
import { createError } from '@hyperfrontend/immutable-api-utils/built-in-copy/error'
import { createMap } from '@hyperfrontend/immutable-api-utils/built-in-copy/map'
import { storeMemory } from '@hyperfrontend/server/store'
import { describe, expect, it, waitFor } from '@hyperfrontend/testing'
import { useTempDir } from '@hyperfrontend/testing/fs'
import { startOwned } from '../__test-utils__/owner'
import { s3StandIn } from '../__test-utils__/s3'
import { memoryStores } from '../__test-utils__/stores'
import { directoryBackupStore } from './store'

// note: The specs' clock stands at 2025-12-09T00:00:00.000Z.
const NOW = 1765238400000
const FIRST = '20251209000000000'

/**
 * Names a stand-in as the environment names an S3 store.
 *
 * @param stand - The S3 store the variables point at.
 * @param more - Variables beside the five the group needs.
 * @returns What the environment holds for that store.
 */
function variablesOf(stand: S3StandIn, more: Readonly<Record<string, string>> = {}): Readonly<Record<string, string>> {
  return {
    FORGE_BACKUP_S3_ENDPOINT: stand.options.endpoint,
    FORGE_BACKUP_S3_REGION: stand.options.region,
    FORGE_BACKUP_S3_BUCKET: stand.options.bucket,
    FORGE_BACKUP_S3_ACCESS_KEY_ID: stand.options.accessKeyId,
    FORGE_BACKUP_S3_SECRET_ACCESS_KEY: stand.options.secretAccessKey,
    ...more,
  }
}

/**
 * Waits until a stand-in holds an object: a set's manifest, the last object of a turn.
 *
 * @param stand - The S3 store to watch.
 * @param key - The object's key in the bucket.
 * @returns When the object is there.
 */
function written(stand: S3StandIn, key: string): Promise<void> {
  return waitFor(() => {
    if (!stand.objects.has(key)) throw createError(`the store holds no ${key} yet`)
  })
}

describe('the backups of an instance whose environment names an S3 store', () => {
  const temp = useTempDir()

  /**
   * Starts an instance whose backup schedule remembers a turn of this moment, so the boot writes no set of its own.
   *
   * @param env - Variables beside the data directory.
   * @param options - Options laid over the specs' own.
   * @returns The instance and its owner.
   */
  const start = async (env: Readonly<Record<string, string>>, options: Partial<ForgeOptions> = {}): Promise<OwnedForge> => {
    const stores = memoryStores(() => NOW)
    await storeMemory(stores.keyValue, 'forge').write('backup', NOW, null)
    return startOwned({ dataDir: temp.mkdir('data'), stores, clock: { now: NOW }, env, options })
  }

  it('lists the store as s3, through a listing the store answered', async () => {
    const stand = await s3StandIn()
    const { api, owner, forge } = await start(variablesOf(stand))
    const answer = await api('GET', '/backups', owner)
    await forge.stop()
    expect({ body: JSON.parse(answer.body) as unknown, listings: stand.seen.map((request) => request.query['prefix']) }).toEqual({
      body: { schema: 1, target: 's3', sets: [], next: null },
      listings: ['started/'],
    })
  })

  it('writes a set to the bucket, under the prefix the environment names', async () => {
    const stand = await s3StandIn()
    const { api, owner, forge } = await start(variablesOf(stand, { FORGE_BACKUP_S3_PREFIX: 'forge', FORGE_BACKUP_S3_ADDRESSING: 'path' }))
    await api('POST', '/backups', owner)
    await written(stand, `forge/manifests/${FIRST}.json`)
    await forge.stop()
    expect([...stand.objects.keys()].filter((key) => !key.startsWith('forge/sets/')).sort()).toEqual([
      `forge/manifests/${FIRST}.json`,
      `forge/started/${FIRST}`,
    ])
  })

  it('sends no condition unless the environment turns it on', async () => {
    const stand = await s3StandIn()
    const { api, owner, forge } = await start(variablesOf(stand, { FORGE_BACKUP_S3_CONDITIONAL_PUT: 'off' }))
    await api('POST', '/backups', owner)
    await written(stand, `manifests/${FIRST}.json`)
    await forge.stop()
    expect(stand.seen.filter((request) => 'if-none-match' in request.headers)).toEqual([])
  })

  it('sends the condition with every PUT when the environment turns it on', async () => {
    const stand = await s3StandIn({ conditional: true })
    const { api, owner, forge } = await start(variablesOf(stand, { FORGE_BACKUP_S3_CONDITIONAL_PUT: 'on' }))
    await api('POST', '/backups', owner)
    await written(stand, `manifests/${FIRST}.json`)
    await forge.stop()
    expect(stand.seen.filter((request) => request.method === 'PUT' && request.headers['if-none-match'] !== '*')).toEqual([])
  })

  it('aborts the multipart upload a crashed turn left before it writes its set', async () => {
    const stand = await s3StandIn()
    stand.uploads.set('left', { key: `sets/20251208000000000/repositories/${'b'.repeat(32)}.bundle`, parts: createMap<number, Buffer>() })
    const { api, owner, forge } = await start(variablesOf(stand))
    await api('POST', '/backups', owner)
    await written(stand, `manifests/${FIRST}.json`)
    await forge.stop()
    expect(stand.uploads.size).toBe(0)
  })

  it('reaches the store through the fetch the options give', async () => {
    const stand = await s3StandIn()
    const { api, owner, forge } = await start(
      variablesOf(stand, { FORGE_BACKUP_S3_ENDPOINT: stand.virtual.endpoint, FORGE_BACKUP_S3_ADDRESSING: 'virtual' }),
      { fetch: stand.virtual.fetch }
    )
    await api('GET', '/backups', owner)
    await forge.stop()
    expect(stand.seen.map((request) => request.host)).toEqual([`forge-backups.${stand.virtual.endpoint.slice(7)}`])
  })

  it('prefers a store the options gave, and reports that both were set', async () => {
    const stand = await s3StandIn()
    const { api, owner, forge } = await start(variablesOf(stand), { backupStore: directoryBackupStore(temp.resolve('own')) })
    const answer = await api('GET', '/backups', owner)
    await forge.stop()
    expect({
      target: (JSON.parse(answer.body) as { target: string }).target,
      reported: forge.written.filter((line) => line.includes('code=backup-store-option')).length,
      asked: stand.seen.length,
    }).toEqual({ target: 'own', reported: 1, asked: 0 })
  })

  it('opens no store while outbound work is off', async () => {
    const stand = await s3StandIn()
    const { api, owner, forge } = await start(variablesOf(stand, { FORGE_OUTBOUND: 'off' }))
    const answer = await api('GET', '/backups', owner)
    await forge.stop()
    expect({ target: (JSON.parse(answer.body) as { target: unknown }).target, asked: stand.seen.length }).toEqual({
      target: null,
      asked: 0,
    })
  })

  it('refuses to start on a store that cannot be reached as the environment describes it', async () => {
    const stand = await s3StandIn()
    const refusal = await start(
      variablesOf(stand, { FORGE_BACKUP_S3_ENDPOINT: 'https://192.0.2.7', FORGE_BACKUP_S3_ADDRESSING: 'virtual' })
    ).then(
      () => '',
      (error: Error) => error.message
    )
    expect(refusal).toContain('"addressing" virtual needs an endpoint and a bucket that make a host name together.')
  })
})
