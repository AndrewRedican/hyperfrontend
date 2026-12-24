import type { Logger } from '@hyperfrontend/logging'
import type { MockedFunction } from '@hyperfrontend/testing'
import type { GitClient } from '../../git/factory'
import type { GitCommit } from '../../git/models/commit'
import type { GitOperationState, GitOperationStateReason } from '../../git/operations/operation-state'
import type { Registry } from '../../registry/models/registry'
import type { FlowConfig, FlowContext, FlowState } from '../models/types'
import { createMemoryTree } from '@hyperfrontend/project-scope/vfs'
import { createMock, describe, expect, it } from '@hyperfrontend/testing'
import { createGitCommitStep, CREATE_COMMIT_STEP_ID } from './create-commit'

interface MockGitClientOptions {
  stageFails?: boolean
  stageRefuses?: boolean
  commitFails?: boolean
  setAsideFails?: boolean
  restoreFails?: boolean
  operation?: GitOperationStateReason
  detached?: boolean
}

/**
 * The answers of a repository on a branch with no operation in progress.
 *
 * @returns The state and branch queries the step asks before it commits
 */
const onBranch = (): Pick<GitClient, 'getOperationState' | 'getCurrentBranch'> => ({
  getOperationState: () => createMock<GitOperationState>({ inProgress: false, reason: null }),
  getCurrentBranch: () => 'main',
})

/**
 * Builds a git client whose staging and commit calls succeed, or throw when told to fail.
 *
 * @param options - Which git operations throw, and the repository's state
 * @returns Git client recording every staging and commit call
 */
function createMockGitClient(options: MockGitClientOptions = {}): GitClient {
  const {
    stageFails = false,
    stageRefuses = false,
    commitFails = false,
    setAsideFails = false,
    restoreFails = false,
    operation,
    detached = false,
  } = options

  return createMock<GitClient>({
    getOperationState: () => createMock<GitOperationState>({ inProgress: operation !== undefined, reason: operation ?? null }),
    getCurrentBranch: () => (detached ? null : 'main'),
    setAsideStaged: () => {
      if (setAsideFails) {
        throw new Error('Mock set aside failed')
      }
      return {
        snapshot: null,
        recovered: null,
        restore: () => {
          if (restoreFails) {
            throw new Error('Mock restore failed')
          }
          return { restored: [], superseded: [] }
        },
      }
    },
    createCommit: () => {
      if (commitFails) {
        throw new Error('Mock commit failed')
      }
      return createMock<GitCommit>({ hash: 'abc123def456' })
    },
    stage: () => {
      if (stageFails) {
        throw new Error('Mock stage failed')
      }
      return !stageRefuses
    },
  })
}

function createMockContext(state: Partial<FlowState> = {}, config: Partial<FlowConfig> = {}): FlowContext {
  return {
    workspaceRoot: '/workspace',
    projectName: 'lib-test',
    projectRoot: '/workspace/libs/test',
    packageName: '@test/pkg',
    tree: createMemoryTree(),
    registry: createMock<Registry>(),
    git: createMockGitClient(),
    logger: createMock<Logger>(),
    config: { preset: 'conventional', ...config },
    state: { ...state },
  }
}

describe('Create Commit Step', () => {
  describe('createGitCommitStep', () => {
    it('creates a step with correct ID and name', () => {
      const step = createGitCommitStep()

      expect(step).toEqual(expect.objectContaining({ id: CREATE_COMMIT_STEP_ID, name: 'Create Version Commit' }))
    })

    it('exposes create-commit as the step ID constant', () => {
      expect(CREATE_COMMIT_STEP_ID).toBe('create-commit')
    })

    it('depends on update-packages and write-changelog', () => {
      const step = createGitCommitStep()

      expect(step.dependsOn).toEqual(expect.arrayContaining(['update-packages', 'write-changelog']))
    })
  })

  describe('execute - skip conditions', () => {
    it('skips when skipGit is enabled', async () => {
      const step = createGitCommitStep()
      const ctx = createMockContext({ nextVersion: '1.0.0', bumpType: 'minor' }, { skipGit: true })

      const result = await step.execute(ctx)

      expect(result).toEqual(expect.objectContaining({ status: 'skipped', message: expect.stringContaining('Git operations disabled') }))
    })

    it('skips when no bump needed (no nextVersion)', async () => {
      const step = createGitCommitStep()
      const ctx = createMockContext({ bumpType: 'none', nextVersion: undefined })

      const result = await step.execute(ctx)

      expect(result).toEqual(expect.objectContaining({ status: 'skipped', message: expect.stringContaining('No version bump') }))
    })

    it('skips when bumpType is none', async () => {
      const step = createGitCommitStep()
      const ctx = createMockContext({ nextVersion: '1.0.0', bumpType: 'none' })

      const result = await step.execute(ctx)

      expect(result.status).toBe('skipped')
    })
  })

  describe('execute - dry run', () => {
    it('returns success with a dry run message in dry run', async () => {
      const step = createGitCommitStep()
      const ctx = createMockContext({ nextVersion: '1.1.0', bumpType: 'minor' }, { dryRun: true })

      const result = await step.execute(ctx)

      expect(result).toEqual(expect.objectContaining({ status: 'success', message: expect.stringContaining('[DRY RUN] Would commit') }))
    })

    it('does not create a commit in dry run', async () => {
      const step = createGitCommitStep()
      const git = createMockGitClient()
      const ctx: FlowContext = {
        ...createMockContext({ nextVersion: '1.1.0', bumpType: 'minor' }, { dryRun: true }),
        git,
      }

      await step.execute(ctx)

      expect(git.createCommit).not.toHaveBeenCalled()
    })

    it('includes commit message in dry run output', async () => {
      const step = createGitCommitStep()
      const ctx = createMockContext({ nextVersion: '2.0.0', bumpType: 'major' }, { dryRun: true })

      const result = await step.execute(ctx)

      expect(result.message).toContain('chore(lib-test): release version 2.0.0')
    })
  })

  describe('execute - commit message interpolation', () => {
    it('uses default commit message with project name', async () => {
      const step = createGitCommitStep()
      const git = createMockGitClient()
      const ctx: FlowContext = {
        ...createMockContext({ nextVersion: '1.0.0', bumpType: 'minor' }),
        git,
      }

      await step.execute(ctx)

      expect(git.createCommit).toHaveBeenCalledWith(expect.stringContaining('lib-test'))
    })

    it('uses custom commit message template', async () => {
      const step = createGitCommitStep()
      const git = createMockGitClient()
      const ctx: FlowContext = {
        ...createMockContext({ nextVersion: '3.0.0', bumpType: 'major' }, { commitMessage: 'release(${packageName}): v${version}' }),
        git,
      }

      await step.execute(ctx)

      expect(git.createCommit).toHaveBeenCalledWith('release(@test/pkg): v3.0.0')
    })

    it('interpolates projectName in message', async () => {
      const step = createGitCommitStep()
      const git = createMockGitClient()
      const ctx: FlowContext = {
        ...createMockContext({ nextVersion: '1.0.0', bumpType: 'minor' }, { commitMessage: 'release ${projectName} ${version}' }),
        git,
        projectName: 'my-library',
      }

      await step.execute(ctx)

      expect(git.createCommit).toHaveBeenCalledWith('release my-library 1.0.0')
    })
  })

  describe('execute - file staging', () => {
    it('stages specific modified files when provided', async () => {
      const step = createGitCommitStep()
      const git = createMockGitClient()
      const ctx: FlowContext = {
        ...createMockContext({
          nextVersion: '1.0.0',
          bumpType: 'minor',
          modifiedFiles: ['/workspace/libs/test/package.json', '/workspace/libs/test/CHANGELOG.md'],
        }),
        git,
      }

      await step.execute(ctx)

      expect(git.stage).toHaveBeenCalledWith(['libs/test/package.json', 'libs/test/CHANGELOG.md'], { all: false, throwOnRefusal: true })
    })

    it('stages paths relative to the workspace, so a prefix git would refuse never reaches it', async () => {
      const step = createGitCommitStep()
      const git = createMockGitClient()
      const ctx: FlowContext = {
        ...createMockContext({
          nextVersion: '1.0.0',
          bumpType: 'minor',
          modifiedFiles: ['/workspace/RUNNER~1/repo/libs/test/package.json'],
        }),
        workspaceRoot: '/workspace/RUNNER~1/repo',
        git,
      }

      await step.execute(ctx)

      expect(git.stage).toHaveBeenCalledWith(['libs/test/package.json'], { all: false, throwOnRefusal: true })
    })

    it('does not stage all files when modified files are provided', async () => {
      const step = createGitCommitStep()
      const git = createMockGitClient()
      const ctx: FlowContext = {
        ...createMockContext({
          nextVersion: '1.0.0',
          bumpType: 'minor',
          modifiedFiles: ['/workspace/libs/test/package.json', '/workspace/libs/test/CHANGELOG.md'],
        }),
        git,
      }

      await step.execute(ctx)

      expect(git.stage).not.toHaveBeenCalledWith(['.'], expect.anything())
    })

    it('stages all files when no modified files tracked', async () => {
      const step = createGitCommitStep()
      const git = createMockGitClient()
      const ctx: FlowContext = {
        ...createMockContext({ nextVersion: '1.0.0', bumpType: 'minor' }),
        git,
      }

      await step.execute(ctx)

      expect(git.stage).toHaveBeenCalledWith(['.'], { all: true, throwOnRefusal: true })
    })

    it('commits the whole index when it recorded the files it wrote', async () => {
      const step = createGitCommitStep()
      const git = createMockGitClient()
      const ctx: FlowContext = {
        ...createMockContext({
          nextVersion: '1.0.0',
          bumpType: 'minor',
          modifiedFiles: ['/workspace/libs/test/package.json', '/workspace/libs/test/CHANGELOG.md'],
        }),
        git,
      }

      await step.execute(ctx)

      expect((git.createCommit as MockedFunction<GitClient['createCommit']>).mock.calls).toEqual([
        ['chore(lib-test): release version 1.0.0'],
      ])
    })

    it('fails when git refuses to stage the files it wrote', async () => {
      const step = createGitCommitStep()
      const git = createMockGitClient({ stageRefuses: true })
      const ctx: FlowContext = {
        ...createMockContext({ nextVersion: '1.0.0', bumpType: 'minor', modifiedFiles: ['/workspace/libs/test/package.json'] }),
        git,
      }

      const result = await step.execute(ctx)

      expect(result).toEqual(expect.objectContaining({ status: 'failed', error: expect.any(Error), message: 'Failed to stage files' }))
    })

    it('fails when git refuses to stage everything', async () => {
      const step = createGitCommitStep()
      const git = createMockGitClient({ stageRefuses: true })
      const ctx: FlowContext = {
        ...createMockContext({ nextVersion: '1.0.0', bumpType: 'minor' }),
        git,
      }

      const result = await step.execute(ctx)

      expect(result).toEqual(expect.objectContaining({ status: 'failed', error: expect.any(Error), message: 'Failed to stage files' }))
    })

    it('does not commit when git refuses to stage', async () => {
      const step = createGitCommitStep()
      const git = createMockGitClient({ stageRefuses: true })
      const ctx: FlowContext = {
        ...createMockContext({ nextVersion: '1.0.0', bumpType: 'minor', modifiedFiles: ['/workspace/libs/test/package.json'] }),
        git,
      }

      await step.execute(ctx)

      expect(git.createCommit).not.toHaveBeenCalled()
    })

    it('sets aside what is staged outside the files it wrote', async () => {
      const step = createGitCommitStep()
      const git = createMockGitClient()
      const ctx: FlowContext = {
        ...createMockContext({
          nextVersion: '1.0.0',
          bumpType: 'minor',
          modifiedFiles: ['/workspace/libs/test/package.json', '/workspace/libs/test/CHANGELOG.md'],
        }),
        git,
      }

      await step.execute(ctx)

      expect(git.setAsideStaged).toHaveBeenCalledWith(
        expect.objectContaining({ keep: ['libs/test/package.json', 'libs/test/CHANGELOG.md'] })
      )
    })

    it('sets nothing aside when it stages everything', async () => {
      const step = createGitCommitStep()
      const git = createMockGitClient()
      const ctx: FlowContext = {
        ...createMockContext({ nextVersion: '1.0.0', bumpType: 'minor' }),
        git,
      }

      await step.execute(ctx)

      expect(git.setAsideStaged).not.toHaveBeenCalled()
    })

    it('warns that it set aside paths, naming the file that records them', async () => {
      const step = createGitCommitStep()
      const logger = createMock<Logger>()
      const git = createMock<GitClient>({
        ...onBranch(),
        setAsideStaged: () => ({
          snapshot: { tree: 'tree123', head: 'head123', file: '/workspace/.git/versioning-set-aside', paths: ['notes.md'] },
          recovered: null,
          restore: () => ({ restored: ['notes.md'], superseded: [] }),
        }),
        stage: () => true,
        createCommit: () => createMock<GitCommit>({ hash: 'abc123def456' }),
      })
      const ctx: FlowContext = {
        ...createMockContext({ nextVersion: '1.0.0', bumpType: 'minor', modifiedFiles: ['/workspace/libs/test/package.json'] }),
        git,
        logger,
      }

      await step.execute(ctx)

      expect(logger.warn).toHaveBeenCalledWith(
        'Set aside 1 staged path(s) the release did not write until the commit is made; /workspace/.git/versioning-set-aside records them until they are back'
      )
    })

    it('warns that it put back what an earlier run left set aside', async () => {
      const step = createGitCommitStep()
      const logger = createMock<Logger>()
      const git = createMock<GitClient>({
        ...onBranch(),
        setAsideStaged: () => ({
          snapshot: null,
          recovered: { restored: ["it's.md", 'a(b).md'], superseded: [] },
          restore: () => ({ restored: [], superseded: [] }),
        }),
        stage: () => true,
        createCommit: () => createMock<GitCommit>({ hash: 'abc123def456' }),
      })
      const ctx: FlowContext = {
        ...createMockContext({ nextVersion: '1.0.0', bumpType: 'minor', modifiedFiles: ['/workspace/libs/test/package.json'] }),
        git,
        logger,
      }

      await step.execute(ctx)

      expect(logger.warn).toHaveBeenCalledWith("Staged again what an earlier run left set aside: it's.md, a(b).md")
    })

    it('warns when an earlier run left only superseded paths set aside', async () => {
      const step = createGitCommitStep()
      const logger = createMock<Logger>()
      const git = createMock<GitClient>({
        ...onBranch(),
        setAsideStaged: () => ({
          snapshot: null,
          recovered: { restored: [], superseded: ['libs/test/package.json'] },
          restore: () => ({ restored: [], superseded: [] }),
        }),
        stage: () => true,
        createCommit: () => createMock<GitCommit>({ hash: 'abc123def456' }),
      })
      const ctx: FlowContext = {
        ...createMockContext({ nextVersion: '1.0.0', bumpType: 'minor', modifiedFiles: ['/workspace/libs/test/package.json'] }),
        git,
        logger,
      }

      await step.execute(ctx)

      expect(logger.warn).toHaveBeenCalledWith('Staged again what an earlier run left set aside: nothing')
    })

    it('warns about the paths the release or a hook staged over what was set aside', async () => {
      const step = createGitCommitStep()
      const logger = createMock<Logger>()
      const git = createMock<GitClient>({
        ...onBranch(),
        setAsideStaged: () => ({
          snapshot: null,
          recovered: null,
          restore: () => ({ restored: ['notes.md'], superseded: ['libs/test/package.json'] }),
        }),
        stage: () => true,
        createCommit: () => createMock<GitCommit>({ hash: 'abc123def456' }),
      })
      const ctx: FlowContext = {
        ...createMockContext({ nextVersion: '1.0.0', bumpType: 'minor', modifiedFiles: ['/workspace/libs/test/package.json'] }),
        git,
        logger,
      }

      await step.execute(ctx)

      expect(logger.warn).toHaveBeenCalledWith(
        'Left as staged after the release commit (the release or a hook changed them): libs/test/package.json'
      )
    })

    it('fails during an operation in progress', async () => {
      const step = createGitCommitStep()
      const git = createMockGitClient({ operation: 'cherry-pick-in-progress' })
      const ctx: FlowContext = {
        ...createMockContext({ nextVersion: '1.0.0', bumpType: 'minor', modifiedFiles: ['/workspace/libs/test/package.json'] }),
        git,
      }

      const result = await step.execute(ctx)

      expect({ message: result.message, error: result.error?.message }).toEqual({
        message: 'A Git operation is in progress',
        error: 'Cannot commit the release during cherry-pick-in-progress: the commit would conclude it',
      })
    })

    it('stages nothing during an operation in progress', async () => {
      const step = createGitCommitStep()
      const git = createMockGitClient({ operation: 'merge-in-progress' })
      const ctx: FlowContext = {
        ...createMockContext({ nextVersion: '1.0.0', bumpType: 'minor' }),
        git,
      }

      await step.execute(ctx)

      expect(git.stage).not.toHaveBeenCalled()
    })

    it('fails on a detached HEAD', async () => {
      const step = createGitCommitStep()
      const git = createMockGitClient({ detached: true })
      const ctx: FlowContext = {
        ...createMockContext({ nextVersion: '1.0.0', bumpType: 'minor', modifiedFiles: ['/workspace/libs/test/package.json'] }),
        git,
      }

      const result = await step.execute(ctx)

      expect(result).toEqual(expect.objectContaining({ status: 'failed', message: 'HEAD is detached' }))
    })

    it('stages nothing on a detached HEAD', async () => {
      const step = createGitCommitStep()
      const git = createMockGitClient({ detached: true })
      const ctx: FlowContext = {
        ...createMockContext({ nextVersion: '1.0.0', bumpType: 'minor' }),
        git,
      }

      await step.execute(ctx)

      expect(git.stage).not.toHaveBeenCalled()
    })

    it("fails with Git's own words when it refuses to stage", async () => {
      const step = createGitCommitStep()
      const git = createMock<GitClient>({
        ...onBranch(),
        setAsideStaged: () => ({ snapshot: null, recovered: null, restore: () => ({ restored: [], superseded: [] }) }),
        stage: () => {
          throw new Error("Git refused to stage libs/test/package.json: fatal: pathspec 'libs/test/package.json' did not match any files")
        },
      })
      const ctx: FlowContext = {
        ...createMockContext({ nextVersion: '1.0.0', bumpType: 'minor', modifiedFiles: ['/workspace/libs/test/package.json'] }),
        git,
      }

      const result = await step.execute(ctx)

      expect(result.error?.message).toContain("fatal: pathspec 'libs/test/package.json' did not match any files")
    })

    it('reports both errors, the first one first, when the commit and the restore fail', async () => {
      const step = createGitCommitStep()
      const git = createMockGitClient({ commitFails: true, restoreFails: true })
      const ctx: FlowContext = {
        ...createMockContext({ nextVersion: '1.0.0', bumpType: 'minor', modifiedFiles: ['/workspace/libs/test/package.json'] }),
        git,
      }

      const result = await step.execute(ctx)

      expect({ message: result.message, error: result.error?.message }).toEqual({
        message: 'Failed to create commit, and could not put back the staged changes set aside',
        error: 'Mock commit failed; then Mock restore failed',
      })
    })

    it('fails when what is staged cannot be set aside', async () => {
      const step = createGitCommitStep()
      const git = createMockGitClient({ setAsideFails: true })
      const ctx: FlowContext = {
        ...createMockContext({ nextVersion: '1.0.0', bumpType: 'minor', modifiedFiles: ['/workspace/libs/test/package.json'] }),
        git,
      }

      const result = await step.execute(ctx)

      expect(result).toEqual(expect.objectContaining({ status: 'failed', message: 'Failed to set aside staged changes' }))
    })

    it('fails with the commit kept when what was set aside cannot be put back', async () => {
      const step = createGitCommitStep()
      const git = createMockGitClient({ restoreFails: true })
      const ctx: FlowContext = {
        ...createMockContext({ nextVersion: '1.0.0', bumpType: 'minor', modifiedFiles: ['/workspace/libs/test/package.json'] }),
        git,
      }

      const result = await step.execute(ctx)

      expect(result).toEqual({
        status: 'failed',
        error: expect.any(Error),
        message: 'Could not put back the staged changes set aside',
        stateUpdates: { commitHash: 'abc123def456' },
      })
    })

    it('wraps a non-Error refusal to set aside in an Error', async () => {
      const step = createGitCommitStep()
      const git = createMock<GitClient>({
        ...onBranch(),
        setAsideStaged: () => {
          throw 'string refusal'
        },
      })
      const ctx: FlowContext = {
        ...createMockContext({ nextVersion: '1.0.0', bumpType: 'minor', modifiedFiles: ['/workspace/libs/test/package.json'] }),
        git,
      }

      const result = await step.execute(ctx)

      expect(result.error).toEqual(expect.any(Error))
    })

    it('wraps a non-Error refusal to put back in an Error', async () => {
      const step = createGitCommitStep()
      const git = createMock<GitClient>({
        ...onBranch(),
        setAsideStaged: () => ({
          snapshot: null,
          recovered: null,
          restore: () => {
            throw 'string refusal'
          },
        }),
        stage: () => true,
        createCommit: () => createMock<GitCommit>({ hash: 'abc123def456' }),
      })
      const ctx: FlowContext = {
        ...createMockContext({ nextVersion: '1.0.0', bumpType: 'minor', modifiedFiles: ['/workspace/libs/test/package.json'] }),
        git,
      }

      const result = await step.execute(ctx)

      expect(result.error).toEqual(expect.any(Error))
    })

    it('asks whether the files it wrote are staged, on the version already held', async () => {
      const step = createGitCommitStep()
      const git = createMockGitClient()
      const ctx: FlowContext = {
        ...createMockContext({
          currentVersion: '1.0.0',
          nextVersion: '1.0.0',
          bumpType: 'minor',
          modifiedFiles: ['/workspace/libs/test/package.json', '/workspace/libs/test/CHANGELOG.md'],
        }),
        git,
      }

      await step.execute(ctx)

      expect(git.hasStagedChanges).toHaveBeenCalledWith(['libs/test/package.json', 'libs/test/CHANGELOG.md'])
    })

    it('asks about the whole index when it staged everything, on the version already held', async () => {
      const step = createGitCommitStep()
      const git = createMockGitClient()
      const ctx: FlowContext = {
        ...createMockContext({ currentVersion: '1.0.0', nextVersion: '1.0.0', bumpType: 'minor' }),
        git,
      }

      await step.execute(ctx)

      expect(git.hasStagedChanges).toHaveBeenCalledWith(undefined)
    })

    it('commits the whole index when it staged everything', async () => {
      const step = createGitCommitStep()
      const git = createMockGitClient()
      const ctx: FlowContext = {
        ...createMockContext({ nextVersion: '1.0.0', bumpType: 'minor' }),
        git,
      }

      await step.execute(ctx)

      expect(git.createCommit).toHaveBeenCalledWith('chore(lib-test): release version 1.0.0')
    })

    it('stages all files when modified files is empty', async () => {
      const step = createGitCommitStep()
      const git = createMockGitClient()
      const ctx: FlowContext = {
        ...createMockContext({ nextVersion: '1.0.0', bumpType: 'minor', modifiedFiles: [] }),
        git,
      }

      await step.execute(ctx)

      expect(git.stage).toHaveBeenCalledWith(['.'], { all: true, throwOnRefusal: true })
    })
  })

  describe('execute - success', () => {
    it('creates commit and returns commit hash', async () => {
      const step = createGitCommitStep()
      const git = createMockGitClient()
      const ctx: FlowContext = {
        ...createMockContext({ nextVersion: '1.0.0', bumpType: 'minor' }),
        git,
      }

      const result = await step.execute(ctx)

      expect(result).toEqual(
        expect.objectContaining({
          status: 'success',
          stateUpdates: expect.objectContaining({ commitHash: 'abc123def456' }),
          message: expect.stringContaining('Created commit abc123d'),
        })
      )
    })

    it('logs commit creation', async () => {
      const step = createGitCommitStep()
      const logger = createMock<Logger>()
      const ctx: FlowContext = {
        ...createMockContext({ nextVersion: '1.0.0', bumpType: 'minor' }),
        logger,
      }

      await step.execute(ctx)

      expect(logger.info).toHaveBeenCalledWith(expect.stringContaining('Created commit'))
    })
  })

  describe('execute - error handling', () => {
    it('fails when staging files fails', async () => {
      const step = createGitCommitStep()
      const git = createMockGitClient({ stageFails: true })
      const ctx: FlowContext = {
        ...createMockContext({
          nextVersion: '1.0.0',
          bumpType: 'minor',
          modifiedFiles: ['some-file.txt'],
        }),
        git,
      }

      const result = await step.execute(ctx)

      expect(result).toEqual(
        expect.objectContaining({ status: 'failed', error: expect.any(Error), message: expect.stringContaining('Failed to stage') })
      )
    })

    it('fails when commit creation fails', async () => {
      const step = createGitCommitStep()
      const git = createMockGitClient({ commitFails: true })
      const ctx: FlowContext = {
        ...createMockContext({ nextVersion: '1.0.0', bumpType: 'minor' }),
        git,
      }

      const result = await step.execute(ctx)

      expect(result).toEqual(
        expect.objectContaining({ status: 'failed', error: expect.any(Error), message: expect.stringContaining('Failed to create commit') })
      )
    })

    it('wraps non-Error throws in Error objects', async () => {
      const step = createGitCommitStep()
      const git = createMock<GitClient>({
        ...onBranch(),
        stage: () => {
          throw 'string error'
        },
      })
      const ctx: FlowContext = {
        ...createMockContext({ nextVersion: '1.0.0', bumpType: 'minor' }),
        git,
      }

      const result = await step.execute(ctx)

      expect(result).toEqual(expect.objectContaining({ status: 'failed', error: expect.any(Error) }))
    })
  })
})
