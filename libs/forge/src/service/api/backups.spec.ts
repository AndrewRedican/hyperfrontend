import type { OwnedForge } from '../__test-utils__/owner'
import type { BackupStore } from '../backup/store'
import type { ForgeOptions } from '../runtime'
import { storeMemory } from '@hyperfrontend/server/store'
import { createDeferred, describe, expect, it, waitFor } from '@hyperfrontend/testing'
import { useTempDir } from '@hyperfrontend/testing/fs'
import { startOwned } from '../__test-utils__/owner'
import { memoryStores } from '../__test-utils__/stores'
import { directoryBackupStore } from '../backup/store'

// note: The specs' clock stands at 2025-12-09T00:00:00.000Z.
const NOW = 1765238400000
const FIRST = '20251209000000000'
const OLD = '20251201020000000'
const OLDER = '20251130020000000'
const OLDEST = '20251129020000000'
const DIGEST = 'a'.repeat(64)
const MANIFEST = {
  schema: 1,
  set: OLD,
  startedAt: 1764554400000,
  endedAt: 1764554460000,
  repositories: [
    {
      id: 'b'.repeat(32),
      path: 'acme/widgets',
      visibility: 'private',
      defaultBranch: 'main',
      heads: DIGEST,
      bundle: { key: `sets/${OLD}/repositories/${'b'.repeat(32)}.bundle`, size: 5, sha256: DIGEST },
    },
    { id: 'c'.repeat(32), path: 'acme/empty', visibility: 'private', defaultBranch: 'main', heads: null, bundle: null },
  ],
  database: { key: `sets/${OLD}/forge.db`, size: 3, sha256: DIGEST },
}

/**
 * Parses an answer's JSON body.
 *
 * @param answer - An answer of the API.
 * @param answer.body - Its body.
 * @returns The body, parsed.
 */
function body(answer: { readonly body: string }): Record<string, unknown> {
  return JSON.parse(answer.body) as Record<string, unknown>
}

describe('the backup routes of the owner API', () => {
  const temp = useTempDir()

  /**
   * Starts an instance whose backup schedule remembers a turn of this moment, so the boot writes no set of its own and a spec sees only
   * the sets it wrote or asked for.
   *
   * @param env - Variables beside the data directory; a backup directory in the spec's own when omitted.
   * @param options - Options laid over the specs' own.
   * @returns The instance and its owner.
   */
  const start = async (
    env: Readonly<Record<string, string>> = { FORGE_BACKUP_DIR: temp.resolve('backups') },
    options: Partial<ForgeOptions> = {}
  ): Promise<OwnedForge> => {
    const stores = memoryStores(() => NOW)
    await storeMemory(stores.keyValue, 'forge').write('backup', NOW, null)
    return startOwned({ dataDir: temp.mkdir('data'), stores, clock: { now: NOW }, env, options })
  }

  it('lists no set and no target for an instance without a backup store', async () => {
    const { api, owner, forge } = await start({})
    const answer = await api('GET', '/backups', owner)
    await forge.stop()
    expect({ status: answer.status, cache: answer.headers.get('cache-control'), body: body(answer) }).toEqual({
      status: 200,
      cache: 'no-store',
      body: { schema: 1, target: null, sets: [], next: null },
    })
  })

  it('reports once at its start that an instance has no backup store', async () => {
    const { forge } = await start({})
    await forge.stop()
    expect(forge.written.filter((line) => line.includes('code=backup-off')).length).toBe(1)
  })

  it('reports nothing of an instance that has one', async () => {
    const { forge } = await start()
    await forge.stop()
    expect(forge.written.filter((line) => line.includes('code=backup-'))).toEqual([])
  })

  it('refuses to run a backup without a store', async () => {
    const { api, owner, forge } = await start({})
    const answer = await api('POST', '/backups', owner)
    await forge.stop()
    expect({ status: answer.status, body: body(answer) }).toEqual({ status: 409, body: { schema: 1, code: 'backup-off', member: null } })
  })

  it('lists no set and no target while outbound work is off, whatever the environment names', async () => {
    temp.writeTree({ [`backups/started/${OLD}`]: '' })
    const { api, owner, forge } = await start({ FORGE_BACKUP_DIR: temp.resolve('backups'), FORGE_OUTBOUND: 'off' })
    const answer = await api('GET', '/backups', owner)
    await forge.stop()
    expect(body(answer)).toEqual({ schema: 1, target: null, sets: [], next: null })
  })

  it('refuses to run a backup while outbound work is off', async () => {
    const { api, owner, forge } = await start({ FORGE_BACKUP_DIR: temp.resolve('backups'), FORGE_OUTBOUND: 'off' })
    const answer = await api('POST', '/backups', owner)
    await forge.stop()
    expect(body(answer)).toEqual({ schema: 1, code: 'backup-off', member: null })
  })

  it('lists the store of the environment as a directory', async () => {
    const { api, owner, forge } = await start()
    const answer = await api('GET', '/backups', owner)
    await forge.stop()
    expect(body(answer)).toEqual({ schema: 1, target: 'directory', sets: [], next: null })
  })

  it('lists a store the options gave as the instance’s own', async () => {
    const { api, owner, forge } = await start({}, { backupStore: directoryBackupStore(temp.resolve('backups')) })
    const answer = await api('GET', '/backups', owner)
    await forge.stop()
    expect(body(answer)).toEqual({ schema: 1, target: 'own', sets: [], next: null })
  })

  it('prefers a store the options gave over the environment’s, and reports that both were set', async () => {
    temp.writeTree({ [`own/started/${OLD}`]: '' })
    const { api, owner, forge } = await start(
      { FORGE_BACKUP_DIR: temp.resolve('backups') },
      { backupStore: directoryBackupStore(temp.resolve('own')) }
    )
    const answer = await api('GET', '/backups', owner)
    await forge.stop()
    expect({
      sets: (body(answer)['sets'] as { set: string }[]).map((entry) => entry.set),
      reported: forge.written.filter((line) => line.includes('code=backup-store-option')).length,
    }).toEqual({ sets: [OLD], reported: 1 })
  })

  it('describes a complete set from its manifest', async () => {
    temp.writeTree({ [`backups/started/${OLD}`]: '', [`backups/manifests/${OLD}.json`]: JSON.stringify(MANIFEST) })
    const { api, owner, forge } = await start()
    const answer = await api('GET', '/backups', owner)
    await forge.stop()
    expect(body(answer)['sets']).toEqual([{ set: OLD, complete: true, startedAt: 1764554400000, objects: 2, bytes: 8 }])
  })

  it('describes an incomplete set by the objects the store holds of it', async () => {
    temp.writeTree({
      [`backups/started/${OLD}`]: '',
      [`backups/sets/${OLD}/repositories/${'b'.repeat(32)}.bundle`]: 'bundle',
      [`backups/sets/${OLD}/forge.db`]: 'db',
    })
    const { api, owner, forge } = await start()
    const answer = await api('GET', '/backups', owner)
    await forge.stop()
    expect(body(answer)['sets']).toEqual([{ set: OLD, complete: false, startedAt: null, objects: 2, bytes: 8 }])
  })

  it('answers a page of sets in the order of their ids, and the cursor of the next', async () => {
    temp.writeTree({ [`backups/started/${OLD}`]: '', [`backups/started/${OLDER}`]: '', [`backups/started/${OLDEST}`]: '' })
    const { api, owner, forge } = await start()
    const answer = await api('GET', '/backups?limit=2', owner)
    await forge.stop()
    expect({ sets: (body(answer)['sets'] as { set: string }[]).map((entry) => entry.set), next: body(answer)['next'] }).toEqual({
      sets: [OLDEST, OLDER],
      next: OLDER,
    })
  })

  it('answers the sets after a cursor', async () => {
    temp.writeTree({ [`backups/started/${OLD}`]: '', [`backups/started/${OLDER}`]: '', [`backups/started/${OLDEST}`]: '' })
    const { api, owner, forge } = await start()
    const answer = await api('GET', `/backups?limit=2&after=${OLDER}`, owner)
    await forge.stop()
    expect({ sets: (body(answer)['sets'] as { set: string }[]).map((entry) => entry.set), next: body(answer)['next'] }).toEqual({
      sets: [OLD],
      next: null,
    })
  })

  it('reads further pages of a store whose pages hold one set each', async () => {
    temp.writeTree({ [`backups/started/${OLD}`]: '', [`backups/started/${OLDER}`]: '', [`backups/started/${OLDEST}`]: '' })
    const inner = directoryBackupStore(temp.resolve('backups'))
    const short: BackupStore = {
      ...inner,
      list: async (prefix, after, signal) => {
        const [first] = (await inner.list(prefix, after, signal)).objects
        return first === undefined ? { objects: [], next: null } : { objects: [first], next: first.key }
      },
    }
    const { api, owner, forge } = await start({}, { backupStore: short })
    const answer = await api('GET', '/backups?limit=2', owner)
    await forge.stop()
    expect({ sets: (body(answer)['sets'] as { set: string }[]).map((entry) => entry.set), next: body(answer)['next'] }).toEqual({
      sets: [OLDEST, OLDER],
      next: OLDER,
    })
  })

  it('refuses a cursor that is no set id', async () => {
    const { api, owner, forge } = await start()
    const answer = await api('GET', '/backups?after=..%2F..', owner)
    await forge.stop()
    expect({ status: answer.status, body: body(answer) }).toEqual({ status: 400, body: { schema: 1, code: 'invalid', member: 'after' } })
  })

  it('runs a backup now and answers its set id', async () => {
    const { api, owner, forge } = await start()
    const answer = await api('POST', '/backups', owner)
    await forge.stop()
    expect({ status: answer.status, body: body(answer) }).toEqual({ status: 202, body: { schema: 1, set: FIRST } })
  })

  it('reports the turn of a backup in the status', async () => {
    const { api, owner } = await start()
    await api('POST', '/backups', owner)
    await waitFor(async () =>
      expect(body(await api('GET', '/status', owner))['lastBackup']).toEqual({ set: FIRST, startedAt: NOW, endedAt: NOW, error: null })
    )
  })

  it('lists the set a backup wrote', async () => {
    const { api, owner } = await start()
    await api('POST', '/backups', owner)
    await waitFor(async () =>
      expect(body(await api('GET', '/backups', owner))['sets']).toEqual([
        { set: FIRST, complete: true, startedAt: NOW, objects: 0, bytes: 0 },
      ])
    )
  })

  describe('with a store that refuses to list', () => {
    const refusing = (): BackupStore => ({
      ...directoryBackupStore(temp.resolve('backups')),
      list: async () => {
        throw new Error('backup-store-status-403')
      },
    })

    it('answers 503 backup-failed to a backup that cannot name its set', async () => {
      const { api, owner, forge } = await start({}, { backupStore: refusing() })
      const answer = await api('POST', '/backups', owner)
      await forge.stop()
      expect({ status: answer.status, body: body(answer) }).toEqual({
        status: 503,
        body: { schema: 1, code: 'backup-failed', member: null },
      })
    })

    it('records why in the status, with no set', async () => {
      const { api, owner, forge } = await start({}, { backupStore: refusing() })
      await api('POST', '/backups', owner)
      const status = body(await api('GET', '/status', owner))
      await forge.stop()
      expect(status['lastBackup']).toEqual({ set: null, startedAt: NOW, endedAt: NOW, error: 'backup-store-status-403' })
    })

    it('reports the failed backup', async () => {
      const { api, owner, forge } = await start({}, { backupStore: refusing() })
      await api('POST', '/backups', owner)
      await forge.stop()
      expect(forge.written.filter((line) => line.includes('code=backup-failed')).length).toBe(1)
    })
  })

  it('refuses a second backup while one runs', async () => {
    const gate = createDeferred<void>()
    const inner = directoryBackupStore(temp.resolve('backups'))
    const held: BackupStore = {
      ...inner,
      put: async (key, object, signal) => {
        if (key.startsWith('manifests/')) await gate.promise
        await inner.put(key, object, signal)
      },
    }
    const { api, owner, forge } = await start({}, { backupStore: held })
    await api('POST', '/backups', owner)
    const answer = await api('POST', '/backups', owner)
    gate.resolve()
    await forge.stop()
    expect({ status: answer.status, body: body(answer) }).toEqual({
      status: 409,
      body: { schema: 1, code: 'backup-running', member: null },
    })
  })
})

describe('the backup schedule of an instance', () => {
  const temp = useTempDir()

  it('writes a set at the boot of an instance that never wrote one', async () => {
    const owned = await startOwned({ dataDir: temp.mkdir('data'), env: { FORGE_BACKUP_DIR: temp.resolve('backups') } })
    await waitFor(() => expect(temp.exists(`backups/manifests/${FIRST}.json`)).toBe(true))
    await owned.forge.stop()
  })

  it('writes none while outbound work is off', async () => {
    const owned = await startOwned({
      dataDir: temp.mkdir('data'),
      env: { FORGE_BACKUP_DIR: temp.resolve('backups'), FORGE_OUTBOUND: 'off' },
    })
    await owned.api('GET', '/status', owned.owner)
    await owned.forge.stop()
    expect(temp.exists('backups')).toBe(false)
  })
})
