import type { BackupBench } from '../__test-utils__/backups'
import type { ForgeStores } from '../runtime'
import type { BackupManifest } from './set'
import { createHash } from 'node:crypto'
import { appendFileSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, truncateSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterEach } from 'node:test'
import { fileURLToPath } from 'node:url'
import { createURL } from '@hyperfrontend/immutable-api-utils/built-in-copy/url'
import { storeLease } from '@hyperfrontend/server/store'
import { describe, expect, it } from '@hyperfrontend/testing'
import { useTempDir } from '@hyperfrontend/testing/fs'
import { backupBench } from '../__test-utils__/backups'
import { startForge } from '../__test-utils__/service'
import { dataLayout, prepareDataDirectory, readInstanceMark, repositoryDirectory } from '../data-dir'
import { bindInstance, LEASE_NAME } from '../instance'
import { openDefaultStores } from '../open-stores'
import { restoreForge } from './restore'

const WIDGETS = 'a'.repeat(32)
const GADGETS = 'b'.repeat(32)
// note: The bench's clock stands at 2025-12-09T00:00:00.000Z, and a second set of the same millisecond takes the next id.
const SET = '20251209000000000'
const NEXT = '20251209000000001'
const BUNDLE = join('sets', SET, 'repositories', `${WIDGETS}.bundle`)
const LISTING = ['for-each-ref', '--format=%(objectname) %(refname)']
const STAND_IN = fileURLToPath(createURL('../__test-utils__/stand-in-git.ts', import.meta.url))

// why: a test that fails before its own close leaves a database open, and a spec file's process that still holds one never exits
const opened: ForgeStores[] = []

/**
 * Closes the stores a test opened. A suite registers it before its temporary directory, since a suite's hooks run in the order they were
 * registered: Windows refuses to delete a directory while a file in it is open.
 *
 * @returns Once every store is closed.
 */
async function closeOpened(): Promise<void> {
  for (const stores of opened.splice(0)) await stores.close()
}

/**
 * Opens the SQLite stores of a data directory, closed after the test whatever its outcome.
 *
 * @param directory - Where `forge.db` is: the source's data directory, or a restored target.
 * @returns The stores, over that file.
 */
function storesIn(directory: string): ForgeStores {
  const stores = openDefaultStores(directory, () => undefined)
  opened.push(stores)
  return stores
}

/**
 * Builds a source instance with one repository that has a branch, a tag and a ref under `refs/remotes/`, and backs it up once.
 *
 * @param root - The spec's directory.
 * @param stores - Real stores of the source, or none for stores that cannot copy themselves.
 * @returns The bench, with one set in its store.
 */
async function backedUp(root: string, stores?: ForgeStores): Promise<BackupBench> {
  const bench = await backupBench(stores === undefined ? { root, copies: false } : { root, stores })
  await bench.repository('widgets', WIDGETS)
  const commit = bench.commit('one')
  bench.send(bench.directory(WIDGETS), `${commit}:refs/heads/main`, `${commit}:refs/tags/v1`, `${commit}:refs/remotes/origin/main`)
  await bench.turn()
  return bench
}

/**
 * Builds a source instance on SQLite stores that is bound to its data directory and holds its lease for an hour, and backs it up once.
 *
 * @param root - The spec's directory.
 * @returns The bench, and the instance id the source's stores hold.
 */
async function backedUpWithDatabase(root: string): Promise<readonly [BackupBench, string]> {
  const data = join(root, 'data')
  mkdirSync(data)
  const stores = storesIn(data)
  const instance = await bindInstance(prepareDataDirectory(data), stores.metadata, 'forge')
  await storeLease(stores.keyValue, 'forge', { holder: 'source' }).acquire(LEASE_NAME, 3600000)
  return [await backedUp(root, stores), instance]
}

/**
 * Lists the refs of a bare repository.
 *
 * @param bench - The bench, whose Git client reads them.
 * @param directory - The repository's directory.
 * @returns What `for-each-ref` printed: the object id and the name of each ref.
 */
function refsOf(bench: BackupBench, directory: string): string {
  return bench.client.local(['--git-dir', directory, ...LISTING], bench.work).stdout
}

/**
 * Rewrites a set's manifest in the bench's store, as anyone who can write to the store could.
 *
 * @param bench - The bench, whose store's directory is edited.
 * @param change - Answers the manifest to write from the one that was read.
 */
function rewriteManifest(bench: BackupBench, change: (manifest: BackupManifest) => unknown): void {
  const file = join(bench.target, 'manifests', `${SET}.json`)
  writeFileSync(file, JSON.stringify(change(JSON.parse(readFileSync(file, 'utf8')) as BackupManifest)))
}

/**
 * Settles a restore and answers the message it rejected with.
 *
 * @param restore - A restore, started.
 * @returns The rejection's message, or `null` when it completed.
 */
async function refusalOf(restore: Promise<unknown>): Promise<string | null> {
  return restore.then(
    () => null,
    (error: Error) => error.message
  )
}

describe('a restore', () => {
  const temp = useTempDir()
  const target = (): string => join(temp.path, 'restored')

  it('answers the set, each repository with its refs, and that no database was in a set without one', async () => {
    const bench = await backedUp(temp.path)
    expect(await restoreForge({ store: bench.store, set: 'latest', target: target() })).toEqual({
      set: SET,
      repositories: [{ path: 'acme/widgets', refs: 3, heads: 'match' }],
      database: 'absent',
    })
  })

  it('restores every ref at the object the source has it at, those under refs/remotes among them', async () => {
    const bench = await backedUp(temp.path)
    await restoreForge({ store: bench.store, set: 'latest', target: target() })
    expect(refsOf(bench, repositoryDirectory(dataLayout(target()), WIDGETS))).toBe(refsOf(bench, bench.directory(WIDGETS)))
  })

  it('keeps a ref under refs/remotes', async () => {
    const bench = await backedUp(temp.path)
    await restoreForge({ store: bench.store, set: 'latest', target: target() })
    expect(refsOf(bench, repositoryDirectory(dataLayout(target()), WIDGETS))).toContain(' refs/remotes/origin/main')
  })

  it('points HEAD at the default branch the set recorded', async () => {
    const bench = await backupBench({ root: temp.path, copies: false })
    await bench.repository('gadgets', GADGETS, { defaultBranch: 'trunk' })
    bench.send(bench.directory(GADGETS), `${bench.commit('one')}:refs/heads/trunk`)
    await bench.turn()
    await restoreForge({ store: bench.store, set: 'latest', target: target() })
    expect(readFileSync(join(repositoryDirectory(dataLayout(target()), GADGETS), 'HEAD'), 'utf8').trim()).toBe('ref: refs/heads/trunk')
  })

  it('restores an empty repository empty', async () => {
    const bench = await backupBench({ root: temp.path, copies: false })
    await bench.repository('gadgets', GADGETS)
    await bench.turn()
    expect((await restoreForge({ store: bench.store, set: 'latest', target: target() })).repositories).toEqual([
      { path: 'acme/gadgets', refs: 0, heads: 'match' },
    ])
  })

  it('makes the bare repository of an empty one', async () => {
    const bench = await backupBench({ root: temp.path, copies: false })
    await bench.repository('gadgets', GADGETS)
    await bench.turn()
    await restoreForge({ store: bench.store, set: 'latest', target: target() })
    const directory = repositoryDirectory(dataLayout(target()), GADGETS)
    expect(bench.client.local(['--git-dir', directory, 'rev-parse', '--is-bare-repository'], bench.work).stdout.trim()).toBe('true')
  })

  it('leaves the directories a data directory has, and no database or mark for a set without one', async () => {
    const bench = await backedUp(temp.path)
    await restoreForge({ store: bench.store, set: 'latest', target: target() })
    expect(readdirSync(target()).sort()).toEqual(['git-home', 'repositories', 'tmp', 'trash'])
  })

  it('leaves nothing in the tmp it downloaded into', async () => {
    const bench = await backedUp(temp.path)
    await restoreForge({ store: bench.store, set: 'latest', target: target() })
    expect(readdirSync(join(target(), 'tmp'))).toEqual([])
  })

  it('writes no instance mark for a set without a database', async () => {
    const bench = await backedUp(temp.path)
    await restoreForge({ store: bench.store, set: 'latest', target: target() })
    expect(readInstanceMark(dataLayout(target()))).toBeNull()
  })

  it('restores into a target that is an empty directory', async () => {
    const bench = await backedUp(temp.path)
    mkdirSync(target())
    expect((await restoreForge({ store: bench.store, set: 'latest', target: target() })).set).toBe(SET)
  })

  it('runs the git it is given', async () => {
    const bench = await backedUp(temp.path)
    expect(
      await refusalOf(restoreForge({ store: bench.store, set: 'latest', target: target(), git: [join(temp.path, 'no-such-git')] }))
    ).not.toBeNull()
  })

  it('takes the newest complete set for latest', async () => {
    const bench = await backedUp(temp.path)
    await bench.turn()
    expect((await restoreForge({ store: bench.store, set: 'latest', target: target() })).set).toBe(NEXT)
  })

  it('takes the newest complete set over a newer one that has no manifest', async () => {
    const bench = await backedUp(temp.path)
    await bench.turn()
    rmSync(join(bench.target, 'manifests', `${NEXT}.json`))
    expect((await restoreForge({ store: bench.store, set: 'latest', target: target() })).set).toBe(SET)
  })

  it('restores the set whose id it is given', async () => {
    const bench = await backedUp(temp.path)
    await bench.turn()
    expect((await restoreForge({ store: bench.store, set: SET, target: target() })).set).toBe(SET)
  })
})

describe('a restore of a set with a database', () => {
  afterEach(closeOpened)
  const temp = useTempDir()
  const target = (): string => join(temp.path, 'restored')

  it('says the database was restored', async () => {
    const [bench] = await backedUpWithDatabase(temp.path)
    expect((await restoreForge({ store: bench.store, set: 'latest', target: target() })).database).toBe('restored')
  })

  it('brings the registry back', async () => {
    const [bench] = await backedUpWithDatabase(temp.path)
    await restoreForge({ store: bench.store, set: 'latest', target: target() })
    expect((await storesIn(target()).metadata.get('forge', 'repositories', 'acme/widgets'))?.value).toMatchObject({ id: WIDGETS })
  })

  it('deletes the lease the original held', async () => {
    const [bench] = await backedUpWithDatabase(temp.path)
    await restoreForge({ store: bench.store, set: 'latest', target: target() })
    expect(await storesIn(target()).keyValue.get('forge', `lease/${LEASE_NAME}`)).toBeNull()
  })

  it('leaves the lease of the source where it is', async () => {
    const [bench] = await backedUpWithDatabase(temp.path)
    await restoreForge({ store: bench.store, set: 'latest', target: target() })
    expect(await bench.stores.keyValue.get('forge', `lease/${LEASE_NAME}`)).not.toBeNull()
  })

  it('binds the target to the instance the database names', async () => {
    const [bench, instance] = await backedUpWithDatabase(temp.path)
    await restoreForge({ store: bench.store, set: 'latest', target: target() })
    expect(readInstanceMark(dataLayout(target()))).toEqual({ tenant: 'forge', instance })
  })

  it('refuses a database that holds no instance of the tenant it is given', async () => {
    const [bench] = await backedUpWithDatabase(temp.path)
    expect(await refusalOf(restoreForge({ store: bench.store, set: 'latest', target: target(), tenant: 'other' }))).toBe(
      "the set's database holds no instance of the tenant other"
    )
  })

  it('refuses a database whose size is not the manifest’s', async () => {
    const [bench] = await backedUpWithDatabase(temp.path)
    appendFileSync(join(bench.target, 'sets', SET, 'forge.db'), 'more')
    expect(await refusalOf(restoreForge({ store: bench.store, set: 'latest', target: target() }))).toBe(
      `the object sets/${SET}/forge.db is not what the set's manifest says: its size or its SHA-256 differs`
    )
  })

  it('starts an instance on the restored target at once, the lease of its original still running', async () => {
    const [bench] = await backedUpWithDatabase(temp.path)
    await restoreForge({ store: bench.store, set: 'latest', target: target() })
    const forge = await startForge({ dataDir: target(), stores: storesIn(target()), env: { FORGE_OUTBOUND: 'off' } })
    const answer = await forge.send('GET', '/readyz')
    await forge.stop()
    expect(answer.status).toBe(200)
  })
})

describe('a restore that is refused', () => {
  const temp = useTempDir()
  const target = (): string => join(temp.path, 'restored')
  const differs = `the object sets/${SET}/repositories/${WIDGETS}.bundle is not what the set's manifest says: its size or its SHA-256 differs`

  it('refuses a target that holds a file', async () => {
    const bench = await backedUp(temp.path)
    temp.write('restored/kept.txt', 'kept')
    expect(await refusalOf(restoreForge({ store: bench.store, set: 'latest', target: target() }))).toBe(
      'the target holds files; restore into an empty directory'
    )
  })

  it('leaves what a refused target holds', async () => {
    const bench = await backedUp(temp.path)
    temp.write('restored/kept.txt', 'kept')
    await refusalOf(restoreForge({ store: bench.store, set: 'latest', target: target() }))
    expect(readdirSync(target())).toEqual(['kept.txt'])
  })

  it('refuses a target that is a file', async () => {
    const bench = await backedUp(temp.path)
    temp.write('restored', 'a file')
    expect(await refusalOf(restoreForge({ store: bench.store, set: 'latest', target: target() }))).toBe(
      'the target holds files; restore into an empty directory'
    )
  })

  it('refuses a store without a complete set', async () => {
    const bench = await backupBench({ root: temp.path, copies: false })
    temp.write(join('backups', 'started', SET), '')
    expect(await refusalOf(restoreForge({ store: bench.store, set: 'latest', target: target() }))).toBe(
      'the backup store holds no complete set'
    )
  })

  it('makes no target for a set it does not find', async () => {
    const bench = await backupBench({ root: temp.path, copies: false })
    await refusalOf(restoreForge({ store: bench.store, set: 'latest', target: target() }))
    expect(statSync(target(), { throwIfNoEntry: false })).toBeUndefined()
  })

  it('refuses a set id the store holds no set of', async () => {
    const bench = await backedUp(temp.path)
    expect(await refusalOf(restoreForge({ store: bench.store, set: '20200101000000000', target: target() }))).toBe(
      'the set 20200101000000000 has no manifest that can be read: it is incomplete, damaged, or not in this store'
    )
  })

  it('refuses a set whose manifest is gone', async () => {
    const bench = await backedUp(temp.path)
    rmSync(join(bench.target, 'manifests', `${SET}.json`))
    expect(await refusalOf(restoreForge({ store: bench.store, set: SET, target: target() }))).toBe(
      `the set ${SET} has no manifest that can be read: it is incomplete, damaged, or not in this store`
    )
  })

  it('refuses a set that is neither an id nor latest', async () => {
    const bench = await backedUp(temp.path)
    expect(await refusalOf(restoreForge({ store: bench.store, set: '../manifests', target: target() }))).toBe(
      'the set must be a set id of 17 digits, or latest'
    )
  })

  it('refuses a set whose bundle is gone', async () => {
    const bench = await backedUp(temp.path)
    rmSync(join(bench.target, BUNDLE))
    expect(await refusalOf(restoreForge({ store: bench.store, set: 'latest', target: target() }))).toBe(
      `the set names an object the backup store does not hold: sets/${SET}/repositories/${WIDGETS}.bundle`
    )
  })

  it('refuses a manifest that names an object of another key', async () => {
    const bench = await backedUp(temp.path)
    rewriteManifest(bench, (manifest) => ({
      ...manifest,
      repositories: manifest.repositories.map((entry) => ({ ...entry, bundle: { ...entry.bundle, key: `manifests/${SET}.json` } })),
    }))
    expect(await refusalOf(restoreForge({ store: bench.store, set: 'latest', target: target() }))).toBe(
      `the set's manifest names another object where sets/${SET}/repositories/${WIDGETS}.bundle belongs`
    )
  })

  it('refuses a bundle longer than the manifest says', async () => {
    const bench = await backedUp(temp.path)
    appendFileSync(join(bench.target, BUNDLE), 'more')
    expect(await refusalOf(restoreForge({ store: bench.store, set: 'latest', target: target() }))).toBe(differs)
  })

  it('refuses a bundle shorter than the manifest says', async () => {
    const bench = await backedUp(temp.path)
    truncateSync(join(bench.target, BUNDLE), statSync(join(bench.target, BUNDLE)).size - 1)
    expect(await refusalOf(restoreForge({ store: bench.store, set: 'latest', target: target() }))).toBe(differs)
  })

  it('refuses a bundle of the size the manifest says whose SHA-256 is another', async () => {
    const bench = await backedUp(temp.path)
    const bytes = readFileSync(join(bench.target, BUNDLE))
    bytes[bytes.length - 1] = (bytes[bytes.length - 1] as number) ^ 1
    writeFileSync(join(bench.target, BUNDLE), bytes)
    expect(await refusalOf(restoreForge({ store: bench.store, set: 'latest', target: target() }))).toBe(differs)
  })

  it('refuses a bundle Git refuses, though it is what the manifest says', async () => {
    const bench = await backedUp(temp.path)
    writeFileSync(join(bench.target, BUNDLE), 'no bundle')
    rewriteManifest(bench, (manifest) => ({
      ...manifest,
      repositories: manifest.repositories.map((entry) => ({
        ...entry,
        bundle: { ...entry.bundle, size: 9, sha256: createHash('sha256').update('no bundle').digest('hex') },
      })),
    }))
    expect(await refusalOf(restoreForge({ store: bench.store, set: 'latest', target: target() }))).toBe(
      `git refused the bundle of repository ${WIDGETS}`
    )
  })

  // how: the stand-in Git fails the one subcommand named and runs the real Git for every other call, so each step after the bundle's check fails alone
  for (const [subcommand, sentence] of [
    ['fetch', 'git could not fetch the bundle'],
    ['fsck', 'git fsck found a fault in the objects'],
    ['for-each-ref', 'git could not list the refs'],
  ] as const) {
    it(`refuses a repository whose ${subcommand} fails, in a sentence that names the step`, async () => {
      const bench = await backedUp(temp.path)
      const git = [process.execPath, STAND_IN, `fail:${subcommand}`] as const
      expect(await refusalOf(restoreForge({ store: bench.store, set: 'latest', target: target(), git }))).toBe(
        `${sentence} of repository ${WIDGETS}`
      )
    })
  }

  it('refuses refs that are not those the set recorded', async () => {
    const bench = await backedUp(temp.path)
    rewriteManifest(bench, (manifest) => ({
      ...manifest,
      repositories: manifest.repositories.map((entry) => ({ ...entry, heads: 'f'.repeat(64) })),
    }))
    expect(await refusalOf(restoreForge({ store: bench.store, set: 'latest', target: target() }))).toBe(
      `the restored refs of repository ${WIDGETS} are not those the set recorded`
    )
  })

  it('refuses a default branch Git takes for no branch name', async () => {
    const bench = await backedUp(temp.path)
    rewriteManifest(bench, (manifest) => ({
      ...manifest,
      repositories: manifest.repositories.map((entry) => ({ ...entry, defaultBranch: 'a..b' })),
    }))
    expect(await refusalOf(restoreForge({ store: bench.store, set: 'latest', target: target() }))).toBe(
      `git could not make the directory of repository ${WIDGETS}`
    )
  })

  it('leaves the target an empty directory when it fails part way', async () => {
    const bench = await backedUp(temp.path)
    await bench.repository('gadgets', GADGETS)
    bench.send(bench.directory(GADGETS), `${bench.commit('two')}:refs/heads/main`)
    await bench.turn()
    rmSync(join(bench.target, 'sets', NEXT, 'repositories', `${WIDGETS}.bundle`))
    await refusalOf(restoreForge({ store: bench.store, set: NEXT, target: target() }))
    expect(readdirSync(target())).toEqual([])
  })
})
