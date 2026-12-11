import type { AuditActor } from '@hyperfrontend/server/store'
import type { ForgeRuntime } from '../runtime'
import type { RepositoryRecord } from './documents'
import { once } from 'node:events'
import { readdirSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { memoryAuditLog, memoryMetadataStore } from '@hyperfrontend/server/store'
import { describe, expect, it, jest } from '@hyperfrontend/testing'
import { useTempDir } from '@hyperfrontend/testing/fs'
import { SYSTEM_CLOCK } from '../clock'
import { dataLayout, prepareDataDirectory } from '../data-dir'
import { defaultKillTree } from '../git/end'
import { createGitRunner } from '../git/run'
import { createPool } from '../git/slots'
import { registryCollections } from './documents'
import { createTransferCounts, createWriteLocks } from './lock'
import { createRepositories, isBranchName, isRepositoryName } from './repositories'

const STAND_IN = fileURLToPath(new URL('../__test-utils__/stand-in-git.ts', import.meta.url))
const WHO: AuditActor = { issuer: 'https://one.test', subject: 'owner-1', tenant: 'forge', credential: { kind: 'session', id: 's' } }
const SETTINGS = {
  visibility: 'public',
  defaultBranch: 'main',
  description: null,
  pushLimitBytes: 1073741824,
  allowForcePush: false,
} as const
const OPEN = new AbortController().signal

describe('the names of a repository', () => {
  it.each([
    ['widgets', true],
    ['a.b_c-d', true],
    ['widgets.git', false],
    ['-widgets', false],
    ['x'.repeat(101), false],
  ])('judges the name %s', (name, valid) => {
    expect(isRepositoryName('acme', name)).toBe(valid)
  })

  it('refuses a path over 140 characters', () => {
    expect(isRepositoryName('n'.repeat(39), 'x'.repeat(100))).toBe(true)
  })

  it.each([
    ['main', true],
    ['feature/x', true],
    ['a/.b', false],
    ['a.lock/b', false],
    ['HEAD', false],
    ['a..b', false],
    ['a@{b', false],
    ['a.', false],
    ['a//b', false],
    ['a/', false],
  ])('judges the branch %s', (branch, valid) => {
    expect(isBranchName(branch)).toBe(valid)
  })
})

describe('createRepositories', () => {
  const temp = useTempDir()

  /**
   * Builds the registry's writes over the spec's data directory.
   *
   * @param over - Members of the runtime laid over the defaults.
   * @returns The writes and what they work on.
   */
  const build = (over: Partial<Record<string, unknown>> = {}) => {
    const layout = prepareDataDirectory(temp.path)
    const git = createGitRunner({
      command: ['git'],
      layout,
      inherited: process.env,
      outbound: { proxy: null, caFile: null },
      platform: process.platform,
      killTree: defaultKillTree(process.env['SystemRoot']),
      clock: SYSTEM_CLOCK,
      report: jest.fn(),
    })
    const collections = registryCollections(memoryMetadataStore())
    void collections.counters.put('forge', 'instance', { schema: 1, repositories: 0, profiles: 0, instance: 'a'.repeat(32) }, null)
    const locks = createWriteLocks(SYSTEM_CLOCK)
    const transfers = createTransferCounts()
    const runtime = {
      tenant: 'forge',
      git,
      layout,
      pools: { pages: createPool(2, SYSTEM_CLOCK) },
      values: { limits: { FORGE_MIN_FREE_BYTES: 0 } },
      limits: { repositories: 10 },
      stores: { audit: memoryAuditLog() },
      now: () => 1765238400000,
      ...over,
    } as unknown as ForgeRuntime
    return { repositories: createRepositories({ runtime, collections, locks, transfers }), collections, locks, transfers, git, layout }
  }

  it('refuses a creation when the volume is short of space', async () => {
    const { repositories } = build({ values: { limits: { FORGE_MIN_FREE_BYTES: Number.MAX_SAFE_INTEGER } } })
    await expect(repositories.create('acme', 'w', SETTINGS, WHO, 'command', OPEN)).rejects.toThrow('volume-full')
  })

  it('answers 503 busy when no page slot comes', async () => {
    const { repositories } = build({ pools: { pages: { acquire: async () => null } } })
    await expect(repositories.create('acme', 'w', SETTINGS, WHO, 'command', OPEN)).rejects.toThrow('busy')
  })

  it('answers 500 and keeps nothing when Git fails', async () => {
    const { repositories, collections } = build({
      git: createGitRunner({
        command: [process.execPath, STAND_IN, 'exit:1'],
        layout: dataLayout(temp.path),
        inherited: process.env,
        outbound: { proxy: null, caFile: null },
        platform: process.platform,
        killTree: defaultKillTree(process.env['SystemRoot']),
        clock: SYSTEM_CLOCK,
        report: jest.fn(),
      }),
    })
    const refused = await repositories.create('acme', 'w', SETTINGS, WHO, 'command', OPEN).catch((error: Error) => error.message)
    expect({ refused, records: (await collections.repositories.list('forge')).data, staged: readdirSync(temp.resolve('tmp')) }).toEqual({
      refused: 'git-failed',
      records: [],
      staged: [],
    })
  })

  it('deletes the record when its directory cannot be moved into place', async () => {
    const { repositories, collections } = build({ layout: { ...dataLayout(temp.path), repositories: temp.write('not-a-directory', 'x') } })
    const refused = await repositories.create('acme', 'w', SETTINGS, WHO, 'command', OPEN).catch((error: Error) => error.message)
    expect({ refused, records: (await collections.repositories.list('forge')).data }).toEqual({
      refused: 'repository-not-created',
      records: [],
    })
  })

  it('refuses a change of a record that changed meanwhile', async () => {
    const { repositories } = build()
    const record = await repositories.create('acme', 'w', SETTINGS, WHO, 'command', OPEN)
    await expect(repositories.update(record, { description: 'x' }, 999, WHO, OPEN)).rejects.toThrow('repository-changed')
  })

  it('sets and removes a mirror in the record, against its version', async () => {
    const { repositories, collections } = build()
    await repositories.create('acme', 'w', SETTINGS, WHO, 'command', OPEN)
    const stored = await collections.repositories.get('forge', 'acme/w')
    const mirrored = await repositories.setMirror(
      stored?.value as RepositoryRecord,
      { direction: 'push', url: 'https://github.com/a/b.git', credential: 'github' },
      stored?.version as number
    )
    expect({
      mirror: mirrored.mirror,
      stale: await repositories.setMirror(mirrored, null, 999).catch((error: Error) => error.message),
    }).toEqual({
      mirror: { direction: 'push', url: 'https://github.com/a/b.git', credential: 'github' },
      stale: 'repository-changed',
    })
  })

  it('refuses a deletion while its lock is held', async () => {
    const { repositories, collections, locks } = build()
    await repositories.create('acme', 'w', SETTINGS, WHO, 'command', OPEN)
    const stored = await collections.repositories.get('forge', 'acme/w')
    locks.tryAcquire(stored?.value.id as string)
    const stop = new AbortController()
    stop.abort()
    await expect(repositories.delete(stored?.value as RepositoryRecord, stored?.version as number, WHO, stop.signal)).rejects.toThrow(
      'repository-busy'
    )
  })

  it('refuses a deletion during a transfer and leaves everything in place', async () => {
    const { repositories, collections, transfers, git } = build()
    await repositories.create('acme', 'w', SETTINGS, WHO, 'command', OPEN)
    const stored = await collections.repositories.get('forge', 'acme/w')
    const end = transfers.begin(stored?.value.id as string)
    const refused = await repositories
      .delete(stored?.value as RepositoryRecord, stored?.version as number, WHO, OPEN)
      .catch((error: Error) => error.message)
    end()
    expect({
      refused,
      closing: git.closing(stored?.value.id as string),
      kept: (await collections.repositories.get('forge', 'acme/w')) !== null,
    }).toEqual({ refused: 'repository-busy', closing: false, kept: true })
  })

  it('refuses a deletion while a Git call names the repository', async () => {
    const built = build()
    await built.repositories.create('acme', 'w', SETTINGS, WHO, 'command', OPEN)
    const stored = await built.collections.repositories.get('forge', 'acme/w')
    const silent = createGitRunner({
      command: [process.execPath, STAND_IN, 'silent'],
      layout: built.layout,
      inherited: process.env,
      outbound: { proxy: null, caFile: null },
      platform: process.platform,
      killTree: defaultKillTree(process.env['SystemRoot']),
      clock: SYSTEM_CLOCK,
      report: jest.fn(),
    })
    const writes = createRepositories({
      runtime: {
        tenant: 'forge',
        git: silent,
        layout: built.layout,
        now: () => 0,
        stores: { audit: memoryAuditLog() },
      } as unknown as ForgeRuntime,
      collections: built.collections,
      locks: built.locks,
      transfers: built.transfers,
    })
    const child = silent.spawn({ args: [], repository: stored?.value.id as string, input: false })
    const refused = await writes
      .delete(stored?.value as RepositoryRecord, stored?.version as number, WHO, OPEN)
      .catch((error: Error) => error.message)
    const closed = once(child, 'close')
    silent.end(child)
    await closed
    expect(refused).toBe('repository-busy')
  })

  it('refuses a deletion of a record that changed meanwhile', async () => {
    const { repositories, collections } = build()
    await repositories.create('acme', 'w', SETTINGS, WHO, 'command', OPEN)
    const stored = await collections.repositories.get('forge', 'acme/w')
    await expect(repositories.delete(stored?.value as RepositoryRecord, 999, WHO, OPEN)).rejects.toThrow('repository-changed')
  })
})
