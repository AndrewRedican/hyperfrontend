import type { Logger } from '@hyperfrontend/logging'
import type { Registry } from '../../registry/models/registry'
import type { FlowContext } from '../models/types'
import { execFileSync } from 'node:child_process'
import { chmodSync } from 'node:fs'
import { afterEach, beforeEach } from 'node:test'
import { createMemoryTree } from '@hyperfrontend/project-scope/vfs'
import { createMock, describe, expect, it, jest } from '@hyperfrontend/testing'
import { useTempDir } from '@hyperfrontend/testing/fs'
import { createGitClient } from '../../git/factory'
import { createGitCommitStep } from './create-commit'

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

describe('createGitCommitStep with a pre-commit hook that stages what it fixes', () => {
  const dir = useTempDir({ prefix: 'hf-versioning-hook-' })

  /**
   * Runs Git in the repository and answers what it printed, trimmed.
   *
   * @param args - The arguments after `git`
   * @returns The standard output, trimmed
   */
  const git = (args: readonly string[]): string =>
    execFileSync('git', args, { cwd: dir.path, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim()

  /**
   * Installs a pre-commit hook.
   *
   * @param body - The shell script after its first line
   */
  const hook = (body: string): void => {
    chmodSync(dir.write('.git/hooks/pre-commit', `#!/bin/sh\n${body}\n`), 0o755)
  }

  /**
   * What the index and the working tree hold of notes.md against HEAD.
   *
   * @returns The staged and unstaged differences
   */
  const notes = (): { staged: string; unstaged: string } => ({
    staged: git(['diff', '--cached', '--', 'notes.md']),
    unstaged: git(['diff', '--', 'notes.md']),
  })

  // how: the package is at 1.0.0; the person has staged part of notes.md; the flow has written 1.1.0 and an unformatted changelog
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
    dir.write('libs/test/package.json', '{ "name": "@test/pkg", "version": "1.0.0" }\n')
    dir.write('libs/test/CHANGELOG.md', '# Changelog\n')
    dir.write('notes.md', 'one\ntwo\n')
    git(['add', '-A'])
    git(['commit', '-q', '-m', 'chore: start'])
    dir.write('notes.md', 'one staged\ntwo\n')
    git(['add', 'notes.md'])
    dir.write('notes.md', 'one staged\ntwo unstaged\n')
    dir.write('libs/test/package.json', '{ "name": "@test/pkg", "version": "1.1.0" }\n')
    dir.write('libs/test/CHANGELOG.md', '# Changelog\n\n## 1.1.0\n\n- ugly feature\n')
    dir.write('.git/hooks/format.cjs', FORMATTER)
    hook('exec node "$(git rev-parse --git-dir)/hooks/format.cjs"')
  })

  afterEach(() => {
    jest.restoreAllMocks()
  })

  /**
   * Builds the context the flow hands the step once it has written the release files.
   *
   * @returns The step's context, over the real repository
   */
  const context = (): FlowContext => ({
    workspaceRoot: dir.path,
    projectName: 'lib-test',
    projectRoot: dir.resolve('libs/test'),
    packageName: '@test/pkg',
    tree: createMemoryTree(),
    registry: createMock<Registry>(),
    git: createGitClient({ cwd: dir.path }),
    logger: createMock<Logger>(),
    config: { preset: 'conventional' },
    state: {
      currentVersion: '1.0.0',
      nextVersion: '1.1.0',
      bumpType: 'minor',
      modifiedFiles: [dir.resolve('libs/test/package.json'), dir.resolve('libs/test/CHANGELOG.md')],
    },
  })

  it('commits the changelog as the hook formatted it', async () => {
    await createGitCommitStep().execute(context())

    expect(git(['show', 'HEAD:libs/test/CHANGELOG.md'])).toContain('- pretty feature')
  })

  it('commits the files the release wrote and nothing else', async () => {
    await createGitCommitStep().execute(context())

    expect(git(['show', '--name-only', '--format=', 'HEAD']).split(/\r?\n/)).toEqual(['libs/test/CHANGELOG.md', 'libs/test/package.json'])
  })

  it('leaves nothing of the release staged or unstaged after the commit', async () => {
    await createGitCommitStep().execute(context())

    expect(git(['status', '--porcelain', '--', 'libs/test'])).toBe('')
  })

  it('puts back the staged part of a file someone half staged, its unstaged part untouched', async () => {
    const before = notes()

    await createGitCommitStep().execute(context())

    expect(notes()).toEqual(before)
  })

  it('fails when the hook fails, with what was staged put back', async () => {
    const before = notes()
    hook('exit 1')

    const result = await createGitCommitStep().execute(context())

    expect({ status: result.status, notes: notes() }).toEqual({ status: 'failed', notes: before })
  })
})
