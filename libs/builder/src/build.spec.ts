import type { DeepMocked, Mock } from '@hyperfrontend/testing'
import type { MemoryMonitor } from './memory/monitor'
import type { BinConfig, BinOutput, BuildConfig, EntryPoint, EntryPointDiscovery, FormatOutputs } from './models'
import { afterEach, beforeEach } from 'node:test'
import { logger } from '@hyperfrontend/logging'
import { removeDirectory } from '@hyperfrontend/project-scope/core'
import { normalizeToNative } from '@hyperfrontend/project-scope/core/path'
import { createMock, describe, expect, it, jest } from '@hyperfrontend/testing'
import { useTempDir } from '@hyperfrontend/testing/fs'
import { runBinPhase } from './bin/run-bin-phase'
import { build, createBuildContext } from './build'
import { discoverEntries } from './bundle/entries/discover-entries'
import { runBundlePhase } from './bundle/run-bundle-phase'
import { assertOutputPathClearOfInputs, cleanOutputPath } from './clean-output'
import { createMemoryMonitor } from './memory/monitor'
import { finalizeFilesAllowlist } from './package/finalize-files'
import { runPackagePhase } from './package/run-package-phase'
jest.mock('./bundle/run-bundle-phase', () => ({ runBundlePhase: jest.fn() }))
jest.mock('./package/run-package-phase', () => ({ runPackagePhase: jest.fn() }))
jest.mock('./package/finalize-files', () => ({ finalizeFilesAllowlist: jest.fn() }))
jest.mock('./bin/run-bin-phase', () => ({ runBinPhase: jest.fn() }))
jest.mock('./bundle/entries/discover-entries', () => ({ discoverEntries: jest.fn() }))
jest.mock('./memory/monitor', () => ({ createMemoryMonitor: jest.fn() }))
jest.mock('./clean-output', () => ({ assertOutputPathClearOfInputs: jest.fn(), cleanOutputPath: jest.fn() }))
jest.mock('@hyperfrontend/project-scope/core', () => {
  const actual = jest.requireActual<typeof import('@hyperfrontend/project-scope/core')>('@hyperfrontend/project-scope/core')
  return { ...actual, removeDirectory: jest.fn() }
})

const ROOT_ENTRY: EntryPoint = { exportPath: '.', srcPath: '', inputFile: '/abs/repo/libs/foo/src/index.ts', isRoot: true }
const DISCOVERY: EntryPointDiscovery = {
  category: 'root',
  entryPoints: [ROOT_ENTRY],
  hasRootEntry: true,
  platformEntries: [],
  featureEntries: [],
}
const EMPTY_FORMATS: FormatOutputs = { esm: [], cjs: [], iife: [], umd: [] }

const baseConfig = (): BuildConfig => ({ projectRoot: '/abs/repo/libs/foo', workspaceRoot: '/abs/repo' })

const makeMonitor = (): DeepMocked<MemoryMonitor> => createMock<MemoryMonitor>({ getSnapshots: () => [] })

beforeEach(() => {
  ;(discoverEntries as Mock).mockReset().mockReturnValue(DISCOVERY)
  ;(runBundlePhase as Mock).mockReset().mockResolvedValue(EMPTY_FORMATS)
  ;(runPackagePhase as Mock).mockReset().mockResolvedValue(undefined)
  ;(finalizeFilesAllowlist as Mock).mockReset()
  ;(runBinPhase as Mock).mockReset().mockResolvedValue([])
  ;(createMemoryMonitor as Mock).mockReset()
  ;(assertOutputPathClearOfInputs as Mock).mockReset()
  ;(cleanOutputPath as Mock).mockReset()
  ;(removeDirectory as Mock).mockReset()
})

describe('createBuildContext', () => {
  it('resolves the project relative path against the workspace root', () => {
    const ctx = createBuildContext(baseConfig())
    expect(ctx.projectRelativePath).toBe('libs/foo')
  })

  it('defaults outputPath to <workspaceRoot>/dist/<projectRelativePath>', () => {
    const ctx = createBuildContext(baseConfig())
    expect(ctx.outputPath).toBe(normalizeToNative('/abs/repo/dist/libs/foo'))
  })

  it('honors an explicit outputPath override', () => {
    const ctx = createBuildContext({ ...baseConfig(), outputPath: '/abs/custom/out' })
    expect(ctx.outputPath).toBe('/abs/custom/out')
  })

  it('defaults tsConfigPath to <projectRoot>/tsconfig.lib.json', () => {
    const ctx = createBuildContext(baseConfig())
    expect(ctx.tsConfigPath).toBe(normalizeToNative('/abs/repo/libs/foo/tsconfig.lib.json'))
  })

  it('honors an explicit tsConfig override', () => {
    const ctx = createBuildContext({ ...baseConfig(), tsConfig: '/abs/custom/tsconfig.json' })
    expect(ctx.tsConfigPath).toBe('/abs/custom/tsconfig.json')
  })

  it('defaults external to an empty array', () => {
    const ctx = createBuildContext(baseConfig())
    expect(ctx.external).toEqual([])
  })

  it('defaults assets to an empty array', () => {
    const ctx = createBuildContext(baseConfig())
    expect(ctx.assets).toEqual([])
  })

  it('threads the configured external list through verbatim', () => {
    const ctx = createBuildContext({ ...baseConfig(), external: ['rollup'] })
    expect(ctx.external).toEqual(['rollup'])
  })

  it('preserves the configured asset specs by reference', () => {
    const assets = [{ from: '/abs/repo/libs/foo', files: ['README.md'] }]
    const ctx = createBuildContext({ ...baseConfig(), assets })
    expect(ctx.assets).toBe(assets)
  })

  it('defaults isWorkspacePackage to a predicate that always returns false', () => {
    const ctx = createBuildContext(baseConfig())
    expect(ctx.isWorkspacePackage('anything')).toBe(false)
  })

  it('preserves a supplied isWorkspacePackage predicate by reference', () => {
    const predicate = (name: string): boolean => name === '@scope/x'
    const ctx = createBuildContext({ ...baseConfig(), isWorkspacePackage: predicate })
    expect(ctx.isWorkspacePackage).toBe(predicate)
  })

  it('runs entry-point discovery against the project root', () => {
    createBuildContext(baseConfig())
    expect(discoverEntries).toHaveBeenCalledWith('/abs/repo/libs/foo')
  })

  it('stores the entry-point discovery result on the context', () => {
    const ctx = createBuildContext(baseConfig())
    expect(ctx.entryPointDiscovery).toBe(DISCOVERY)
  })

  it('captures startedAt as a wall-clock timestamp at the moment of creation', () => {
    const before = Date.now()
    const ctx = createBuildContext(baseConfig())
    const after = Date.now()
    expect({ notBefore: ctx.startedAt >= before, notAfter: ctx.startedAt <= after }).toEqual({ notBefore: true, notAfter: true })
  })

  describe('bundleAllDeps integration', () => {
    const fixture = useTempDir({ prefix: 'builder-build-bundle-all-' })
    const seedPkg = (deps: Record<string, string>, peer?: Record<string, string>): string => {
      fixture.write('package.json', { dependencies: deps, peerDependencies: peer ?? {} })
      return fixture.path
    }

    it('defaults bundledDeps to an empty list when no format opts in', () => {
      const projectRoot = seedPkg({ rollup: '*' })
      const ctx = createBuildContext({ projectRoot, workspaceRoot: '/abs/repo' })
      expect(ctx.bundledDeps).toEqual([])
    })

    it('populates bundledDeps when ESM opts in via boolean', () => {
      const projectRoot = seedPkg({ rollup: '*', postject: '*' })
      const ctx = createBuildContext({
        projectRoot,
        workspaceRoot: '/abs/repo',
        esm: { bundleWorkspaceDeps: false, bundleAllDeps: true },
      })
      expect(ctx.bundledDeps).toEqual(['postject', 'rollup'])
    })

    it('honours object override include / exclude across CJS and ESM configs', () => {
      const projectRoot = seedPkg({ rollup: '*', postject: '*' })
      const ctx = createBuildContext({
        projectRoot,
        workspaceRoot: '/abs/repo',
        esm: { bundleWorkspaceDeps: false, bundleAllDeps: { include: ['lodash'], exclude: ['postject'] } },
        cjs: { bundleWorkspaceDeps: false, bundleAllDeps: { include: ['lodash'] } },
      })
      expect(ctx.bundledDeps).toEqual(['lodash', 'rollup'])
    })

    it('passes the workspace predicate through so workspace deps are subtracted', () => {
      // context: the workspace dep must be resolvable (mapped + seeded) so bundleAllDeps resolution succeeds rather than failing loud
      fixture.writeTree({
        'libs/foo/package.json': { dependencies: { rollup: '*', '@hyperfrontend/logging': '*' } },
        'libs/logging/package.json': { name: 'logging' },
        'libs/logging/tsconfig.lib.json': { compilerOptions: {} },
        'libs/logging/src/index.ts': 'export {}',
        'tsconfig.base.json': { compilerOptions: { baseUrl: '.', paths: { '@hyperfrontend/logging': ['libs/logging/src/index.ts'] } } },
      })
      const ctx = createBuildContext({
        projectRoot: fixture.resolve('libs/foo'),
        workspaceRoot: fixture.path,
        isWorkspacePackage: (n) => n.startsWith('@hyperfrontend/'),
        esm: { bundleWorkspaceDeps: true, bundleAllDeps: true },
      })
      expect(ctx.bundledDeps).toEqual(['rollup'])
    })

    it('handles array-of-config formats when collecting bundleAllDeps options', () => {
      const projectRoot = seedPkg({ a: '*', b: '*' })
      const ctx = createBuildContext({
        projectRoot,
        workspaceRoot: '/abs/repo',
        esm: [
          { bundleWorkspaceDeps: false, bundleAllDeps: { include: ['a'] } },
          { bundleWorkspaceDeps: false, bundleAllDeps: { exclude: ['b'] } },
        ],
      })
      expect(ctx.bundledDeps).toEqual(['a'])
    })
  })
})

describe('build', () => {
  it('runs bundle, package, bin, then files-finalize in order with the resolved context', async () => {
    const callOrder: string[] = []
    ;(runBundlePhase as Mock).mockImplementationOnce(async () => {
      callOrder.push('bundle')
      return EMPTY_FORMATS
    })
    ;(runPackagePhase as Mock).mockImplementationOnce(async () => {
      callOrder.push('package')
    })
    ;(runBinPhase as Mock).mockImplementationOnce(async () => {
      callOrder.push('bin')
      return []
    })
    ;(finalizeFilesAllowlist as Mock).mockImplementationOnce(() => {
      callOrder.push('finalize')
    })
    await build(baseConfig())
    expect(callOrder).toEqual(['bundle', 'package', 'bin', 'finalize'])
  })

  it('finalizes the files allowlist with the resolved context and config', async () => {
    const config = baseConfig()
    await build(config)
    const ctxArg = (runBinPhase as Mock).mock.calls[0][0]
    expect(finalizeFilesAllowlist).toHaveBeenCalledWith(ctxArg, config)
  })

  it('forwards a BuildContext resolved from the config to the bundle phase', async () => {
    await build(baseConfig())
    expect((runBundlePhase as Mock).mock.calls[0][0]).toEqual(
      expect.objectContaining({ projectRoot: '/abs/repo/libs/foo', workspaceRoot: '/abs/repo' })
    )
  })

  it('passes the package phase the same BuildContext instance as the bundle phase', async () => {
    await build(baseConfig())
    const ctxArg = (runBundlePhase as Mock).mock.calls[0][0]
    expect((runPackagePhase as Mock).mock.calls[0][0]).toBe(ctxArg)
  })

  it('passes the bin phase the same BuildContext instance as the bundle phase', async () => {
    await build(baseConfig())
    const ctxArg = (runBundlePhase as Mock).mock.calls[0][0]
    expect((runBinPhase as Mock).mock.calls[0][0]).toBe(ctxArg)
  })

  it('forwards the BuildConfig to the bundle phase', async () => {
    const config = baseConfig()
    await build(config)
    expect(runBundlePhase).toHaveBeenCalledWith(expect.any(Object), config, undefined)
  })

  it('forwards the BuildConfig to the package phase', async () => {
    const config = baseConfig()
    await build(config)
    expect(runPackagePhase).toHaveBeenCalledWith(expect.any(Object), config, EMPTY_FORMATS)
  })

  it('feeds the bundle outputs into the package phase', async () => {
    const formats: FormatOutputs = { esm: [ROOT_ENTRY], cjs: [], iife: [], umd: [] }
    ;(runBundlePhase as Mock).mockResolvedValueOnce(formats)
    await build(baseConfig())
    expect(runPackagePhase).toHaveBeenCalledWith(expect.any(Object), expect.any(Object), formats)
  })

  it('passes the configured bin declarations to the bin phase', async () => {
    const bins: BinConfig[] = [{ name: 'cz', format: 'cjs' }]
    await build({ ...baseConfig(), bin: bins })
    expect(runBinPhase).toHaveBeenCalledWith(expect.any(Object), bins)
  })

  it('passes an empty bin list when config.bin is omitted', async () => {
    await build(baseConfig())
    expect(runBinPhase).toHaveBeenCalledWith(expect.any(Object), [])
  })

  it('returns success: true with format counts derived from FormatOutputs', async () => {
    const formats: FormatOutputs = {
      esm: [ROOT_ENTRY, ROOT_ENTRY],
      cjs: [ROOT_ENTRY],
      iife: [{ config: { globalName: 'X' }, entries: [ROOT_ENTRY] }],
      umd: [
        { config: { globalName: 'X' }, entries: [ROOT_ENTRY] },
        { config: { globalName: 'X' }, entries: [ROOT_ENTRY] },
      ],
    }
    ;(runBundlePhase as Mock).mockResolvedValueOnce(formats)
    const result = await build(baseConfig())
    expect(result).toMatchObject({ success: true, formatCounts: { esm: 2, cjs: 1, iife: 1, umd: 2 } })
  })

  it('aggregates the bin outputs returned by runBinPhase', async () => {
    const binOutputs: BinOutput[] = [{ name: 'cz', kind: 'cjs', outputPath: '/abs/dist/cz.js' }]
    ;(runBinPhase as Mock).mockResolvedValueOnce(binOutputs)
    const result = await build(baseConfig())
    expect(result.binOutputs).toBe(binOutputs)
  })

  it('reports a non-negative durationMs derived from the build start time', async () => {
    const result = await build(baseConfig())
    expect(result.durationMs).toBeGreaterThanOrEqual(0)
  })

  it('does not create a memory monitor when memoryMonitor is omitted', async () => {
    await build(baseConfig())
    expect(createMemoryMonitor).not.toHaveBeenCalled()
  })

  it('creates a memory monitor with default thresholds when memoryMonitor is true', async () => {
    ;(createMemoryMonitor as Mock).mockReturnValueOnce(makeMonitor())
    await build({ ...baseConfig(), memoryMonitor: true })
    expect(createMemoryMonitor).toHaveBeenCalledWith(undefined)
  })

  it('logs the build start through the monitor', async () => {
    const monitor = makeMonitor()
    ;(createMemoryMonitor as Mock).mockReturnValueOnce(monitor)
    await build({ ...baseConfig(), memoryMonitor: true })
    expect(monitor.logDebug).toHaveBeenCalledWith('build:start')
  })

  it('checkpoints the monitor after the bundle, package and bin phases', async () => {
    const monitor = makeMonitor()
    ;(createMemoryMonitor as Mock).mockReturnValueOnce(monitor)
    await build({ ...baseConfig(), memoryMonitor: true })
    expect(monitor.check.mock.calls.map(([label]) => label)).toEqual(expect.arrayContaining(['bundle:end', 'package:end', 'bin:end']))
  })

  it('flushes the monitor summary once when the build completes', async () => {
    const monitor = makeMonitor()
    ;(createMemoryMonitor as Mock).mockReturnValueOnce(monitor)
    await build({ ...baseConfig(), memoryMonitor: true })
    expect(monitor.logSummary).toHaveBeenCalledTimes(1)
  })

  it('creates a memory monitor with custom thresholds when memoryMonitor is an options object', async () => {
    const monitor = makeMonitor()
    ;(createMemoryMonitor as Mock).mockReturnValueOnce(monitor)
    const opts = { warningMB: 100, criticalMB: 200, growthMB: 25 }
    await build({ ...baseConfig(), memoryMonitor: opts })
    expect(createMemoryMonitor).toHaveBeenCalledWith(opts)
  })

  it('threads the resolved monitor into runBundlePhase so per-rollup checkpoints fire', async () => {
    const monitor = makeMonitor()
    ;(createMemoryMonitor as Mock).mockReturnValueOnce(monitor)
    const config = { ...baseConfig(), memoryMonitor: true }
    await build(config)
    expect(runBundlePhase).toHaveBeenCalledWith(expect.any(Object), config, monitor)
  })

  it('rethrows when a phase fails with a monitor configured', async () => {
    ;(createMemoryMonitor as Mock).mockReturnValueOnce(makeMonitor())
    const boom = new Error('bundle failed')
    ;(runBundlePhase as Mock).mockRejectedValueOnce(boom)
    await expect(build({ ...baseConfig(), memoryMonitor: true })).rejects.toBe(boom)
  })

  it('flushes the monitor summary when a phase fails', async () => {
    const monitor = makeMonitor()
    ;(createMemoryMonitor as Mock).mockReturnValueOnce(monitor)
    ;(runBundlePhase as Mock).mockRejectedValueOnce(new Error('bundle failed'))
    await build({ ...baseConfig(), memoryMonitor: true }).catch(() => undefined)
    expect(monitor.logSummary).toHaveBeenCalledTimes(1)
  })

  it('runs no later phase once a phase fails', async () => {
    ;(createMemoryMonitor as Mock).mockReturnValueOnce(makeMonitor())
    ;(runBundlePhase as Mock).mockRejectedValueOnce(new Error('bundle failed'))
    await build({ ...baseConfig(), memoryMonitor: true }).catch(() => undefined)
    expect({ package: (runPackagePhase as Mock).mock.calls, bin: (runBinPhase as Mock).mock.calls }).toEqual({ package: [], bin: [] })
  })

  it('rethrows phase failures even when no monitor is configured', async () => {
    const boom = new Error('package failed')
    ;(runPackagePhase as Mock).mockRejectedValueOnce(boom)
    await expect(build(baseConfig())).rejects.toBe(boom)
  })

  describe('verbose log level wiring', () => {
    afterEach(() => {
      logger.setLogLevel('error')
    })

    it('raises the shared logger to debug when verbose is true', async () => {
      await build({ ...baseConfig(), verbose: true })
      expect(logger.getLogLevel()).toBe('debug')
    })

    it('resets the shared logger to error when verbose is false', async () => {
      logger.setLogLevel('debug')
      await build({ ...baseConfig(), verbose: false })
      expect(logger.getLogLevel()).toBe('error')
    })

    it('keeps the shared logger at error when verbose is omitted', async () => {
      logger.setLogLevel('debug')
      await build(baseConfig())
      expect(logger.getLogLevel()).toBe('error')
    })
  })

  describe('output cleaning', () => {
    it('checks the output against the build inputs before cleaning it', async () => {
      const callOrder: string[] = []
      ;(assertOutputPathClearOfInputs as Mock).mockImplementationOnce(() => {
        callOrder.push('inputs')
      })
      ;(cleanOutputPath as Mock).mockImplementationOnce(() => {
        callOrder.push('clean')
      })
      await build(baseConfig())
      expect(callOrder).toEqual(['inputs', 'clean'])
    })

    it('cleans the output before the first emitting phase, so stale artifacts never survive', async () => {
      const callOrder: string[] = []
      ;(cleanOutputPath as Mock).mockImplementationOnce(() => {
        callOrder.push('clean')
      })
      ;(runBundlePhase as Mock).mockImplementationOnce(async () => {
        callOrder.push('bundle')
        return EMPTY_FORMATS
      })
      await build(baseConfig())
      expect(callOrder).toEqual(['clean', 'bundle'])
    })

    it('cleans the resolved output path', async () => {
      await build(baseConfig())
      expect(cleanOutputPath).toHaveBeenCalledWith(expect.objectContaining({ outputPath: normalizeToNative('/abs/repo/dist/libs/foo') }))
    })

    it('skips the clean when the config opts out', async () => {
      await build({ ...baseConfig(), clean: false })
      expect(cleanOutputPath).not.toHaveBeenCalled()
    })

    it('still checks the output against the build inputs when the clean is skipped', async () => {
      await build({ ...baseConfig(), clean: false })
      expect(assertOutputPathClearOfInputs).toHaveBeenCalledWith(
        expect.objectContaining({ outputPath: normalizeToNative('/abs/repo/dist/libs/foo') })
      )
    })

    it('surfaces a refused output path', async () => {
      const refused = new Error('refused')
      ;(assertOutputPathClearOfInputs as Mock).mockImplementationOnce(() => {
        throw refused
      })
      await expect(build(baseConfig())).rejects.toBe(refused)
    })

    it('runs no phase once the output path is refused', async () => {
      ;(assertOutputPathClearOfInputs as Mock).mockImplementationOnce(() => {
        throw new Error('refused')
      })
      await build(baseConfig()).catch(() => undefined)
      expect(runBundlePhase).not.toHaveBeenCalled()
    })
  })

  describe('failed builds', () => {
    const OUTPUT_PATH = normalizeToNative('/abs/repo/dist/libs/foo')
    const PHASES: Array<[string, Mock]> = [
      ['bundle', runBundlePhase as Mock],
      ['package', runPackagePhase as Mock],
      ['bin', runBinPhase as Mock],
    ]

    it.each(PHASES)('removes the output when the %s phase fails', async (_phase, runPhase) => {
      runPhase.mockRejectedValueOnce(new Error('phase failed'))
      await build(baseConfig()).catch(() => undefined)
      expect(removeDirectory).toHaveBeenCalledWith(OUTPUT_PATH, { recursive: true, force: true })
    })

    it('rethrows the build error once the output is removed', async () => {
      const failure = new Error('declarations failed')
      ;(runBundlePhase as Mock).mockRejectedValueOnce(failure)
      await expect(build(baseConfig())).rejects.toBe(failure)
    })

    it('rethrows the build error when the output cannot be removed', async () => {
      const failure = new Error('declarations failed')
      ;(runBundlePhase as Mock).mockRejectedValueOnce(failure)
      ;(removeDirectory as Mock).mockImplementationOnce(() => {
        throw new Error('EBUSY')
      })
      await expect(build(baseConfig())).rejects.toBe(failure)
    })

    it('keeps the output of a successful build', async () => {
      await build(baseConfig())
      expect(removeDirectory).not.toHaveBeenCalled()
    })

    it('keeps the output when the config opts out of the clean', async () => {
      ;(runBundlePhase as Mock).mockRejectedValueOnce(new Error('phase failed'))
      await build({ ...baseConfig(), clean: false }).catch(() => undefined)
      expect(removeDirectory).not.toHaveBeenCalled()
    })

    it('leaves an output the clean refused untouched', async () => {
      ;(cleanOutputPath as Mock).mockImplementationOnce(() => {
        throw new Error('holds files this build did not write')
      })
      await build(baseConfig()).catch(() => undefined)
      expect(removeDirectory).not.toHaveBeenCalled()
    })

    it('leaves an output path that overlaps the build inputs untouched', async () => {
      ;(assertOutputPathClearOfInputs as Mock).mockImplementationOnce(() => {
        throw new Error('refused')
      })
      await build(baseConfig()).catch(() => undefined)
      expect(removeDirectory).not.toHaveBeenCalled()
    })
  })
})
