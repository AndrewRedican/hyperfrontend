import type { ChildProcess } from 'node:child_process'
import type { Mock } from '@hyperfrontend/testing'
import { execFileSync, spawn } from 'node:child_process'
import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { Readable } from 'node:stream'
import { afterEach, beforeEach } from 'node:test'
import { createError } from '@hyperfrontend/immutable-api-utils/built-in-copy/error'
import { queueMicrotask } from '@hyperfrontend/immutable-api-utils/built-in-copy/timers'
import { describe, expect, it, jest } from '@hyperfrontend/testing'
import { useTempDir } from '@hyperfrontend/testing/fs'
import { createFakeChildProcess } from '@hyperfrontend/testing/process'
import { runHooksCommand, runPushCommand } from './command'

jest.mock('node:child_process', () => ({
  ...jest.requireActual<typeof import('node:child_process')>('node:child_process'),
  spawn: jest.fn(),
}))

const mockSpawn = spawn as unknown as Mock

/** A configuration with a hook of two steps, one of one, and a step before a push. */
const CONFIG = `export default {
  'pre-commit': [{ name: 'format', run: ['node', 'format.mjs'], stageFixed: true }],
  'commit-msg': [{ name: 'message', run: ['node', 'check.mjs'], passArgs: true, env: { STRICT: '1' } }],
  'pre-push': [
    { name: 'audit', run: ['node', 'audit.mjs'] },
    { name: 'pipeline', run: ['node', 'pipeline.mjs'] },
  ],
  push: [{ name: 'version', run: ['node', 'version.mjs'] }],
}
`

/** What a command answered and wrote. */
interface Ran {
  /** The exit code. */
  readonly code: number
  /** What the command wrote to its stream. */
  readonly written: string
}

/** One child a command started. */
interface Started {
  /** The executable. */
  readonly file: string
  /** Its arguments. */
  readonly args: readonly string[]
  /** The options it was spawned with. */
  readonly options: Readonly<Record<string, unknown>>
}

describe('the commands of the hooks', () => {
  const dir = useTempDir({ tree: { 'hooks.config.ts': CONFIG } })

  /**
   * Has every child end as a case says.
   *
   * @param end - Ends a child, given the script it was started for
   */
  function children(end: (child: ReturnType<typeof createFakeChildProcess>, script: string) => void): void {
    mockSpawn.mockImplementation((_: string, args: readonly string[]) => {
      const child = createFakeChildProcess()
      queueMicrotask(() => end(child, args[0] as string))
      return child as unknown as ChildProcess
    })
  }

  /**
   * The children started so far.
   *
   * @returns Each child's executable, arguments and options
   */
  function started(): Started[] {
    return mockSpawn.mock.calls.map(([file, args, options]) => ({ file, args, options }) as Started)
  }

  /**
   * Runs a command of the hooks in the directory.
   *
   * @param command - Which of the two commands runs
   * @param argv - Its arguments
   * @returns The exit code and what was written
   */
  async function ran(command: typeof runHooksCommand, argv: readonly string[]): Promise<Ran> {
    let written = ''
    const code = await command(argv, { root: dir.path, sink: { write: (text: string) => (written += text) } })
    return { code, written }
  }

  beforeEach(() => {
    mockSpawn.mockReset()
    children((child) => child.exit(0))
  })

  describe('hooks run', () => {
    it.each([
      ['another subcommand', ['install'], 'the hooks are run with hf hooks run <hook>'],
      ['no hook', ['run'], 'name the hook to run: pre-commit, commit-msg, pre-push, push'],
      ['a hook that is not one', ['run', 'post-merge'], 'name the hook to run: pre-commit, commit-msg, pre-push, push'],
      ['the settings of the change requests', ['run', 'changeRequests'], 'name the hook to run: pre-commit, commit-msg, pre-push, push'],
      ['a flag it does not take', ['run', 'pre-push', '--force'], 'hooks run takes --only=<steps> and --skip=<steps>, got --force'],
      ['a flag without its steps', ['run', 'pre-push', '--only'], 'hooks run takes --only=<steps> and --skip=<steps>, got --only'],
    ])('refuses %s', (_, argv, message) => {
      expect(() => runHooksCommand(argv, { root: dir.path, sink: { write: () => true } })).toThrow(message)
    })

    it('starts each step of the hook on the running Node.js, from the workspace root, on the terminal', async () => {
      await ran(runHooksCommand, ['run', 'pre-push'])
      expect(started()).toEqual([
        {
          file: process.execPath,
          args: ['audit.mjs'],
          options: expect.objectContaining({ cwd: dir.path, stdio: 'inherit', shell: false }),
        },
        {
          file: process.execPath,
          args: ['pipeline.mjs'],
          options: expect.objectContaining({ cwd: dir.path, stdio: 'inherit', shell: false }),
        },
      ])
    })

    it('exits 0 when every step succeeded', async () => {
      expect((await ran(runHooksCommand, ['run', 'pre-push'])).code).toBe(0)
    })

    it('exits 1 when a step fails', async () => {
      children((child, script) => child.exit(script === 'audit.mjs' ? 3 : 0))
      expect((await ran(runHooksCommand, ['run', 'pre-push'])).code).toBe(1)
    })

    it('counts a step that cannot be started as failed', async () => {
      children((child) => child.emit('error', createError('spawn ENOENT')))
      expect((await ran(runHooksCommand, ['run', 'pre-push'])).written).toContain('✗ audit')
    })

    it('counts a step a signal ended as failed', async () => {
      children((child) => child.emit('close', null))
      expect((await ran(runHooksCommand, ['run', 'pre-push'])).written).toContain('✗ audit')
    })

    it('hands the arguments of the hook to a step that asks for them, with its variables over the environment', async () => {
      jest.stubEnv('HF_HOOKS_SPEC_INHERITED', 'yes')
      await ran(runHooksCommand, ['run', 'commit-msg', '.git/COMMIT_EDITMSG'])
      expect(started()).toEqual([
        {
          file: process.execPath,
          args: ['check.mjs', '.git/COMMIT_EDITMSG'],
          options: expect.objectContaining({ env: expect.objectContaining({ STRICT: '1', HF_HOOKS_SPEC_INHERITED: 'yes' }) }),
        },
      ])
    })

    it('runs only the steps --only names', async () => {
      await ran(runHooksCommand, ['run', 'pre-push', '--only=pipeline'])
      expect(started().map((child) => child.args)).toEqual([['pipeline.mjs']])
    })

    it('lists a step --skip names as skipped by it', async () => {
      expect((await ran(runHooksCommand, ['run', 'pre-push', '--skip=audit'])).written).toContain('- audit     skipped by --skip')
    })

    it('says which name of a skip is no step', async () => {
      expect((await ran(runHooksCommand, ['run', 'pre-push', '--skip=audti'])).written).toContain('--skip names no step: audti\n')
    })

    it('runs nothing and exits 0 for a hook the configuration gives no steps', async () => {
      dir.write('hooks.config.ts', "export default { 'pre-push': [] }\n")
      expect([await ran(runHooksCommand, ['run', 'pre-commit']), await ran(runHooksCommand, ['run', 'pre-push']), started()]).toEqual([
        { code: 0, written: '' },
        { code: 0, written: '' },
        [],
      ])
    })

    it('stages again the fully staged file a step fixed', async () => {
      dir.write('a.ts', 'a\n')
      execFileSync('git', ['init', '-q'], { cwd: dir.path })
      execFileSync('git', ['add', 'a.ts'], { cwd: dir.path })
      children((child) => {
        writeFileSync(join(dir.path, 'a.ts'), 'a, formatted\n')
        child.exit(0)
      })
      await ran(runHooksCommand, ['run', 'pre-commit'])
      expect(execFileSync('git', ['show', ':a.ts'], { cwd: dir.path, encoding: 'utf8' })).toBe('a, formatted\n')
    })
  })

  describe('hooks run pre-push, given what Git pushes', () => {
    /** The arguments Git gives the pre-push hook. */
    const ARGS = ['origin', 'git@example.com:acme/repo.git']

    /** A pre-push hook of three steps. */
    const PUSH_CONFIG = `export default {
  'pre-push': [
    { name: 'audit', run: ['node', 'audit.mjs'] },
    { name: 'version', run: ['node', 'version.mjs'] },
    { name: 'checks', run: ['node', 'checks.mjs'] },
  ],
}
`

    /**
     * Makes the directory a repository with main checked out and a feature branch a commit ahead of it.
     *
     * @returns The commits of main and feature
     */
    function repository(): Record<'main' | 'feature', string> {
      dir.write('hooks.config.ts', PUSH_CONFIG)
      const git = (args: readonly string[]): string =>
        execFileSync('git', ['-c', 'user.name=Spec', '-c', 'user.email=spec@example.com', '-c', 'commit.gpgsign=false', ...args], {
          cwd: dir.path,
          encoding: 'utf8',
        }).trim()
      git(['init', '-q', '-b', 'main'])
      git(['add', '-A'])
      git(['commit', '-q', '-m', 'main'])
      git(['checkout', '-q', '-b', 'feature'])
      git(['commit', '-q', '--allow-empty', '-m', 'feature'])
      git(['checkout', '-q', 'main'])
      return { main: git(['rev-parse', 'main']), feature: git(['rev-parse', 'feature']) }
    }

    /**
     * Has Git write the line of a branch to the hook, as a push does.
     *
     * @param branch - The branch pushed
     * @param commit - Its commit
     * @returns The line written
     */
    function pushes(branch: string, commit: string): string {
      return writes(`refs/heads/${branch} ${commit} refs/heads/${branch} ${'0'.repeat(40)}\n`)
    }

    /**
     * Has Git write a line to the hook.
     *
     * @param line - The line, ending in a newline
     * @returns The line written
     */
    function writes(line: string): string {
      jest.replaceProperty(process, 'stdin', Readable.from([line]) as typeof process.stdin)
      return line
    }

    /**
     * Keeps each child started, ending it with 0.
     *
     * @returns The children, filled in as they start
     */
    function kept(): ReturnType<typeof createFakeChildProcess>[] {
      const all: ReturnType<typeof createFakeChildProcess>[] = []
      children((child) => {
        all.push(child)
        child.exit(0)
      })
      return all
    }

    afterEach(() => {
      jest.restoreAllMocks()
    })

    it('hands each step the lines Git wrote, on standard input, where the push carries the commit checked out', async () => {
      const { main } = repository()
      const line = pushes('main', main)
      const all = kept()
      await ran(runHooksCommand, ['run', 'pre-push', ...ARGS])
      expect(all.map((child) => child.stdin.text())).toEqual([line, line, line])
    })

    it('starts each step with a pipe for standard input and the terminal for its output', async () => {
      const { main } = repository()
      pushes('main', main)
      await ran(runHooksCommand, ['run', 'pre-push', ...ARGS])
      expect(started().map((child) => child.options['stdio'])).toEqual([
        ['pipe', 'inherit', 'inherit'],
        ['pipe', 'inherit', 'inherit'],
        ['pipe', 'inherit', 'inherit'],
      ])
    })

    it('starts no step where the push carries a branch whose commit is not the one checked out', async () => {
      const { feature } = repository()
      pushes('feature', feature)
      await ran(runHooksCommand, ['run', 'pre-push', ...ARGS])
      expect(started()).toEqual([])
    })

    it('refuses the push, naming the branch and commit carried, what is checked out and every step not run', async () => {
      const { main, feature } = repository()
      pushes('feature', feature)
      const { code, written } = await ran(runHooksCommand, ['run', 'pre-push', ...ARGS])
      expect({ code, said: written.split(/\r?\n/).slice(0, 3) }).toEqual({
        code: 1,
        said: [
          `pre-push refused the push: it carries feature at ${feature.slice(0, 12)}, but the working tree holds main at ${main.slice(0, 12)}, and the steps judge the working tree.`,
          'Not run: audit, version, checks.',
          'To push feature, push it from a checkout of it: git checkout feature && git push',
        ],
      })
    })

    it('leaves the steps the person skipped out of those it says were not run', async () => {
      jest.stubEnv('HF_HOOKS_SKIP', 'audit')
      const { feature } = repository()
      pushes('feature', feature)
      expect((await ran(runHooksCommand, ['run', 'pre-push', ...ARGS])).written).toContain('Not run: version, checks.')
    })

    it('lets the push through where the person skipped every step', async () => {
      jest.stubEnv('HF_HOOKS_SKIP', 'audit,version,checks')
      const { feature } = repository()
      pushes('feature', feature)
      expect({ code: (await ran(runHooksCommand, ['run', 'pre-push', ...ARGS])).code, started: started() }).toEqual({
        code: 0,
        started: [],
      })
    })

    it.each([
      ['a tag', 'refs/tags/v1.0.0', 'refs/tags/v1.0.0'],
      ['notes', 'refs/notes/commits', 'refs/notes/commits'],
      ['a branch deleted', '(delete)', 'refs/heads/old'],
    ])('runs every step for a push of %s of another commit, as for a push of the commit checked out', async (_, local, ref) => {
      const { feature } = repository()
      writes(`${local} ${local === '(delete)' ? '0'.repeat(40) : feature} ${ref} ${'0'.repeat(40)}\n`)
      const { code } = await ran(runHooksCommand, ['run', 'pre-push', ...ARGS])
      expect({ code, started: started().map((child) => child.args) }).toEqual({
        code: 0,
        started: [['audit.mjs'], ['version.mjs'], ['checks.mjs']],
      })
    })

    it('counts a step that ends before reading its input by its exit code alone', async () => {
      const { main } = repository()
      pushes('main', main)
      children((child) => {
        child.stdin.emit('error', createError('write EPIPE'))
        child.exit(0)
      })
      expect((await ran(runHooksCommand, ['run', 'pre-push', ...ARGS])).code).toBe(0)
    })
  })

  describe('push', () => {
    it('runs the push steps, then git push with the arguments given', async () => {
      await ran(runPushCommand, ['--set-upstream', 'origin', 'feature'])
      expect(started().map((child) => [child.file, ...child.args])).toEqual([
        [process.execPath, 'version.mjs'],
        ['git', 'push', '--set-upstream', 'origin', 'feature'],
      ])
    })

    it('exits with the code of git push', async () => {
      children((child, script) => child.exit(script === 'push' ? 128 : 0))
      expect((await ran(runPushCommand, [])).code).toBe(128)
    })

    it('does not push when a push step fails', async () => {
      children((child) => child.exit(1))
      expect([(await ran(runPushCommand, [])).code, started().map((child) => child.file)]).toEqual([1, [process.execPath]])
    })

    /**
     * Makes the directory a repository with main checked out and a second branch beside it.
     */
    function branches(): void {
      const git = (args: readonly string[]): string =>
        execFileSync('git', ['-c', 'user.name=Spec', '-c', 'user.email=spec@example.com', '-c', 'commit.gpgsign=false', ...args], {
          cwd: dir.path,
          encoding: 'utf8',
        })
      git(['init', '-q', '-b', 'main'])
      git(['add', '-A'])
      git(['commit', '-q', '-m', 'main'])
      git(['branch', 'release'])
    }

    it('refuses a push of another branch by name before any push step runs, and pushes nothing', async () => {
      branches()
      const { code, written } = await ran(runPushCommand, ['origin', 'release'])
      expect({ code, started: started(), refused: written.includes('hf push refused the push: it sends release at ') }).toEqual({
        code: 1,
        started: [],
        refused: true,
      })
    })

    it('runs the push steps for a push of the branch checked out to another name', async () => {
      branches()
      await ran(runPushCommand, ['origin', 'HEAD:release'])
      expect(started().map((child) => child.args[0])).toEqual(['version.mjs', 'push'])
    })

    it('leaves a push of another branch to git and its pre-push hook where every push step is skipped', async () => {
      jest.stubEnv('HF_HOOKS_SKIP', 'version')
      branches()
      await ran(runPushCommand, ['origin', 'release'])
      expect(started().map((child) => [child.file, ...child.args])).toEqual([['git', 'push', 'origin', 'release']])
    })

    it('pushes straight away where the configuration lists no push step', async () => {
      dir.write('hooks.config.ts', 'export default {}\n')
      await ran(runPushCommand, ['origin'])
      expect(started().map((child) => [child.file, ...child.args])).toEqual([['git', 'push', 'origin']])
    })

    it.each([['--help'], ['-h']])('prints its usage for %s and runs nothing', async (flag) => {
      expect([await ran(runPushCommand, [flag]), started()]).toEqual([
        {
          code: 0,
          written:
            'usage: hf push [--change-request | --no-change-request] [--base=<branch>] [--title=<text>] [--body-file=<path>] [arguments of git push ...]\n',
        },
        [],
      ])
    })
  })
})
