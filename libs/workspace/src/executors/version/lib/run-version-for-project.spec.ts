import type { Mock } from '@hyperfrontend/testing'
import type { FlowResult } from '@hyperfrontend/versioning/flow/models'
import type { FollowUp } from './run-version-for-project'
import { join } from 'node:path'
import { beforeEach } from 'node:test'
import { describe, expect, it, jest } from '@hyperfrontend/testing'
import { useTempDir } from '@hyperfrontend/testing/fs'
import { captureStdio } from '@hyperfrontend/testing/process'
import { createVersionFlow } from '@hyperfrontend/versioning/flow'
import { executeFlow } from '@hyperfrontend/versioning/flow/executor'
import { amendCommitNoEdit, recoverStaged, setAsideStaged, stage } from '@hyperfrontend/versioning/git/operations'
import { changedFromHead } from './changed-from-head'
import { isInUnstableGitState } from './is-in-unstable-git-state'
import { isVersionCommit } from './is-version-commit'
import { runVersion } from './run-version-for-project'
import { updateDependentVersions } from './update-dependent-versions'
import { updateE2eDependencies } from './update-e2e-dependencies'
jest.mock('@hyperfrontend/versioning/flow', () => ({ createVersionFlow: jest.fn(() => ({ config: {} })) }))
jest.mock('@hyperfrontend/versioning/flow/executor', () => ({ executeFlow: jest.fn() }))
jest.mock('@hyperfrontend/versioning/git/operations', () => ({
  stage: jest.fn(),
  amendCommitNoEdit: jest.fn(),
  setAsideStaged: jest.fn(),
  recoverStaged: jest.fn(),
}))
jest.mock('./changed-from-head', () => ({ changedFromHead: jest.fn(() => false) }))
jest.mock('./is-in-unstable-git-state', () => ({ isInUnstableGitState: jest.fn(() => false) }))
jest.mock('./is-version-commit', () => ({ isVersionCommit: jest.fn(() => false) }))
jest.mock('./update-dependent-versions', () => ({ updateDependentVersions: jest.fn(() => []) }))
jest.mock('./update-e2e-dependencies', () => ({ updateE2eDependencies: jest.fn(() => []) }))

const mockFlow = executeFlow as Mock
const mockCreateFlow = createVersionFlow as Mock
const mockStage = stage as Mock
const mockAmend = amendCommitNoEdit as Mock
const mockSetAside = setAsideStaged as Mock
const mockRecover = recoverStaged as Mock
const mockRestore = jest.fn(() => ({ restored: [], superseded: [] }))
const mockChanged = changedFromHead as Mock
const mockUnstable = isInUnstableGitState as Mock
const mockVersionCommit = isVersionCommit as Mock
const mockDependents = updateDependentVersions as Mock
const mockE2e = updateE2eDependencies as Mock

const workspace = useTempDir({ tree: { 'libs/core/package.json': JSON.stringify({ name: '@scope/core', version: '1.0.0' }) } })

/** The projects of the workspace: the versioned one, a library, and the e2e project that tests it. */
const PROJECTS = {
  core: { name: 'core', root: 'libs/core' },
  consumer: { name: 'consumer', root: 'libs/consumer' },
  'e2e-core': { name: 'e2e-core', root: 'e2e/core', implicitDependencies: ['core'] },
}

/**
 * A flow result.
 *
 * @param status - The outcome
 * @param state - The state the flow ended in
 * @returns A result with that outcome and state, no steps and a summary naming the outcome
 */
function flowResult(status: FlowResult['status'], state: FlowResult['state'] = {}): FlowResult {
  return { status, steps: [], state, duration: 1, summary: `${status}` }
}

/**
 * Runs the version flow on the core library of the workspace, quietly.
 *
 * @param overrides - Options beyond the workspace's own
 * @returns What the run reported
 */
function run(overrides: Partial<Parameters<typeof runVersion>[0]> = {}): ReturnType<typeof runVersion> {
  return runVersion({
    projectName: 'core',
    workspaceRoot: workspace.path,
    projectRoot: 'libs/core',
    projects: PROJECTS,
    quiet: true,
    ...overrides,
  })
}

beforeEach(() => {
  mockFlow.mockReset()
  mockCreateFlow.mockClear()
  mockStage.mockReset()
  mockAmend.mockReset()
  mockRestore.mockReset().mockReturnValue({ restored: [], superseded: [] })
  mockSetAside.mockReset().mockReturnValue({ snapshot: null, recovered: null, restore: mockRestore })
  mockRecover.mockReset().mockReturnValue(null)
  mockDependents.mockReset().mockReturnValue([])
  mockE2e.mockReset().mockReturnValue([])
  mockChanged.mockReset().mockReturnValue(false)
  mockUnstable.mockReset().mockReturnValue(false)
  mockVersionCommit.mockReset().mockReturnValue(false)
})

describe('runVersion', () => {
  it('stands down on a version commit for the project', async () => {
    mockVersionCommit.mockReturnValue(true)
    const result = await run()
    expect({ result, flowRuns: mockFlow.mock.calls.length }).toEqual({
      result: { success: true, bumped: false, previousVersion: null, newVersion: null, modifiedFiles: [] },
      flowRuns: 0,
    })
  })

  it('stands down while git is mid-rebase or mid-merge', async () => {
    mockUnstable.mockReturnValue(true)
    const result = await run()
    expect({ result, flowRuns: mockFlow.mock.calls.length }).toEqual({
      result: expect.objectContaining({ success: true, bumped: false }),
      flowRuns: 0,
    })
  })

  it('reports no bump when the flow finds no releasable commit', async () => {
    mockFlow.mockResolvedValue(flowResult('success', { currentVersion: '1.0.0' }))
    expect(await run()).toEqual(expect.objectContaining({ success: true, bumped: false, previousVersion: '1.0.0', newVersion: null }))
  })

  it('reports no bump when the flow skipped', async () => {
    mockFlow.mockResolvedValue(flowResult('skipped', { currentVersion: '1.0.0' }))
    expect(await run()).toEqual(expect.objectContaining({ success: true, bumped: false, previousVersion: '1.0.0' }))
  })

  it('reports no previous version when the flow skipped before reading one', async () => {
    mockFlow.mockResolvedValue(flowResult('skipped'))
    expect(await run()).toEqual(expect.objectContaining({ success: true, bumped: false, previousVersion: null }))
  })

  it('reports no bump, and no previous version, when the flow found no releasable commit and read no version', async () => {
    mockFlow.mockResolvedValue(flowResult('success'))
    expect(await run()).toEqual(expect.objectContaining({ success: true, bumped: false, previousVersion: null, newVersion: null }))
  })

  it('fails when the flow failed, with the flow summary', async () => {
    mockFlow.mockResolvedValue(flowResult('failed'))
    expect(await run()).toEqual(expect.objectContaining({ success: false, bumped: false, error: 'failed' }))
  })

  it('hands the flow the project root, the tag format and the commit window', async () => {
    mockFlow.mockResolvedValue(flowResult('skipped'))
    await run({ maxCommitFallback: 42, tagPrefix: 'v', releaseAs: 'minor', verbose: true, quiet: undefined, skipTag: false })
    expect(mockFlow).toHaveBeenCalledWith(
      expect.anything(),
      'core',
      workspace.path,
      expect.objectContaining({ projectRoot: 'libs/core', dryRun: false })
    )
  })

  it('links the changelog to the repository the root manifest states, ahead of the manifest of the project and the remote', async () => {
    workspace.write(
      'package.json',
      JSON.stringify({ name: 'acme', repository: { type: 'git', url: 'git+https://github.com/acme/monorepo.git' } })
    )
    mockFlow.mockResolvedValue(flowResult('skipped'))
    await run()
    expect(mockCreateFlow.mock.calls).toEqual([
      ['conventional', expect.objectContaining({ repository: expect.objectContaining({ baseUrl: 'https://github.com/acme/monorepo' }) })],
    ])
  })

  it('leaves the repository of the changelog to be inferred where the root manifest states none', async () => {
    mockFlow.mockResolvedValue(flowResult('skipped'))
    await run()
    expect(mockCreateFlow.mock.calls).toEqual([['conventional', expect.objectContaining({ repository: 'inferred' })]])
  })

  it('reports the files the flow changed, workspace-relative, and the pins its dependents took', async () => {
    mockFlow.mockResolvedValue(
      flowResult('success', {
        currentVersion: '1.0.0',
        nextVersion: '1.1.0',
        modifiedFiles: [join(workspace.path, 'libs', 'core', 'package.json'), 'elsewhere/CHANGELOG.md'],
      })
    )
    mockDependents.mockReturnValue(['libs/consumer/package.json'])
    mockE2e.mockReturnValue(['e2e/core/package.json'])
    expect(await run()).toEqual(
      expect.objectContaining({
        success: true,
        bumped: true,
        previousVersion: '1.0.0',
        newVersion: '1.1.0',
        modifiedFiles: ['libs/core/package.json', 'elsewhere/CHANGELOG.md', 'libs/consumer/package.json', 'e2e/core/package.json'],
      })
    )
  })

  it('pins the dependents of the package, and repins only the projects that depend on it implicitly', async () => {
    mockFlow.mockResolvedValue(flowResult('success', { nextVersion: '1.1.0' }))
    await run()
    expect({ dependents: mockDependents.mock.calls[0], e2e: mockE2e.mock.calls[0] }).toEqual({
      dependents: ['@scope/core', '1.1.0', workspace.path, PROJECTS, 'core', false],
      e2e: ['@scope/core', '1.1.0', workspace.path, [PROJECTS['e2e-core']], false],
    })
  })

  it('falls back to the manifest and the changelog when the flow does not say what it changed', async () => {
    mockFlow.mockResolvedValue(flowResult('success', { nextVersion: '1.1.0' }))
    workspace.write('libs/core/CHANGELOG.md', '# Changelog\n')
    expect((await run()).modifiedFiles).toEqual(['libs/core/package.json', 'libs/core/CHANGELOG.md'])
  })

  it('falls back to the manifest alone when the project has no changelog', async () => {
    mockFlow.mockResolvedValue(flowResult('success', { nextVersion: '1.1.0' }))
    expect((await run()).modifiedFiles).toEqual(['libs/core/package.json'])
  })

  it('calls each follow-up with the bump after the dependents are pinned, and commits what they changed with the bump', async () => {
    mockFlow.mockResolvedValue(flowResult('success', { currentVersion: '1.0.0', nextVersion: '1.1.0', modifiedFiles: [] }))
    const calls: unknown[] = []
    const first: FollowUp = (bump, flowRun) => {
      calls.push([bump, flowRun])
      return ['DOCUMENT.md']
    }
    const second: FollowUp = () => []
    const result = await run({ followUps: [first, second] })
    expect({
      calls,
      modifiedFiles: result.modifiedFiles,
      staged: mockStage.mock.calls[0]?.[0],
      amended: mockAmend.mock.calls.length,
    }).toEqual({
      calls: [
        [
          { projectName: 'core', projectRoot: 'libs/core', packageName: '@scope/core', previousVersion: '1.0.0', newVersion: '1.1.0' },
          { workspaceRoot: workspace.path, dryRun: false },
        ],
      ],
      modifiedFiles: ['DOCUMENT.md'],
      staged: ['DOCUMENT.md'],
      amended: 1,
    })
  })

  it('leaves the commit alone when the run skips committing, and on a dry run', async () => {
    mockFlow.mockResolvedValue(flowResult('success', { nextVersion: '1.1.0', modifiedFiles: [] }))
    mockDependents.mockReturnValue(['libs/consumer/package.json'])
    await run({ skipCommit: true })
    await run({ dryRun: true })
    expect({ staged: mockStage.mock.calls.length, amended: mockAmend.mock.calls.length }).toEqual({ staged: 0, amended: 0 })
  })

  it('fails the run when the commit cannot be amended', async () => {
    mockFlow.mockResolvedValue(flowResult('success', { nextVersion: '1.1.0', modifiedFiles: [] }))
    mockDependents.mockReturnValue(['libs/consumer/package.json'])
    mockStage.mockImplementation(() => {
      throw new Error('no git')
    })
    expect(await run()).toEqual(
      expect.objectContaining({
        success: false,
        bumped: true,
        modifiedFiles: ['libs/consumer/package.json'],
        error: 'Could not amend the version commit with the follow-up files: no git',
      })
    )
  })

  describe('on a branch that already carries its release commit', () => {
    /**
     * What the flow computes for an unpublished package whose release commit the branch carries:
     * the first release keeps the version the manifest already holds.
     *
     * @returns A successful result that brings 0.1.0 to 0.1.0
     */
    function releasedAlready(): FlowResult {
      return flowResult('success', {
        currentVersion: '0.1.0',
        nextVersion: '0.1.0',
        isFirstRelease: true,
        isPendingPublication: true,
        modifiedFiles: [join(workspace.path, 'libs', 'core', 'package.json'), join(workspace.path, 'libs', 'core', 'CHANGELOG.md')],
      })
    }

    it('records nothing, and pins nothing, when a later commit releases nothing new', async () => {
      mockFlow.mockResolvedValue(releasedAlready())
      const result = await run()
      expect({ result, pinned: mockDependents.mock.calls.length }).toEqual({
        result: expect.objectContaining({ success: true, bumped: false, previousVersion: '0.1.0', newVersion: null, modifiedFiles: [] }),
        pinned: 0,
      })
    })

    it('asks git whether the files the flow wrote differ from the last commit', async () => {
      mockFlow.mockResolvedValue(releasedAlready())
      await run()
      expect(mockChanged.mock.calls).toEqual([[workspace.path, ['libs/core/package.json', 'libs/core/CHANGELOG.md']]])
    })

    it('records the pending release when the run brought its changelog up to date', async () => {
      mockFlow.mockResolvedValue(releasedAlready())
      mockChanged.mockReturnValue(true)
      expect(await run()).toEqual(
        expect.objectContaining({
          bumped: true,
          previousVersion: '0.1.0',
          newVersion: '0.1.0',
          modifiedFiles: ['libs/core/package.json', 'libs/core/CHANGELOG.md'],
        })
      )
    })
  })

  it('pins nothing when the project carries no manifest', async () => {
    mockFlow.mockResolvedValue(flowResult('success', { nextVersion: '1.1.0', modifiedFiles: [] }))
    await run({ projectName: 'consumer', projectRoot: 'libs/consumer' })
    expect(mockDependents).not.toHaveBeenCalled()
  })
})

/**
 * Runs the version flow at the default level and answers what it printed.
 *
 * @returns Everything written to stdout and stderr
 */
async function printed(): Promise<string> {
  const stdio = captureStdio()
  try {
    await run({ quiet: false })
  } finally {
    stdio.restore()
  }
  return `${stdio.stdout()}${stdio.stderr()}`
}

describe('runVersion with what an earlier run left set aside', () => {
  it('puts it back before the flow runs', async () => {
    const order: string[] = []
    mockRecover.mockImplementation(() => {
      order.push('recover')
      return null
    })
    mockFlow.mockImplementation(async () => {
      order.push('flow')
      return flowResult('skipped')
    })
    await run()
    expect({ calls: mockRecover.mock.calls, order }).toEqual({ calls: [[{ cwd: workspace.path }]], order: ['recover', 'flow'] })
  })

  it('warns, at the default level, what it put back and what it left', async () => {
    mockFlow.mockResolvedValue(flowResult('skipped'))
    mockRecover.mockReturnValue({ restored: ["it's.md", 'a(b).md'], superseded: ['libs/core/package.json'] })
    expect(await printed()).toContain(
      "Staged again what an earlier run left set aside: it's.md, a(b).md; left as staged since: libs/core/package.json"
    )
  })

  it('says nothing was put back or left when the lists are empty', async () => {
    mockFlow.mockResolvedValue(flowResult('skipped'))
    mockRecover.mockReturnValue({ restored: [], superseded: [] })
    expect(await printed()).toContain('Staged again what an earlier run left set aside: nothing; left as staged since: nothing')
  })

  it('recovers nothing on a dry run, when the run skips committing, or mid-merge', async () => {
    mockFlow.mockResolvedValue(flowResult('skipped'))
    await run({ dryRun: true })
    await run({ skipCommit: true })
    mockUnstable.mockReturnValue(true)
    await run()
    expect(mockRecover).not.toHaveBeenCalled()
  })

  it('fails without running the flow when it cannot put it back', async () => {
    mockRecover.mockImplementation(() => {
      throw new Error('fatal: bad object tree123')
    })
    const result = await run()
    expect({ result, flowRuns: mockFlow.mock.calls.length }).toEqual({
      result: {
        success: false,
        bumped: false,
        previousVersion: null,
        newVersion: null,
        modifiedFiles: [],
        error: 'Could not put back what an earlier run left set aside: fatal: bad object tree123',
      },
      flowRuns: 0,
    })
  })
})

describe('runVersion with what was staged around the amend', () => {
  beforeEach(() => {
    mockFlow.mockResolvedValue(flowResult('success', { currentVersion: '1.0.0', nextVersion: '1.1.0', modifiedFiles: [] }))
    mockDependents.mockReturnValue(['libs/consumer/package.json'])
  })

  it('sets aside what is staged outside the follow-up files, from the workspace root', async () => {
    await run()
    expect(mockSetAside.mock.calls).toEqual([[{ cwd: workspace.path, keep: ['libs/consumer/package.json'] }]])
  })

  it('stages the follow-up files, asking Git to say why it refuses', async () => {
    await run()
    expect(mockStage.mock.calls).toEqual([[['libs/consumer/package.json'], { cwd: workspace.path, throwOnRefusal: true }]])
  })

  it('sets aside, stages, amends and puts back in that order', async () => {
    const order: string[] = []
    mockSetAside.mockImplementation(() => {
      order.push('set aside')
      return { snapshot: null, recovered: null, restore: mockRestore }
    })
    mockStage.mockImplementation(() => order.push('stage'))
    mockAmend.mockImplementation(() => order.push('amend'))
    mockRestore.mockImplementation(() => {
      order.push('restore')
      return { restored: [], superseded: [] }
    })
    await run()
    expect(order).toEqual(['set aside', 'stage', 'amend', 'restore'])
  })

  it('sets nothing aside when no follow-up file changed', async () => {
    mockDependents.mockReturnValue([])
    await run()
    expect(mockSetAside).not.toHaveBeenCalled()
  })

  it('warns, at the default level, that it set paths aside and where they are recorded', async () => {
    mockSetAside.mockReturnValue({
      snapshot: { tree: 'tree123', head: 'head123', file: '/repo/.git/versioning-set-aside', paths: ['notes.md'] },
      recovered: null,
      restore: mockRestore,
    })
    expect(await printed()).toContain(
      'Set aside 1 staged path(s) until the amend is made; /repo/.git/versioning-set-aside records them until they are back'
    )
  })

  it('warns, at the default level, about paths the release or a hook staged over what was set aside', async () => {
    mockRestore.mockReturnValue({ restored: ['notes.md'], superseded: ['libs/consumer/package.json'] })
    expect(await printed()).toContain(
      'Left as staged after the release commit (the release or a hook changed them): libs/consumer/package.json'
    )
  })

  it('puts back what it set aside when the amend fails', async () => {
    mockAmend.mockImplementation(() => {
      throw new Error('hook failed')
    })
    await run()
    expect(mockRestore).toHaveBeenCalledTimes(1)
  })

  it('reports both errors, the first one first, when the amend and the restore fail', async () => {
    mockAmend.mockImplementation(() => {
      throw new Error('hook failed')
    })
    mockRestore.mockImplementation(() => {
      throw new Error('Could not put back the staged changes set aside')
    })
    expect((await run()).error).toBe(
      'Could not amend the version commit with the follow-up files: hook failed; then Could not put back the staged changes set aside'
    )
  })

  it('reports the run failed, with what it did, when what was set aside cannot be put back', async () => {
    mockRestore.mockImplementation(() => {
      throw new Error('Could not put back the staged changes set aside')
    })
    expect(await run()).toEqual(
      expect.objectContaining({
        success: false,
        bumped: true,
        newVersion: '1.1.0',
        error: 'Could not put back the staged changes set aside',
      })
    )
  })

  it('fails without amending when what is staged cannot be set aside', async () => {
    mockSetAside.mockImplementation(() => {
      throw new Error('index is locked')
    })
    const result = await run()
    expect({ error: result.error, amended: mockAmend.mock.calls.length }).toEqual({
      error: 'Could not set aside what is staged before amending the version commit: index is locked',
      amended: 0,
    })
  })
})
