import type { MockedFunction } from '@hyperfrontend/testing'
import * as childProcess from 'node:child_process'
import { existsSync } from 'node:fs'
import { beforeEach } from 'node:test'
import { describe, expect, it, jest } from '@hyperfrontend/testing'
import { useTempDir } from '@hyperfrontend/testing/fs'
import { setAsideStaged } from './set-aside'

// why: a Git that refuses only the index write has to be injected after the snapshot is written; a script ahead on the PATH does that on POSIX alone, since Windows looks for git.exe
jest.mock('node:child_process', () => {
  const actual = jest.requireActual<typeof import('node:child_process')>('node:child_process')
  return { ...actual, execFileSync: jest.fn(actual.execFileSync) }
})

const execFileSync = childProcess.execFileSync as MockedFunction<typeof childProcess.execFileSync>
const realExecFileSync = jest.requireActual<typeof import('node:child_process')>('node:child_process').execFileSync

describe('setAsideStaged when Git refuses to write the index', () => {
  const dir = useTempDir({ prefix: 'hf-versioning-aside-refused-' })

  /**
   * Runs Git in the repository and answers what it printed, trimmed.
   *
   * @param args - The arguments after `git`
   * @returns The standard output, trimmed
   */
  const git = (args: readonly string[]): string =>
    realExecFileSync('git', args, { cwd: dir.resolve('repo'), encoding: 'utf8', stdio: ['pipe', 'pipe', 'pipe'] }).trim()

  beforeEach(() => {
    jest.stubEnv('GIT_CONFIG_NOSYSTEM', '1')
    jest.stubEnv('GIT_CONFIG_GLOBAL', dir.write('global.gitconfig', ''))
    for (const name of ['GIT_DIR', 'GIT_WORK_TREE', 'GIT_INDEX_FILE']) jest.stubEnv(name, undefined)
    dir.write('repo/package.json', '{ "version": "1.0.0" }\n')
    git(['init', '-q', '-b', 'main'])
    git(['config', 'user.name', 'Spec'])
    git(['config', 'user.email', 'spec@example.com'])
    git(['config', 'commit.gpgsign', 'false'])
    git(['add', '-A'])
    git(['commit', '-q', '-m', 'chore: start'])
    dir.write('repo/notes.md', 'staged\n')
    git(['add', 'notes.md'])
    execFileSync.mockImplementation(((file: string, args: readonly string[], options: childProcess.ExecFileSyncOptions) => {
      if (args[0] === 'update-index') throw new Error('fatal: refused')
      return realExecFileSync(file, args, options)
    }) as typeof childProcess.execFileSync)
  })

  it('deletes the file, leaving the index as it was', () => {
    const before = git(['ls-files', '-s'])
    let refusal: unknown
    try {
      setAsideStaged({ cwd: dir.resolve('repo'), keep: ['package.json'] })
    } catch (error) {
      refusal = error
    }

    expect({
      refused: refusal instanceof Error,
      file: existsSync(dir.resolve('repo/.git/versioning-set-aside')),
      unchanged: git(['ls-files', '-s']) === before,
    }).toEqual({ refused: true, file: false, unchanged: true })
  })
})
