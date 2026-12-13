import type { TestConfig } from './config'
import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { describe, it } from 'node:test'
import { fileURLToPath, pathToFileURL } from 'node:url'
import {
  buildRunPlan,
  moduleUrl,
  selectSpecFiles,
  serialiseFileTimeout,
  serialiseMockLifecycle,
  serialiseModuleMap,
  serialiseSetupFiles,
  setupPaths,
} from './argv'
import { BASELINE_COVERAGE_EXCLUDE, withDefaults } from './config'

const PROJECT = '/workspace/libs/example'
const COVERAGE = '/workspace/coverage/libs/example'

/**
 * Where the package's entries are, relative to this spec: beside the runner it sits with.
 */
const PACKAGE_SRC = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const HOOKS_URL = pathToFileURL(join(PACKAGE_SRC, 'hooks', 'index.ts')).href
const DOM_URL = pathToFileURL(join(PACKAGE_SRC, 'dom', 'index.ts')).href
const REPORTER_URL = pathToFileURL(join(PACKAGE_SRC, 'reporter', 'index.ts')).href

const SINGLE: TestConfig = {
  environments: [{ name: 'node', testMatch: ['src/**/*.spec.ts'] }],
  coverageInclude: ['src/**/*.ts'],
}

/**
 * A project root holding real spec files, for the cases that expand a glob rather than
 * hand it to Node.
 */
const FIXTURE_ROOT = mkdtempSync(join(tmpdir(), 'hf-selection-'))
mkdirSync(join(FIXTURE_ROOT, 'src'), { recursive: true })
for (const name of ['one.spec.ts', 'two.spec.ts', 'one.browser.spec.ts']) writeFileSync(join(FIXTURE_ROOT, 'src', name), '')

/**
 * Builds a plan for the first environment of a configuration.
 *
 * @param config - The configuration to plan.
 * @returns The arguments the runner would pass to Node.
 */
function planArgs(config: TestConfig): string[] {
  const resolved = withDefaults(config)
  const environment = resolved.environments[0]
  if (!environment) throw new Error('the fixture must declare an environment')
  return buildRunPlan(resolved, environment, PROJECT, COVERAGE).argv
}

describe('withDefaults', () => {
  it('applies the baseline coverage exclusions', () => {
    assert.deepEqual(withDefaults(SINGLE).coverageExclude, BASELINE_COVERAGE_EXCLUDE)
  })

  it('keeps a project own exclusions after the baseline', () => {
    assert.deepEqual(withDefaults({ ...SINGLE, coverageExclude: ['src/models/**'] }).coverageExclude, [
      ...BASELINE_COVERAGE_EXCLUDE,
      'src/models/**',
    ])
  })

  it('defaults the per-test timeout', () => {
    assert.equal(withDefaults(SINGLE).testTimeout, 30_000)
  })

  it("gives a test its file's time limit when it declares none of its own", () => {
    assert.equal(withDefaults({ ...SINGLE, fileTimeout: 300_000 }).testTimeout, 300_000)
  })

  it("holds a test's limit to the longest Node takes when its file's is longer", () => {
    assert.equal(withDefaults({ ...SINGLE, fileTimeout: 3_000_000_000 }).testTimeout, 2_147_483_647)
  })

  it("keeps a declared timeout beside a file's time limit", () => {
    assert.equal(withDefaults({ ...SINGLE, testTimeout: 5_000, fileTimeout: 300_000 }).testTimeout, 5_000)
  })

  it('keeps a declared timeout', () => {
    assert.equal(withDefaults({ ...SINGLE, testTimeout: 5_000 }).testTimeout, 5_000)
  })
})

describe('buildRunPlan', () => {
  it('imports the resolution hooks before anything else', () => {
    assert.deepEqual(planArgs(SINGLE).slice(1, 3), ['--import', HOOKS_URL])
  })

  it('silences the warning Node raises for every typeless TypeScript file', () => {
    assert.equal(planArgs(SINGLE)[0], '--disable-warning=MODULE_TYPELESS_PACKAGE_JSON')
  })

  it('always enables coverage', () => {
    assert.equal(planArgs(SINGLE).includes('--experimental-test-coverage'), true)
  })

  it('passes each include glob', () => {
    assert.equal(planArgs(SINGLE).includes('--test-coverage-include=src/**/*.ts'), true)
  })

  it('passes each baseline exclusion', () => {
    assert.equal(planArgs(SINGLE).includes('--test-coverage-exclude=**/*.spec.ts'), true)
  })

  it('passes the declared timeout', () => {
    assert.equal(planArgs({ ...SINGLE, testTimeout: 1_000 }).includes('--test-timeout=1000'), true)
  })

  it("passes the file's time limit as the timeout of a test that declares none", () => {
    assert.equal(planArgs({ ...SINGLE, fileTimeout: 300_000 }).includes('--test-timeout=300000'), true)
  })

  it('passes thirty seconds where neither limit is declared', () => {
    assert.equal(planArgs(SINGLE).includes('--test-timeout=30000'), true)
  })

  it('never asks Node to enforce a threshold, since it would judge each module evaluation separately', () => {
    assert.equal(
      planArgs({ ...SINGLE, coverageThresholds: { lines: 100, branches: 96, functions: 98 } }).some((argument) =>
        argument.startsWith('--test-coverage-lines=')
      ),
      false
    )
  })

  it('reports through the runner own reporter so Node coverage summary is held back', () => {
    assert.equal(planArgs(SINGLE).includes(`--test-reporter=${REPORTER_URL}`), true)
  })

  it('imports each setup file', () => {
    const args = planArgs({
      ...SINGLE,
      environments: [{ name: 'node', testMatch: ['src/**/*.spec.ts'], setupFiles: ['test.setup.ts'] }],
    })
    assert.equal(args.includes(pathToFileURL(`${PROJECT}/test.setup.ts`).href), true)
  })

  it('ends with the test globs', () => {
    assert.equal(planArgs(SINGLE).at(-1), 'src/**/*.spec.ts')
  })

  it('names a single environment raw report after the environment', () => {
    const resolved = withDefaults(SINGLE)
    const environment = resolved.environments[0]
    if (!environment) throw new Error('the fixture must declare an environment')
    assert.equal(buildRunPlan(resolved, environment, PROJECT, COVERAGE).lcovPath, '../../coverage/libs/example/lcov.node.info')
  })

  it('names each raw report after its environment when there are several', () => {
    const config: TestConfig = {
      ...SINGLE,
      environments: [
        { name: 'node', testMatch: ['src/**/*.spec.ts'] },
        { name: 'browser', testMatch: ['src/**/*.browser.spec.ts'] },
      ],
    }
    const resolved = withDefaults(config)
    const environment = resolved.environments[1]
    if (!environment) throw new Error('the fixture must declare two environments')
    assert.equal(buildRunPlan(resolved, environment, PROJECT, COVERAGE).lcovPath, '../../coverage/libs/example/lcov.browser.info')
  })

  it('excludes an environment ignored files from its coverage', () => {
    const config = withDefaults({
      ...SINGLE,
      environments: [{ name: 'node', testMatch: ['src/**/*.spec.ts'], testIgnore: ['**/*.browser.spec.ts'] }],
    })
    const environment = config.environments[0]
    if (!environment) throw new Error('the fixture must declare an environment')
    const args = buildRunPlan(config, environment, FIXTURE_ROOT, COVERAGE).argv
    assert.equal(args.includes('--test-coverage-exclude=**/*.browser.spec.ts'), true)
  })

  it('ends with the files an environment selection resolved to', () => {
    const config = withDefaults({
      ...SINGLE,
      environments: [{ name: 'node', testMatch: ['src/**/*.spec.ts'], testIgnore: ['**/*.browser.spec.ts'] }],
    })
    const environment = config.environments[0]
    if (!environment) throw new Error('the fixture must declare an environment')
    assert.deepEqual(buildRunPlan(config, environment, FIXTURE_ROOT, COVERAGE).argv.slice(-2), ['src/one.spec.ts', 'src/two.spec.ts'])
  })

  it('leaves the DOM out of an environment that did not ask for one', () => {
    assert.equal(planArgs(SINGLE).includes(DOM_URL), false)
  })

  it('installs a DOM after the hooks and before the setup files', () => {
    const args = planArgs({
      ...SINGLE,
      environments: [{ name: 'browser', testMatch: ['src/**/*.spec.ts'], dom: true, setupFiles: ['test.setup.ts'] }],
    })
    assert.deepEqual(args.slice(1, 7), [
      '--import',
      HOOKS_URL,
      '--import',
      DOM_URL,
      '--import',
      pathToFileURL(`${PROJECT}/test.setup.ts`).href,
    ])
  })
})

describe('moduleUrl', () => {
  it('renders a path the way pathToFileURL does', () => {
    assert.equal(moduleUrl(PROJECT), pathToFileURL(PROJECT).href)
  })

  it('renders a path as a file URL, which Node loads where a drive-letter path would not parse', () => {
    assert.equal(moduleUrl(PROJECT).startsWith('file:///'), true)
  })

  it('passes no bare absolute path to a preload or reporter flag', () => {
    const args = planArgs({
      ...SINGLE,
      environments: [{ name: 'browser', testMatch: ['src/**/*.spec.ts'], dom: true, setupFiles: ['test.setup.ts'] }],
    })
    const preloads = args.filter((_, index) => args[index - 1] === '--import')
    const reporters = args.filter((arg) => arg.startsWith('--test-reporter=')).map((arg) => arg.slice('--test-reporter='.length))
    assert.deepEqual(
      {
        preloadCount: preloads.length,
        barePaths: [...preloads, ...reporters].filter((value) => value !== 'lcov' && !value.startsWith('file:///')),
      },
      { preloadCount: 3, barePaths: [] }
    )
  })
})

describe('selectSpecFiles', () => {
  it('leaves the globs to Node when the environment ignores nothing', () => {
    assert.deepEqual(selectSpecFiles({ name: 'node', testMatch: ['src/**/*.spec.ts'] }, FIXTURE_ROOT), ['src/**/*.spec.ts'])
  })

  it('expands the globs when the environment ignores files, since Node cannot exclude any', () => {
    assert.deepEqual(
      selectSpecFiles({ name: 'node', testMatch: ['src/**/*.spec.ts'], testIgnore: ['**/*.browser.spec.ts'] }, FIXTURE_ROOT),
      ['src/one.spec.ts', 'src/two.spec.ts']
    )
  })

  it('refuses to run an environment its exclusions emptied', () => {
    assert.throws(
      () => selectSpecFiles({ name: 'node', testMatch: ['src/**/*.spec.ts'], testIgnore: ['**/*.spec.ts'] }, FIXTURE_ROOT),
      /matched no spec files/
    )
  })
})

describe('setupPaths', () => {
  it('returns nothing when the environment declares no setup file', () => {
    assert.deepEqual(setupPaths({ name: 'node', testMatch: [] }, PROJECT), [])
  })

  it('anchors each setup file to the project root', () => {
    assert.deepEqual(setupPaths({ name: 'node', testMatch: [], setupFiles: ['test.setup.ts'] }, PROJECT), [
      resolve(PROJECT, 'test.setup.ts'),
    ])
  })
})

describe('serialiseSetupFiles', () => {
  it('returns undefined when the environment declares none', () => {
    assert.equal(serialiseSetupFiles({ name: 'node', testMatch: [] }, PROJECT), undefined)
  })

  it('renders the absolute path of each setup file', () => {
    assert.equal(
      serialiseSetupFiles({ name: 'node', testMatch: [], setupFiles: ['test.setup.ts'] }, PROJECT),
      JSON.stringify([resolve(PROJECT, 'test.setup.ts')])
    )
  })
})

describe('serialiseMockLifecycle', () => {
  it('returns undefined when no lifecycle option is enabled', () => {
    assert.equal(serialiseMockLifecycle({ ...SINGLE, clearMocks: false }), undefined)
  })

  it('lists every enabled step in a fixed order', () => {
    assert.equal(serialiseMockLifecycle({ ...SINGLE, restoreMocks: true, resetMocks: true, clearMocks: true }), 'clear,reset,restore')
  })
})

describe('serialiseFileTimeout', () => {
  it('returns undefined when no limit is declared', () => {
    assert.equal(serialiseFileTimeout(SINGLE), undefined)
  })

  it('renders a declared limit in milliseconds', () => {
    assert.equal(serialiseFileTimeout({ ...SINGLE, fileTimeout: 180_000 }), '180000')
  })

  it('refuses a limit of zero', () => {
    assert.throws(
      () => serialiseFileTimeout({ ...SINGLE, fileTimeout: 0 }),
      /^Error: fileTimeout must be a positive whole number of milliseconds, received 0$/
    )
  })

  it('refuses a limit that is not a whole number', () => {
    assert.throws(() => serialiseFileTimeout({ ...SINGLE, fileTimeout: 1.5 }), /received 1\.5$/)
  })
})

describe('serialiseModuleMap', () => {
  it('returns undefined when no mapping is declared', () => {
    assert.equal(serialiseModuleMap(SINGLE), undefined)
  })

  it('serialises the declared mappings as pairs', () => {
    assert.equal(
      serialiseModuleMap({ ...SINGLE, moduleNameMapper: { '^\\./module-dir$': '<rootDir>/src/module-dir.stub.ts' } }),
      '[["^\\\\./module-dir$","<rootDir>/src/module-dir.stub.ts"]]'
    )
  })
})
