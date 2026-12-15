import type { BackupBench } from '../__test-utils__/backups'
import type { ForgeStores } from '../runtime'
import type { BackupStore } from './store'
import { mkdirSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { afterEach } from 'node:test'
import { createDeferred, describe, expect, it } from '@hyperfrontend/testing'
import { useTempDir } from '@hyperfrontend/testing/fs'
import { backupBench } from '../__test-utils__/backups'
import { OWNED } from '../__test-utils__/owner'
import { refusedForge, startForge } from '../__test-utils__/service'
import { issueOwnerToken } from '../commands/token'
import { dataLayout, markRestoring, prepareDataDirectory } from '../data-dir'
import { bindInstance } from '../instance'
import { openDefaultStores } from '../open-stores'
import { restoreForge } from './restore'

const WIDGETS = 'a'.repeat(32)
const UNFINISHED = 'a restore that has not finished: if none is running,'

// why: a test that fails before its own close leaves a database open, and a spec file's process that still holds one never exits
const opened: ForgeStores[] = []

/**
 * Backs up an instance of one repository and a database.
 *
 * @param root - The spec's directory.
 * @returns The bench, with one set in its store.
 */
async function backedUp(root: string): Promise<BackupBench> {
  const data = join(root, 'data')
  mkdirSync(data)
  const stores = openDefaultStores(data, () => undefined)
  opened.push(stores)
  await bindInstance(prepareDataDirectory(data), stores.metadata, 'forge')
  const bench = await backupBench({ root, stores })
  await bench.repository('widgets', WIDGETS)
  bench.send(bench.directory(WIDGETS), `${bench.commit('one')}:refs/heads/main`)
  await bench.turn()
  return bench
}

/**
 * Leaves a target as a process that is ended while it restores the database leaves it: the store never answers for that object, so
 * nothing after it runs, and what was written stays as it is.
 *
 * @param store - The store that holds the set.
 * @param target - Where the restore writes, absent before it.
 */
async function cutShort(store: BackupStore, target: string): Promise<void> {
  const reached = createDeferred<void>()
  const stuck: BackupStore = {
    ...store,
    get: (key, signal) => {
      if (!key.endsWith('forge.db')) return store.get(key, signal)
      reached.resolve()
      return createDeferred<null>().promise
    },
  }
  void restoreForge({ store: stuck, set: 'latest', target })
  await reached.promise
}

/**
 * Leaves a target as a process that is ended after the last write of its restore and before the removal of the mark leaves it.
 *
 * @param store - The store that holds the set.
 * @param target - Where the restore writes, absent before it.
 */
async function cutAtTheEnd(store: BackupStore, target: string): Promise<void> {
  await restoreForge({ store, set: 'latest', target })
  markRestoring(dataLayout(target))
}

describe('a restore that has not finished', () => {
  afterEach(async () => {
    for (const stores of opened.splice(0)) await stores.close()
  })
  const temp = useTempDir()
  const target = (): string => join(temp.path, 'restored')

  it('says so in the target before it writes anything else', async () => {
    const { store } = await backedUp(temp.path)
    const held: string[][] = []
    const watched: BackupStore = {
      ...store,
      get: (key, signal) => {
        if (key.endsWith('.bundle') || key.endsWith('.db')) held.push(readdirSync(target()).filter((name) => name.startsWith('restore')))
        return store.get(key, signal)
      },
    }
    await restoreForge({ store: watched, set: 'latest', target: target() })
    expect(held).toEqual([['restore-incomplete'], ['restore-incomplete']])
  })

  it('leaves its mark beside the repositories when its process is ended', async () => {
    const { store } = await backedUp(temp.path)
    await cutShort(store, target())
    expect({ root: readdirSync(target()).sort(), repositories: readdirSync(join(target(), 'repositories')) }).toEqual({
      root: ['git-home', 'repositories', 'restore-incomplete', 'tmp', 'trash'],
      repositories: [`${WIDGETS}.git`],
    })
  })

  for (const [when, cut] of [
    ['part way', cutShort],
    ['after its last write', cutAtTheEnd],
  ] as const) {
    it(`starts no instance on a target cut ${when}`, async () => {
      const { store } = await backedUp(temp.path)
      await cut(store, target())
      expect(await refusedForge({ dataDir: target() })).toEqual({
        exitCode: 1,
        output: expect.stringContaining(`FORGE_DATA_DIR holds ${UNFINISHED} restore the set again, into an empty directory`),
      })
    })

    it(`writes no token into a target cut ${when}`, async () => {
      const { store } = await backedUp(temp.path)
      await cut(store, target())
      await expect(issueOwnerToken({ dataDir: target(), settings: OWNED, scopes: ['admin'], days: 1, name: 'recovery' })).rejects.toThrow(
        `the data directory holds ${UNFINISHED} restore the set again, into an empty directory`
      )
    })

    it(`restores nothing into a target cut ${when}`, async () => {
      const { store } = await backedUp(temp.path)
      await cut(store, target())
      await expect(restoreForge({ store, set: 'latest', target: target() })).rejects.toThrow(
        `the target holds ${UNFINISHED} delete what it holds, or restore into another directory`
      )
    })
  }

  it('starts an instance on a target whose restore finished', async () => {
    const { store } = await backedUp(temp.path)
    await restoreForge({ store, set: 'latest', target: target() })
    const stores = openDefaultStores(target(), () => undefined)
    opened.push(stores)
    const forge = await startForge({
      dataDir: target(),
      stores: { ...stores, close: async () => undefined },
      env: { FORGE_OUTBOUND: 'off' },
    })
    expect((await forge.send('GET', '/readyz')).status).toBe(200)
  })
})
