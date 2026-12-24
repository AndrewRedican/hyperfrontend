import type { Logger } from '@hyperfrontend/logging'
import type { Mock } from '@hyperfrontend/testing'
import type { FlowResult } from '@hyperfrontend/versioning/flow/models'
import type { Registry } from '@hyperfrontend/versioning/registry'
import type { RunVersionResult } from './run-version-for-project'
import { execFileSync } from 'node:child_process'
import { chmodSync } from 'node:fs'
import { afterEach, beforeEach } from 'node:test'
import { createMemoryTree } from '@hyperfrontend/project-scope/vfs'
import { createMock, describe, expect, it, jest } from '@hyperfrontend/testing'
import { useTempDir } from '@hyperfrontend/testing/fs'
import { executeFlow } from '@hyperfrontend/versioning/flow/executor'
import { createGitCommitStep } from '@hyperfrontend/versioning/flow/steps'
import { createGitClient } from '@hyperfrontend/versioning/git'
import { setAsideStaged } from '@hyperfrontend/versioning/git/operations'
import { runVersion } from './run-version-for-project'
jest.mock('@hyperfrontend/versioning/flow', () => ({ createVersionFlow: jest.fn(() => ({ config: {} })) }))
jest.mock('@hyperfrontend/versioning/flow/executor', () => ({ executeFlow: jest.fn() }))

const mockFlow = executeFlow as Mock

// how: a formatter step as the workspace's hooks run one with stageFixed: it notes the files staged whole, rewrites every tracked file, then stages again those of them it changed
const FORMATTER = `
const { execFileSync } = require('node:child_process')
const { existsSync, readFileSync, writeFileSync } = require('node:fs')
const git = (args) => execFileSync('git', args, { encoding: 'utf8' })
const names = (output) => output.split(/\\r?\\n/).filter((name) => name !== '')
const unstaged = new Set(names(git(['diff', '--name-only'])))
const before = names(git(['diff', '--cached', '--name-only', '--diff-filter=ACMR'])).filter((name) => !unstaged.has(name))
for (const name of names(git(['ls-files']))) {
  if (!existsSync(name)) continue
  const text = readFileSync(name, 'utf8')
  if (text.includes('ugly')) writeFileSync(name, text.split('ugly').join('pretty'))
}
const fixed = new Set(names(git(['diff', '--name-only'])))
const again = before.filter((name) => fixed.has(name))
if (again.length > 0) git(['add', '--', ...again])
`

describe('runVersion in a real repository with a hook that stages what it fixes', () => {
  const dir = useTempDir({ prefix: 'hf-workspace-version-' })

  /**
   * Runs Git in the repository and answers what it printed, trimmed.
   *
   * @param args - The arguments after `git`
   * @returns The standard output, trimmed
   */
  const git = (args: readonly string[]): string =>
    execFileSync('git', args, { cwd: dir.path, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim()

  /**
   * What the index and the working tree hold of notes.md against HEAD.
   *
   * @returns The staged and unstaged differences
   */
  const notes = (): { staged: string; unstaged: string } => ({
    staged: git(['diff', '--cached', '--', 'notes.md']),
    unstaged: git(['diff', '--', 'notes.md']),
  })

  // how: the package is at 1.0.0 and the person has staged part of notes.md; the flow, standing in for the real one, writes 1.1.0 and an unformatted changelog, then runs the real commit step
  beforeEach(() => {
    jest.stubEnv('GIT_CONFIG_NOSYSTEM', '1')
    jest.stubEnv('GIT_CONFIG_GLOBAL', dir.write('global.gitconfig', ''))
    for (const name of ['GIT_DIR', 'GIT_WORK_TREE', 'GIT_INDEX_FILE']) jest.stubEnv(name, undefined)
    git(['init', '-q', '-b', 'main'])
    for (const [key, value] of [
      ['user.name', 'Spec'],
      ['user.email', 'spec@example.com'],
      ['commit.gpgsign', 'false'],
    ]) {
      git(['config', key as string, value as string])
    }
    dir.write('.gitignore', 'global.gitconfig\n')
    dir.write('libs/core/package.json', '{ "name": "@scope/core", "version": "1.0.0" }\n')
    dir.write('libs/core/CHANGELOG.md', '# Changelog\n')
    dir.write('notes.md', 'one\ntwo\n')
    git(['add', '-A'])
    git(['commit', '-q', '-m', 'chore: start'])
    dir.write('notes.md', 'one staged\ntwo\n')
    git(['add', 'notes.md'])
    dir.write('notes.md', 'one staged\ntwo unstaged\n')
    dir.write('.git/hooks/format.cjs', FORMATTER)
    chmodSync(dir.write('.git/hooks/pre-commit', '#!/bin/sh\nexec node "$(git rev-parse --git-dir)/hooks/format.cjs"\n'), 0o755)

    mockFlow.mockReset().mockImplementation(async (): Promise<FlowResult> => {
      dir.write('libs/core/package.json', '{ "name": "@scope/core", "version": "1.1.0" }\n')
      dir.write('libs/core/CHANGELOG.md', '# Changelog\n\n## 1.1.0\n\n- ugly feature\n')
      const state = {
        currentVersion: '1.0.0',
        nextVersion: '1.1.0',
        bumpType: 'minor' as const,
        modifiedFiles: [dir.resolve('libs/core/package.json'), dir.resolve('libs/core/CHANGELOG.md')],
      }
      const step = await createGitCommitStep().execute({
        workspaceRoot: dir.path,
        projectName: 'core',
        projectRoot: dir.resolve('libs/core'),
        packageName: '@scope/core',
        tree: createMemoryTree(),
        registry: createMock<Registry>(),
        git: createGitClient({ cwd: dir.path }),
        logger: createMock<Logger>(),
        config: { preset: 'conventional' },
        state,
      })
      return { status: step.status === 'success' ? 'success' : 'failed', steps: [], state, duration: 1, summary: step.message ?? '' }
    })
  })

  afterEach(() => {
    jest.restoreAllMocks()
  })

  /**
   * Versions the core library with a follow-up that writes an unformatted document.
   *
   * @returns What the run reported
   */
  const version = (): Promise<RunVersionResult> =>
    runVersion({
      projectName: 'core',
      workspaceRoot: dir.path,
      projectRoot: 'libs/core',
      projects: { core: { name: 'core', root: 'libs/core' } },
      quiet: true,
      followUps: [
        () => {
          dir.write('docs/versions.md', '@scope/core 1.1.0, an ugly line\n')
          return ['docs/versions.md']
        },
      ],
    })

  it('succeeds', async () => {
    expect((await version()).success).toBe(true)
  })

  it('records the release and the follow-up file in one commit, and nothing else', async () => {
    await version()

    expect(git(['show', '--name-only', '--format=', 'HEAD']).split(/\r?\n/)).toEqual([
      'docs/versions.md',
      'libs/core/CHANGELOG.md',
      'libs/core/package.json',
    ])
  })

  it('commits the changelog and the follow-up file as the hook formatted them', async () => {
    await version()

    expect([git(['show', 'HEAD:libs/core/CHANGELOG.md']), git(['show', 'HEAD:docs/versions.md'])]).toEqual([
      expect.stringContaining('- pretty feature'),
      '@scope/core 1.1.0, an pretty line',
    ])
  })

  it('puts back the staged part of a file someone half staged, its unstaged part untouched', async () => {
    const before = notes()

    await version()

    expect(notes()).toEqual(before)
  })

  it('puts back what an earlier, lost run left set aside before it commits', async () => {
    const before = notes()
    setAsideStaged({ cwd: dir.path, keep: [] })

    await version()

    expect(notes()).toEqual(before)
  })

  it('fails the run when the hook refuses the amend, with the staging put back', async () => {
    const before = notes()
    // how: the hook passes the version commit and refuses the amend, which alone stages docs/versions.md
    chmodSync(
      dir.write(
        '.git/hooks/pre-commit',
        '#!/bin/sh\ngit diff --cached --name-only | grep -q docs/versions.md && exit 1\nexec node "$(git rev-parse --git-dir)/hooks/format.cjs"\n'
      ),
      0o755
    )

    const result = await version()

    expect({ success: result.success, staging: notes() }).toEqual({ success: false, staging: before })
  })
})
