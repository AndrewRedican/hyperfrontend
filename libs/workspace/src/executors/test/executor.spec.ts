import type { Mock } from '@hyperfrontend/testing'
import type { ExecutorContext } from '../../runner/contract'
import { spawnSync } from 'node:child_process'
import { join } from 'node:path'
import { beforeEach } from 'node:test'
import { pathToFileURL } from 'node:url'
import { describe, expect, it, jest } from '@hyperfrontend/testing'
import { useTempDir } from '@hyperfrontend/testing/fs'
import { spawnSyncResult } from '@hyperfrontend/testing/process'
import { overridesOf, resolveFromWorkspace } from '../shared/workspace'
import { testExecutor, withSourcesPreload } from './executor'
jest.mock('node:child_process', () => ({ spawnSync: jest.fn() }))
jest.mock('../shared/workspace', () => ({ resolveFromWorkspace: jest.fn(), overridesOf: jest.fn() }))

const mockSpawn = spawnSync as Mock
const mockResolve = resolveFromWorkspace as Mock
const mockOverrides = overridesOf as Mock

/** What the clone of a workspace that overrides one package answers. */
const OVERRIDING = {
  hook: '/installed/workspace/hooks/index.mjs',
  linked: [{ root: '/repos/acme', packages: ['@acme/data'], aliases: {} }],
}

/** The Node options these cases start with, restored after each changes them. */
const NODE_OPTIONS = process.env['NODE_OPTIONS']

/**
 * The Node options the runner was started with.
 *
 * @returns The value of the variable in the environment of the first process started
 */
function startedWith(): unknown {
  return (mockSpawn.mock.calls[0]?.[2] as { env: Record<string, string | undefined> }).env['NODE_OPTIONS']
}

/** Where the workspace of these cases resolves the test runtime's hooks and this package's runner. */
const RESOLVED: Readonly<Record<string, string>> = {
  '@hyperfrontend/testing/hooks': '/installed/testing/hooks.mjs',
  '@hyperfrontend/workspace/executors/test': '/installed/workspace/executors/test/index.mjs',
}

beforeEach(() => {
  mockSpawn.mockReset()
  mockResolve.mockReset()
  mockOverrides.mockReset()
  mockOverrides.mockResolvedValue(null)
  if (NODE_OPTIONS === undefined) delete process.env['NODE_OPTIONS']
  else process.env['NODE_OPTIONS'] = NODE_OPTIONS
  mockResolve.mockImplementation((_root: string, specifier: string) => RESOLVED[specifier] ?? null)
})

const workspace = useTempDir({ prefix: 'test-executor-', tree: { 'libs/a/test.config.ts': 'export default {}\n' } })

/**
 * The context of a test task of the library at `libs/a`.
 *
 * @returns The context, rooted at the temporary workspace
 */
function context(): ExecutorContext {
  return {
    root: workspace.path,
    cwd: workspace.path,
    projectName: 'lib-a',
    targetName: 'test',
    target: {},
    projects: { 'lib-a': { root: 'libs/a' } },
    configuration: {},
  }
}

describe('testExecutor', () => {
  it('preloads the hooks of the test runtime the workspace resolves, then runs the runner of this package on the task', async () => {
    mockSpawn.mockReturnValueOnce(spawnSyncResult())
    await testExecutor({}, context())
    expect(mockSpawn.mock.calls[0]?.[1]).toEqual([
      '--disable-warning=MODULE_TYPELESS_PACKAGE_JSON',
      '--import',
      pathToFileURL('/installed/testing/hooks.mjs').href,
      '--input-type=module',
      '--eval',
      expect.stringContaining('runTestsCli'),
      pathToFileURL('/installed/workspace/executors/test/index.mjs').href,
      workspace.path,
      join(workspace.path, 'libs/a'),
      join(workspace.path, 'coverage', 'libs/a'),
      join(workspace.path, 'libs/a', 'test.config.ts'),
    ])
  })

  it('takes the test configuration and the coverage directory the options name', async () => {
    workspace.write('configs/a.test.config.ts', 'export default {}\n')
    mockSpawn.mockReturnValueOnce(spawnSyncResult())
    await testExecutor({ testConfig: 'configs/a.test.config.ts', coverageDirectory: 'out/coverage' }, context())
    expect((mockSpawn.mock.calls[0]?.[1] as string[]).slice(-2)).toEqual([
      join(workspace.path, 'out/coverage'),
      join(workspace.path, 'configs/a.test.config.ts'),
    ])
  })

  it('reports success when the runner exits cleanly', async () => {
    mockSpawn.mockReturnValueOnce(spawnSyncResult())
    expect(await testExecutor({}, context())).toEqual({ success: true })
  })

  it('reports failure when the runner exits with a failure', async () => {
    mockSpawn.mockReturnValueOnce(spawnSyncResult({ status: 1 }))
    expect(await testExecutor({}, context())).toEqual({ success: false })
  })

  it.each([
    ['names no project', { projectName: '' }],
    ['names a project the workspace does not have', { projectName: 'lib-absent' }],
    ['has no test configuration', { projects: { 'lib-a': { root: 'libs/none' } } }],
  ])('fails without starting the runner for a task that %s', async (_, difference) => {
    await testExecutor({}, { ...context(), ...difference })
    expect(mockSpawn).not.toHaveBeenCalled()
  })

  it.each(['@hyperfrontend/testing/hooks', '@hyperfrontend/workspace/executors/test'])(
    'fails without starting the runner where the workspace cannot resolve %s',
    async (missing) => {
      mockResolve.mockImplementation((_root: string, specifier: string) => (specifier === missing ? null : RESOLVED[specifier]))
      await testExecutor({}, context())
      expect(mockSpawn).not.toHaveBeenCalled()
    }
  )

  it('leaves the Node options of the test processes as they are where the clone overrides nothing', async () => {
    mockSpawn.mockReturnValueOnce(spawnSyncResult())
    await testExecutor({}, context())
    expect(startedWith()).toBe(NODE_OPTIONS)
  })

  it('preloads the hook that resolves overridden sources into every test process where the clone overrides some', async () => {
    delete process.env['NODE_OPTIONS']
    mockOverrides.mockResolvedValue(OVERRIDING)
    mockSpawn.mockReturnValueOnce(spawnSyncResult())
    await testExecutor({}, context())
    expect(startedWith()).toBe(`--import=${pathToFileURL('/installed/workspace/hooks/index.mjs').href}`)
  })

  it('keeps the Node options already set ahead of that preload', async () => {
    process.env['NODE_OPTIONS'] = '--no-warnings'
    mockOverrides.mockResolvedValue(OVERRIDING)
    mockSpawn.mockReturnValueOnce(spawnSyncResult())
    await testExecutor({}, context())
    expect(startedWith()).toBe(`--no-warnings --import=${pathToFileURL('/installed/workspace/hooks/index.mjs').href}`)
  })
})

describe('withSourcesPreload', () => {
  it('treats empty options as none', () => {
    expect(withSourcesPreload('', join(workspace.path, 'hook.js'))).toBe(`--import=${pathToFileURL(join(workspace.path, 'hook.js')).href}`)
  })

  it('writes a path with a space as one option', () => {
    expect(withSourcesPreload(undefined, join(workspace.path, 'my hooks', 'hook.js')).split(' ')).toHaveLength(1)
  })
})
