import type { BackupStore, RestoreOptions, RestoreSummary } from '@hyperfrontend/forge/service'
import type { CommandRun } from '../__test-utils__/command'
import type { RestoreCommandDeps } from './restore'
import { resolve } from 'node:path'
import { directoryBackupStore, restoreForge } from '@hyperfrontend/forge/service'
import { promiseResolve } from '@hyperfrontend/immutable-api-utils/built-in-copy/promise'
import { describe, expect, it } from '@hyperfrontend/testing'
import { useTempDir } from '@hyperfrontend/testing/fs'
import { runOnStreams } from '../__test-utils__/command'
import { restoreCommand } from './restore'

const FROM = resolve('/backups')
const TO = resolve('/restored')
const SUMMARY: RestoreSummary = {
  set: '20261207020000000',
  repositories: [{ path: 'spec/widgets', refs: 12, heads: 'match' }],
  database: 'restored',
}

/** What the restore was asked, and where its store was opened. */
interface Asked {
  /** The directory of the store. */
  readonly root: string
  /** The set. */
  readonly set: string
  /** The target. */
  readonly target: string
}

/**
 * Builds a restore that restores nothing and keeps what it was asked.
 *
 * @returns The command's dependencies, and what the restore was asked.
 */
function standIn(): { deps: RestoreCommandDeps; asked: Asked[] } {
  const asked: Asked[] = []
  const roots = new Map<BackupStore, string>()
  return {
    asked,
    deps: {
      openStore: (root) => {
        const store = directoryBackupStore(root)
        roots.set(store, root)
        return store
      },
      restore: ({ store, set, target }: RestoreOptions) => {
        asked.push({ root: roots.get(store) as string, set, target })
        return promiseResolve(SUMMARY)
      },
    },
  }
}

const restoring = (argv: readonly string[], deps: RestoreCommandDeps): Promise<CommandRun> =>
  runOnStreams((output) => restoreCommand(argv, output, deps))

describe('restoreCommand', () => {
  it('restores the newest complete set when none is named', async () => {
    const { deps, asked } = standIn()
    await restoring([`--from=${FROM}`, `--to=${TO}`], deps)
    expect(asked).toEqual([{ root: FROM, set: 'latest', target: TO }])
  })

  it('restores the set it is given', async () => {
    const { deps, asked } = standIn()
    await restoring([`--from=${FROM}`, `--to=${TO}`, `--set=${SUMMARY.set}`], deps)
    expect(asked).toEqual([{ root: FROM, set: SUMMARY.set, target: TO }])
  })

  it('prints the set, each repository and the database, and gives 0', async () => {
    expect(await restoring([`--from=${FROM}`, `--to=${TO}`], standIn().deps)).toEqual({
      code: 0,
      stdout: `restored the set ${SUMMARY.set} into ${TO}\n  spec/widgets: 12 refs, as the set recorded them\nthe database: restored\n`,
      stderr: '',
    })
  })

  it.each([
    ['no directory of backups', [`--to=${TO}`], '--from must be given'],
    ['no target', [`--from=${FROM}`], '--to must be given'],
    ['a relative directory of backups', ['--from=backups', `--to=${TO}`], '--from and --to must be absolute paths'],
    ['a relative target', [`--from=${FROM}`, '--to=restored'], '--from and --to must be absolute paths'],
  ])('refuses %s', async (_what, argv, refusal) => {
    expect(await restoring(argv, standIn().deps)).toEqual({ code: 1, stdout: '', stderr: `${refusal}\n` })
  })

  it('restores nothing when it refuses its arguments', async () => {
    const { deps, asked } = standIn()
    await restoring(['--from=backups', '--to=restored'], deps)
    expect(asked).toEqual([])
  })

  describe('with Forge’s own restore', () => {
    const dir = useTempDir({ prefix: 'service-forge-restore-' })
    const deps = { openStore: directoryBackupStore, restore: restoreForge }

    it('prints the one refusal of a directory that holds no set', async () => {
      const argv = [`--from=${dir.mkdir('backups')}`, `--to=${dir.resolve('restored')}`]
      expect(await restoring(argv, deps)).toEqual({ code: 1, stdout: '', stderr: 'the backup store holds no complete set\n' })
    })

    it('prints the one refusal of a name that is no set’s', async () => {
      const argv = [`--from=${dir.mkdir('backups')}`, `--to=${dir.resolve('restored')}`, '--set=yesterday']
      expect((await restoring(argv, deps)).stderr).toBe('the set must be a set id of 17 digits, or latest\n')
    })
  })
})
