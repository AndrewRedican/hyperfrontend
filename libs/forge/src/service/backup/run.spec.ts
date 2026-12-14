import type { BackupBench } from '../__test-utils__/backups'
import type { BackupStore } from './store'
import { createHash } from 'node:crypto'
import { readdirSync, readFileSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from '@hyperfrontend/testing'
import { useTempDir } from '@hyperfrontend/testing/fs'
import { backupBench } from '../__test-utils__/backups'
import { BACKUP_SCHEDULE } from './run'
import { headsDigest } from './set'

const WIDGETS = 'a'.repeat(32)
const GADGETS = 'b'.repeat(32)
// note: The bench's clock stands at 2025-12-09T00:00:00.000Z.
const SET = '20251209000000000'

/**
 * Makes a repository with one commit on `main` and a tag.
 *
 * @param bench - The backups under test, with their data directory.
 * @param name - The repository's name.
 * @param id - Its id.
 * @returns A promise that settles once the repository holds its refs.
 */
async function filled(bench: BackupBench, name: string, id: string): Promise<void> {
  await bench.repository(name, id)
  const commit = bench.commit(`${name}-one`)
  bench.send(bench.directory(id), `${commit}:refs/heads/main`, `${commit}:refs/tags/v1`)
}

/**
 * Settles a turn and answers the message it rejected with.
 *
 * @param turn - A turn of the schedule, started.
 * @returns The rejection's message, or `null` when it completed.
 */
async function failureOf(turn: Promise<void>): Promise<string | null> {
  return turn.then(
    () => null,
    (error: Error) => error.message
  )
}

describe('a backup turn', () => {
  const temp = useTempDir()

  it('writes a marker, a bundle a repository, the database and a manifest', async () => {
    const bench = await backupBench({ root: temp.path })
    await filled(bench, 'widgets', WIDGETS)
    await bench.turn()
    expect(await bench.keys()).toEqual([
      `manifests/${SET}.json`,
      `sets/${SET}/forge.db`,
      `sets/${SET}/repositories/${WIDGETS}.bundle`,
      `started/${SET}`,
    ])
  })

  it('names every repository in path order, each with what its bundle is', async () => {
    const bench = await backupBench({ root: temp.path })
    await filled(bench, 'widgets', WIDGETS)
    await bench.repository('gadgets', GADGETS, { visibility: 'public', defaultBranch: 'trunk' })
    bench.send(bench.directory(GADGETS), `${bench.commit('gadgets-one')}:refs/heads/trunk`)
    await bench.turn()
    expect((await bench.manifests())[0]?.repositories).toEqual([
      {
        id: GADGETS,
        path: 'acme/gadgets',
        visibility: 'public',
        defaultBranch: 'trunk',
        heads: expect.stringMatching(/^[0-9a-f]{64}$/),
        bundle: {
          key: `sets/${SET}/repositories/${GADGETS}.bundle`,
          size: expect.any(Number),
          sha256: expect.stringMatching(/^[0-9a-f]{64}$/),
        },
      },
      {
        id: WIDGETS,
        path: 'acme/widgets',
        visibility: 'private',
        defaultBranch: 'main',
        heads: expect.stringMatching(/^[0-9a-f]{64}$/),
        bundle: {
          key: `sets/${SET}/repositories/${WIDGETS}.bundle`,
          size: expect.any(Number),
          sha256: expect.stringMatching(/^[0-9a-f]{64}$/),
        },
      },
    ])
  })

  it('records the set, the turn’s start and its end', async () => {
    const bench = await backupBench({ root: temp.path })
    await bench.turn()
    expect((await bench.manifests())[0]).toEqual(
      expect.objectContaining({ schema: 1, set: SET, startedAt: 1765238400000, endedAt: 1765238400000 })
    )
  })

  it('announces a bundle with the size and the digest of the file it stored', async () => {
    const bench = await backupBench({ root: temp.path })
    await filled(bench, 'widgets', WIDGETS)
    await bench.turn()
    const bytes = readFileSync(join(bench.target, 'sets', SET, 'repositories', `${WIDGETS}.bundle`))
    expect((await bench.manifests())[0]?.repositories[0]?.bundle).toEqual({
      key: `sets/${SET}/repositories/${WIDGETS}.bundle`,
      size: bytes.length,
      sha256: createHash('sha256').update(bytes).digest('hex'),
    })
  })

  it('writes a bundle Git reads back to every ref of the repository', async () => {
    const bench = await backupBench({ root: temp.path })
    await filled(bench, 'widgets', WIDGETS)
    await bench.turn()
    const listed = bench.client.local(
      ['bundle', 'list-heads', join(bench.target, 'sets', SET, 'repositories', `${WIDGETS}.bundle`)],
      temp.path
    )
    const held = bench.client.local(['--git-dir', bench.directory(WIDGETS), 'for-each-ref', '--format=%(objectname) %(refname)'], temp.path)
    expect(headsDigest(listed.stdout)).toBe(headsDigest(held.stdout))
  })

  it('records the digest of the refs the repository holds, as a restore computes it', async () => {
    const bench = await backupBench({ root: temp.path })
    await filled(bench, 'widgets', WIDGETS)
    await bench.turn()
    const held = bench.client.local(['--git-dir', bench.directory(WIDGETS), 'for-each-ref', '--format=%(objectname) %(refname)'], temp.path)
    expect((await bench.manifests())[0]?.repositories[0]?.heads).toBe(headsDigest(held.stdout))
  })

  it('records a repository with no ref without a bundle', async () => {
    const bench = await backupBench({ root: temp.path })
    await bench.repository('empty', WIDGETS)
    await bench.turn()
    expect((await bench.manifests())[0]?.repositories).toEqual([expect.objectContaining({ id: WIDGETS, heads: null, bundle: null })])
  })

  it('leaves out a repository that is being deleted', async () => {
    const bench = await backupBench({ root: temp.path })
    await filled(bench, 'widgets', WIDGETS)
    await filled(bench, 'gadgets', GADGETS)
    bench.runtime.git.close(WIDGETS)
    await bench.turn()
    expect((await bench.manifests())[0]?.repositories.map((entry) => entry.id)).toEqual([GADGETS])
  })

  it('stores the database’s copy and names it with its size and digest', async () => {
    const bench = await backupBench({ root: temp.path })
    await bench.turn()
    expect({ copy: temp.read(`backups/sets/${SET}/forge.db`), named: (await bench.manifests())[0]?.database }).toEqual({
      copy: 'database',
      named: { key: `sets/${SET}/forge.db`, size: 8, sha256: createHash('sha256').update('database').digest('hex') },
    })
  })

  it('renews the lease before the copy, which blocks the thread', async () => {
    const bench = await backupBench({ root: temp.path })
    await bench.turn()
    expect(bench.state.renewed).toBe(1)
  })

  it('writes a set without a database on stores that cannot copy themselves, and says so', async () => {
    const bench = await backupBench({ root: temp.path, copies: false })
    await bench.turn()
    expect({ database: (await bench.manifests())[0]?.database, codes: bench.codes() }).toEqual({
      database: null,
      codes: ['database-not-backed-up'],
    })
  })

  it('audits the set with its repositories, its bytes and its manifest’s digest', async () => {
    const bench = await backupBench({ root: temp.path })
    await bench.repository('empty', WIDGETS)
    await bench.turn()
    expect(await bench.actions()).toEqual([
      [
        'backup',
        SET,
        {
          repositories: 1,
          bytes: 8,
          manifest: createHash('sha256')
            .update(temp.read(`backups/manifests/${SET}.json`))
            .digest('hex'),
        },
      ],
    ])
  })

  it('leaves nothing in the data directory’s tmp', async () => {
    const bench = await backupBench({ root: temp.path })
    await filled(bench, 'widgets', WIDGETS)
    await bench.turn()
    expect(readdirSync(bench.runtime.layout.tmp)).toEqual([])
  })

  it('holds no background slot while it uploads', async () => {
    const used: number[] = []
    const bench: BackupBench = await backupBench({
      root: temp.path,
      store: (inner): BackupStore => ({
        ...inner,
        put: (key, object, signal) => {
          used.push(bench.runtime.pools.background.inUse())
          return inner.put(key, object, signal)
        },
      }),
    })
    await filled(bench, 'widgets', WIDGETS)
    await bench.turn()
    expect(used).toEqual([0, 0, 0, 0])
  })

  it('abandons what a crashed turn left before it puts anything', async () => {
    const order: string[] = []
    const bench = await backupBench({
      root: temp.path,
      store: (inner): BackupStore => ({
        ...inner,
        put: (key, object, signal) => {
          order.push(`put ${key}`)
          return inner.put(key, object, signal)
        },
        abandon: async () => void order.push('abandon'),
      }),
    })
    await bench.turn()
    expect(order.slice(0, 2)).toEqual(['abandon', `put started/${SET}`])
  })

  it('writes to a store that has nothing to abandon', async () => {
    const bench = await backupBench({
      root: temp.path,
      store: ({ put, get, list, delete: remove }) => ({ put, get, list, delete: remove }),
    })
    await bench.turn()
    expect((await bench.manifests()).map((manifest) => manifest.set)).toEqual([SET])
  })
})

describe('a backup turn that fails', () => {
  const temp = useTempDir()

  it('refuses to start on a volume without room for the floor of free space', async () => {
    const bench = await backupBench({ root: temp.path, minFreeBytes: Number.MAX_SAFE_INTEGER })
    expect({ failure: await failureOf(bench.turn()), keys: await bench.keys() }).toEqual({ failure: 'volume-full', keys: [] })
  })

  it('refuses to start on a volume without room for its largest repository', async () => {
    const bench = await backupBench({ root: temp.path })
    await bench.repository('small', GADGETS, { sizeBytes: 5 })
    await bench.repository('huge', WIDGETS, { sizeBytes: Number.MAX_SAFE_INTEGER })
    await bench.repository('tiny', 'c'.repeat(32), { sizeBytes: 3 })
    expect(await failureOf(bench.turn())).toBe('volume-full')
  })

  it('fails on a repository whose bundle Git cannot write, and frees its lock for the next turn', async () => {
    const bench = await backupBench({ root: temp.path })
    await filled(bench, 'widgets', WIDGETS)
    temp.write(`data/tmp/${WIDGETS}.bundle.lock`, '')
    expect({ failure: await failureOf(bench.turn()), next: await failureOf(bench.turn()) }).toEqual({
      failure: 'backup-bundle-failed',
      next: null,
    })
  })

  it('fails on a repository whose directory is gone', async () => {
    const bench = await backupBench({ root: temp.path })
    await bench.repository('widgets', WIDGETS)
    rmSync(bench.directory(WIDGETS), { recursive: true })
    expect(await failureOf(bench.turn())).toBe('backup-bundle-failed')
  })

  it('fails on a bundle whose heads Git cannot list', async () => {
    const bench = await backupBench({
      root: temp.path,
      git: (call, real) =>
        call.args.includes('list-heads') ? real({ ...call, args: ['bundle', 'list-heads', temp.resolve('missing')] }) : real(call),
    })
    await filled(bench, 'widgets', WIDGETS)
    expect(await failureOf(bench.turn())).toBe('backup-bundle-unreadable')
  })

  it('leaves its set with a marker and no manifest', async () => {
    const bench = await backupBench({ root: temp.path })
    await bench.repository('widgets', WIDGETS)
    rmSync(bench.directory(WIDGETS), { recursive: true })
    await failureOf(bench.turn())
    expect(await bench.keys()).toEqual([`started/${SET}`])
  })

  it('leaves nothing in the data directory’s tmp', async () => {
    const bench = await backupBench({
      root: temp.path,
      store: (inner) => ({
        ...inner,
        put: (key, object, signal) => (key.endsWith('.bundle') ? Promise.reject(new Error('store-down')) : inner.put(key, object, signal)),
      }),
    })
    await filled(bench, 'widgets', WIDGETS)
    await failureOf(bench.turn())
    expect(readdirSync(bench.runtime.layout.tmp)).toEqual([])
  })

  it('removes the database’s copy when the store refuses it', async () => {
    const bench = await backupBench({
      root: temp.path,
      store: (inner) => ({
        ...inner,
        put: (key, object, signal) => (key.endsWith('forge.db') ? Promise.reject(new Error('store-down')) : inner.put(key, object, signal)),
      }),
    })
    await failureOf(bench.turn())
    expect(readdirSync(bench.runtime.layout.tmp)).toEqual([])
  })

  it('stops before the next repository once its signal aborted', async () => {
    const stopped = new AbortController()
    const bench = await backupBench({
      root: temp.path,
      store: (inner) => ({ ...inner, put: (key, object, signal) => inner.put(key, object, signal).then(() => stopped.abort()) }),
    })
    await filled(bench, 'widgets', WIDGETS)
    expect(await failureOf(bench.turn(stopped.signal))).toBe('backup-aborted')
  })

  it('stops waiting for the background slot once its signal aborts', async () => {
    const bench = await backupBench({ root: temp.path })
    await filled(bench, 'widgets', WIDGETS)
    const stopped = new AbortController()
    await bench.runtime.pools.background.acquire(false, 1000, stopped.signal)
    const turn = failureOf(bench.turn(stopped.signal))
    await bench.slotAsked(2)
    stopped.abort()
    expect(await turn).toBe('backup-aborted')
  })

  it('remembers how it ended', async () => {
    const bench = await backupBench({ root: temp.path, minFreeBytes: Number.MAX_SAFE_INTEGER })
    await failureOf(bench.turn())
    expect(bench.backups.last()).toEqual({ set: SET, startedAt: 1765238400000, endedAt: 1765238400000, error: 'volume-full' })
  })
})

describe('the backup schedule', () => {
  const temp = useTempDir()

  it('runs every interval, for at most that long, three tries a turn, and remembers its last turn across restarts', async () => {
    const bench = await backupBench({ root: temp.path })
    expect(bench.backups.schedule).toEqual(
      expect.objectContaining({
        name: BACKUP_SCHEDULE,
        everyMs: 86400000,
        maxTurnMs: 86400000,
        retry: { attempts: 3, baseMs: 600000 },
        memory: expect.any(Object),
      })
    )
  })

  it('writes nothing while the instance does not hold its lease', async () => {
    const bench = await backupBench({ root: temp.path })
    bench.state.held = false
    await bench.turn()
    expect(await bench.keys()).toEqual([])
  })

  it('has no last turn before its first', async () => {
    expect((await backupBench({ root: temp.path })).backups.last()).toBeNull()
  })

  it('remembers a turn that completed', async () => {
    const bench = await backupBench({ root: temp.path })
    await bench.turn()
    expect(bench.backups.last()).toEqual({ set: SET, startedAt: 1765238400000, endedAt: 1765238400000, error: null })
  })
})
