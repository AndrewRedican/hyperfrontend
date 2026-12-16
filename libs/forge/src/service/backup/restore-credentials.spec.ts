import type { ForgeStores } from '../runtime'
import type { RestoreOptions } from './restore'
import type { BackupStore } from './store'
import { mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { afterEach } from 'node:test'
import { describe, expect, it } from '@hyperfrontend/testing'
import { useTempDir } from '@hyperfrontend/testing/fs'
import { backupBench } from '../__test-utils__/backups'
import { OWNED, startOwned } from '../__test-utils__/owner'
import { memoryStores } from '../__test-utils__/stores'
import { issueOwnerToken } from '../commands/token'
import { openDefaultStores } from '../open-stores'
import { registryCollections } from '../registry/documents'
import { profileIdOf } from '../registry/profiles'
import { createTokenService } from '../registry/tokens'
import { restoreForge } from './restore'
import { dropTokens } from './restore-credentials'

// why: a test that fails before its own close leaves a database open, and a spec file's process that still holds one never exits
const opened: ForgeStores[] = []

/**
 * Opens the SQLite stores of a data directory, closed after the test whatever its outcome and not by an instance that runs on them.
 *
 * @param directory - Where `forge.db` is.
 * @returns The stores, over that file.
 */
function storesIn(directory: string): ForgeStores {
  const stores = openDefaultStores(directory, () => undefined)
  opened.push(stores)
  return { ...stores, close: async () => undefined }
}

/** A backup of an instance whose owner had signed in and held a token. */
interface SignedInBackup {
  /** The store that holds the set. */
  readonly store: BackupStore
  /** The owner's session cookie on the source. */
  readonly cookie: string
  /** The owner's token for the owner's API, as an `Authorization` header holds it. */
  readonly bearer: string
}

/**
 * Runs an instance on SQLite stores, signs its owner in, makes them a token, and backs the instance up once.
 *
 * @param root - The spec's directory.
 * @returns The store with one set, and the two credentials the set was made beside.
 */
async function signedInBackup(root: string): Promise<SignedInBackup> {
  const dataDir = join(root, 'data')
  mkdirSync(dataDir)
  const stores = storesIn(dataDir)
  const { forge, owner } = await startOwned({ dataDir, stores })
  const token = await issueOwnerToken({ dataDir, settings: OWNED, scopes: ['admin'], days: 1, name: 'ci' })
  await forge.stop()
  const bench = await backupBench({ root, stores })
  await bench.turn()
  return { store: bench.store, cookie: owner, bearer: `Bearer ${token}` }
}

describe('what a restore does with the credentials of a set', () => {
  afterEach(async () => {
    for (const stores of opened.splice(0)) await stores.close()
  })
  const temp = useTempDir()

  /**
   * Restores the set, starts an instance on the target under the session keys of the source, and asks its owner's API with a credential.
   *
   * @param store - The store that holds the set.
   * @param credential - The credential, or `null` for the cookie of a sign-in on the restored instance.
   * @param tokens - The option the restore is given for the tokens; none when omitted.
   * @returns The status of the answer.
   */
  async function asked(store: BackupStore, credential: string | null, tokens?: RestoreOptions['tokens']): Promise<number> {
    const target = join(temp.path, 'restored')
    await restoreForge({ store, set: 'latest', target, tokens })
    const { api, forge, owner } = await startOwned({ dataDir: target, stores: storesIn(target), env: { FORGE_OUTBOUND: 'off' } })
    const answer = await api('GET', '/status', credential ?? owner)
    await forge.stop()
    return answer.status
  }

  it('refuses a session of before the restore', async () => {
    const { store, cookie } = await signedInBackup(temp.path)
    expect(await asked(store, cookie)).toBe(401)
  })

  it('takes a sign-in of after the restore', async () => {
    const { store } = await signedInBackup(temp.path)
    expect(await asked(store, null)).toBe(200)
  })

  it('keeps the tokens when it is not told', async () => {
    const { store, bearer } = await signedInBackup(temp.path)
    expect(await asked(store, bearer)).toBe(200)
  })

  it('keeps the tokens when it is told to', async () => {
    const { store, bearer } = await signedInBackup(temp.path)
    expect(await asked(store, bearer, 'keep')).toBe(200)
  })

  it('refuses a token of the set when it is told to drop them', async () => {
    const { store, bearer } = await signedInBackup(temp.path)
    expect(await asked(store, bearer, 'drop')).toBe(401)
  })

  it('refuses any other word for the tokens', async () => {
    const { store } = await backupBench({ root: temp.path })
    const tokens = 'Drop' as unknown as RestoreOptions['tokens']
    await expect(restoreForge({ store, set: 'latest', target: join(temp.path, 'restored'), tokens })).rejects.toThrow(
      'tokens must be keep or drop'
    )
  })

  it('drops every token over many pages, with the index of whose they are', async () => {
    const stores = memoryStores(() => 1000)
    const collections = registryCollections(stores.metadata)
    const service = createTokenService({
      collections,
      tenant: 'forge',
      settings: OWNED,
      prefix: 'forge_',
      audit: stores.audit,
      now: () => 1000,
    })
    const maker = { profile: profileIdOf('https://one.test', 'alice'), issuer: 'https://one.test', subject: 'alice' }
    for (let index = 0; index < 201; index++) await service.issue(maker, `t${index}`, 'read', 1, null, 'form')
    await dropTokens(stores, 'forge')
    expect({ tokens: (await collections.tokens.list('forge')).data, owners: (await collections.tokenOwners.list('forge')).data }).toEqual({
      tokens: [],
      owners: [],
    })
  })
})
