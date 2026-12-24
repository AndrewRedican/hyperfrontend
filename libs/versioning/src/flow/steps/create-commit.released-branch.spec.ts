import type { Logger } from '@hyperfrontend/logging'
import type { Registry } from '../../registry/models/registry'
import type { FlowContext, FlowState } from '../models/types'
import { execFileSync } from 'node:child_process'
import { afterEach, beforeEach } from 'node:test'
import { createMemoryTree } from '@hyperfrontend/project-scope/vfs'
import { createMock, describe, expect, it, jest } from '@hyperfrontend/testing'
import { useTempDir } from '@hyperfrontend/testing/fs'
import { createGitClient } from '../../git/factory'
import { createGitCommitStep } from './create-commit'

const MANIFEST = '{ "name": "@test/pkg", "version": "1.1.0" }\n'
const CHANGELOG = '# Changelog\n\n## 1.1.0\n\n### Features\n\n- a feature\n'

describe('createGitCommitStep on a branch that already carries its release commit', () => {
  const dir = useTempDir({ prefix: 'hf-versioning-commit-' })

  /**
   * Runs Git in the repository and answers what it printed, trimmed.
   *
   * @param args - The arguments after `git`
   * @returns The standard output, trimmed
   */
  const git = (args: readonly string[]): string =>
    execFileSync('git', args, { cwd: dir.path, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim()

  // how: the release commit writes the manifest and changelog at 1.1.0, and a commit that releases nothing follows it, so the flow computes 1.1.0 again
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
    dir.write('libs/test/package.json', MANIFEST)
    dir.write('libs/test/CHANGELOG.md', CHANGELOG)
    git(['add', '-A'])
    git(['commit', '-q', '-m', 'chore(lib-test): release version 1.1.0'])
    dir.write('notes.md', 'a note\n')
    git(['add', 'notes.md'])
    git(['commit', '-q', '-m', 'docs: add a note'])
  })

  afterEach(() => {
    jest.restoreAllMocks()
  })

  /**
   * Builds the context the flow hands the step once it has written the release files back.
   *
   * @returns The step's context, over the real repository
   */
  const context = (): FlowContext => {
    const state: FlowState = {
      currentVersion: '1.1.0',
      nextVersion: '1.1.0',
      bumpType: 'minor',
      isPendingPublication: true,
      modifiedFiles: [dir.resolve('libs/test/package.json'), dir.resolve('libs/test/CHANGELOG.md')],
    }
    return {
      workspaceRoot: dir.path,
      projectName: 'lib-test',
      projectRoot: dir.resolve('libs/test'),
      packageName: '@test/pkg',
      tree: createMemoryTree(),
      registry: createMock<Registry>(),
      git: createGitClient({ cwd: dir.path }),
      logger: createMock<Logger>(),
      config: { preset: 'conventional' },
      state,
    }
  }

  it('records nothing when the files it wrote hold what HEAD holds', async () => {
    const result = await createGitCommitStep().execute(context())

    expect({ status: result.status, head: git(['log', '-1', '--format=%s']) }).toEqual({ status: 'skipped', head: 'docs: add a note' })
  })

  it('records nothing while a file it did not write is staged', async () => {
    dir.write('notes.md', 'a staged note\n')
    git(['add', 'notes.md'])

    const result = await createGitCommitStep().execute(context())

    expect({ status: result.status, head: git(['log', '-1', '--format=%s']) }).toEqual({ status: 'skipped', head: 'docs: add a note' })
  })

  it('leaves a file it did not write out of the release commit', async () => {
    dir.write('notes.md', 'a staged note\n')
    git(['add', 'notes.md'])
    dir.write('libs/test/CHANGELOG.md', `${CHANGELOG}- another feature\n`)

    await createGitCommitStep().execute(context())

    expect(git(['show', '--name-only', '--format=', 'HEAD'])).toBe('libs/test/CHANGELOG.md')
  })

  it('leaves a file it did not write staged after the release commit', async () => {
    dir.write('notes.md', 'a staged note\n')
    git(['add', 'notes.md'])
    dir.write('libs/test/CHANGELOG.md', `${CHANGELOG}- another feature\n`)

    await createGitCommitStep().execute(context())

    expect(git(['diff', '--cached', '--name-only'])).toBe('notes.md')
  })

  it('records a changelog brought up to date on the same version', async () => {
    dir.write('libs/test/CHANGELOG.md', `${CHANGELOG}- another feature\n`)

    const result = await createGitCommitStep().execute(context())

    expect({ status: result.status, head: git(['log', '-1', '--format=%s']) }).toEqual({
      status: 'success',
      head: 'chore(lib-test): release version 1.1.0',
    })
  })
})
