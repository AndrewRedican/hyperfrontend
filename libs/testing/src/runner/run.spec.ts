import type { TestConfig } from './config'
import assert from 'node:assert/strict'
import { readFileSync, symlinkSync } from 'node:fs'
import { join } from 'node:path'
import { describe, it } from 'node:test'
import { pathToFileURL } from 'node:url'
import { createTempDir } from '../fs/temp-dir'
import { workspaceRelativePath } from './portable-paths'
import { runProjectTests } from './run'

const WORKSPACE_ROOT = process.env['HF_TEST_WORKSPACE_ROOT'] ?? process.cwd()

/**
 * A throwaway project the runner can be pointed at.
 */
type Fixture = {
  /** Absolute path to the project root. */
  projectRoot: string
  /** Absolute path to the coverage output directory. */
  coverageDir: string
}

/**
 * Writes a minimal project with the given files.
 *
 * @param files - Project-relative paths mapped to their contents.
 * @returns Where the project and its coverage output live.
 */
function createFixture(files: Record<string, string>): Fixture {
  const projectRoot = createTempDir({ prefix: 'hf-runner-', tree: files }).path
  return { projectRoot, coverageDir: join(projectRoot, 'coverage') }
}

/**
 * Runs a fixture project under a single Node environment.
 *
 * @param fixture - The project to run.
 * @param overrides - Configuration applied on top of the defaults.
 * @returns What the run reported.
 */
function run(fixture: Fixture, overrides: Partial<TestConfig> = {}): ReturnType<typeof runProjectTests> {
  return runProjectTests(
    {
      environments: [{ name: 'node', testMatch: ['src/**/*.spec.ts'] }],
      coverageInclude: ['src/**/*.ts'],
      ...overrides,
    },
    { workspaceRoot: WORKSPACE_ROOT, projectRoot: fixture.projectRoot, coverageDir: fixture.coverageDir, silent: true }
  )
}

const PASSING_SOURCE = 'export const double = (value: number): number => value * 2\n'
const PASSING_SPEC = `import assert from 'node:assert/strict'
import { it } from 'node:test'
import { double } from './double'

it('doubles', () => {
  assert.equal(double(2), 4)
})
`

describe('runProjectTests', () => {
  it('reports success when the suite passes and coverage is complete', () => {
    const fixture = createFixture({ 'src/double.ts': PASSING_SOURCE, 'src/double.spec.ts': PASSING_SPEC })
    const { success, failures } = run(fixture)
    assert.deepEqual({ success, failures }, { success: true, failures: [] })
  })

  it('returns the coverage table for the caller to print', () => {
    const fixture = createFixture({ 'src/double.ts': PASSING_SOURCE, 'src/double.spec.ts': PASSING_SPEC })
    assert.equal(
      run(fixture).coverageTable.some((row) => row.startsWith('| `src/double.ts`')),
      true
    )
  })

  it('writes the merged report to lcov.info with paths from the workspace root', () => {
    const fixture = createFixture({ 'src/double.ts': PASSING_SOURCE, 'src/double.spec.ts': PASSING_SPEC })
    run(fixture)
    assert.equal(
      readFileSync(join(fixture.coverageDir, 'lcov.info'), 'utf8').includes(
        `SF:${workspaceRelativePath(WORKSPACE_ROOT, join(fixture.projectRoot, 'src/double.ts'))}\n`
      ),
      true
    )
  })

  it('counts a module evaluated twice as one file', () => {
    const fixture = createFixture({
      'src/double.ts': PASSING_SOURCE,
      'src/double.spec.ts': `import assert from 'node:assert/strict'
import { it } from 'node:test'
import { jest } from '@hyperfrontend/testing'
import { double } from './double'

it('doubles', async () => {
  jest.resetModules()
  const again = await import('./double')
  assert.equal(again.double(double(2)), 8)
})
`,
    })
    assert.equal(run(fixture).coverageTable.filter((row) => row.startsWith('| `src/double.ts`')).length, 1)
  })

  it('reports failure when a test fails', () => {
    const fixture = createFixture({
      'src/double.ts': PASSING_SOURCE,
      'src/double.spec.ts': PASSING_SPEC.replace('double(2), 4', 'double(2), 5'),
    })
    assert.match(run(fixture).failures.join('\n'), /environment "node" reported failures/)
  })

  it('reports failure when a source file no test loaded goes unmeasured', () => {
    const fixture = createFixture({
      'src/double.ts': PASSING_SOURCE,
      'src/orphan.ts': 'export const unused = (): number => 1\n',
      'src/double.spec.ts': PASSING_SPEC,
    })
    assert.match(run(fixture).failures.join('\n'), /src\/orphan\.ts/)
  })

  it('accepts an unmeasured file that the coverage exclusions cover', () => {
    const fixture = createFixture({
      'src/double.ts': PASSING_SOURCE,
      'src/orphan.ts': 'export const unused = (): number => 1\n',
      'src/double.spec.ts': PASSING_SPEC,
    })
    assert.equal(run(fixture, { coverageExclude: ['src/orphan.ts'] }).success, true)
  })

  it('reports failure when coverage falls below a declared threshold', () => {
    const fixture = createFixture({
      'src/double.ts': `${PASSING_SOURCE}export const never = (): number => 0\n`,
      'src/double.spec.ts': PASSING_SPEC,
    })
    assert.equal(run(fixture, { coverageThresholds: { functions: 100 } }).success, false)
  })

  it('accepts coverage that meets a declared threshold', () => {
    const fixture = createFixture({ 'src/double.ts': PASSING_SOURCE, 'src/double.spec.ts': PASSING_SPEC })
    assert.equal(run(fixture, { coverageThresholds: { functions: 100, lines: 100, branches: 100 } }).success, true)
  })

  it('runs every declared environment', () => {
    const fixture = createFixture({
      'src/double.ts': PASSING_SOURCE,
      'src/double.spec.ts': PASSING_SPEC,
      'src/other.ts': 'export const triple = (value: number): number => value * 3\n',
      'src/other.browser.spec.ts': `import assert from 'node:assert/strict'
import { it } from 'node:test'
import { triple } from './other'

it('triples', () => {
  assert.equal(triple(2), 6)
})
`,
    })

    const outcome = runProjectTests(
      {
        environments: [
          { name: 'node', testMatch: ['src/**/*.spec.ts'], testIgnore: ['src/**/*.browser.spec.ts'] },
          { name: 'browser', testMatch: ['src/**/*.browser.spec.ts'] },
        ],
        coverageInclude: ['src/**/*.ts'],
      },
      { workspaceRoot: WORKSPACE_ROOT, projectRoot: fixture.projectRoot, coverageDir: fixture.coverageDir, silent: true }
    )

    assert.equal(outcome.success, true)
  })

  it('merges every environment into the one lcov.info', () => {
    const fixture = createFixture({
      'src/double.ts': PASSING_SOURCE,
      'src/double.spec.ts': PASSING_SPEC,
      'src/other.ts': 'export const triple = (value: number): number => value * 3\n',
      'src/other.browser.spec.ts': `import assert from 'node:assert/strict'
import { it } from 'node:test'
import { triple } from './other'

it('triples', () => {
  assert.equal(triple(2), 6)
})
`,
    })

    runProjectTests(
      {
        environments: [
          { name: 'node', testMatch: ['src/**/*.spec.ts'], testIgnore: ['src/**/*.browser.spec.ts'] },
          { name: 'browser', testMatch: ['src/**/*.browser.spec.ts'] },
        ],
        coverageInclude: ['src/**/*.ts'],
      },
      { workspaceRoot: WORKSPACE_ROOT, projectRoot: fixture.projectRoot, coverageDir: fixture.coverageDir, silent: true }
    )

    const named = readFileSync(join(fixture.coverageDir, 'lcov.info'), 'utf8')
      .split(/\r?\n/)
      .filter((line) => line.startsWith('SF:'))
      .map((line) => line.slice(line.lastIndexOf('/') + 1))
    assert.deepEqual(named, ['double.ts', 'other.ts'])
  })

  it('reports every included file as unmeasured when the runner dies before covering anything', () => {
    const fixture = createFixture({
      'src/double.ts': PASSING_SOURCE,
      'src/double.spec.ts': PASSING_SPEC,
      'crash.setup.ts': 'process.exit(3)\n',
    })
    const outcome = run(fixture, { environments: [{ name: 'node', testMatch: ['src/**/*.spec.ts'], setupFiles: ['crash.setup.ts'] }] })
    assert.match(outcome.failures.join('\n'), /src\/double\.ts/)
  })

  it('redirects a specifier through the module name mapper', () => {
    const fixture = createFixture({
      'src/real.ts': "export const source = (): string => 'real'\n",
      'src/stub.ts': "export const source = (): string => 'stubbed'\n",
      'src/real.spec.ts': `import assert from 'node:assert/strict'
import { it } from 'node:test'
import { source } from './real'

it('sees the stub', () => {
  assert.equal(source(), 'stubbed')
})
`,
    })

    assert.equal(
      run(fixture, {
        // why: the redirect means real.ts is never loaded, so the completeness check would correctly flag it.
        coverageExclude: ['src/real.ts'],
        moduleNameMapper: { '^\\./real$': '<rootDir>/src/stub.ts' },
      }).success,
      true
    )
  })

  it('loads a setup file before the suite', () => {
    const fixture = createFixture({
      'src/flag.ts': "export const readFlag = (): string => String((globalThis as Record<string, unknown>)['hfSetupFlag'])\n",
      'src/flag.spec.ts': `import assert from 'node:assert/strict'
import { it } from 'node:test'
import { readFlag } from './flag'

it('sees the setup flag', () => {
  assert.equal(readFlag(), 'ready')
})
`,
      'test.setup.ts': ";(globalThis as Record<string, unknown>)['hfSetupFlag'] = 'ready'\n",
    })

    assert.equal(
      run(fixture, { environments: [{ name: 'node', testMatch: ['src/**/*.spec.ts'], setupFiles: ['test.setup.ts'] }] }).success,
      true
    )
  })

  it('replaces a module a spec declares with jest.mock', () => {
    const fixture = createFixture({
      'src/dep.ts': "export const label = (): string => 'real'\nexport const untouched = (): string => 'kept'\n",
      'src/subject.ts': "import { label, untouched } from './dep'\nexport const describeIt = (): string => `${label()}/${untouched()}`\n",
      'src/subject.spec.ts': `import assert from 'node:assert/strict'
import { it } from 'node:test'
import { jest } from '@hyperfrontend/testing'
import { describeIt } from './subject'

jest.mock('./dep', () => {
  const actual = jest.requireActual('./dep')
  return { ...actual, label: () => 'mocked' }
})

it('sees the replacement and keeps the rest', () => {
  assert.equal(describeIt(), 'mocked/kept')
})
`,
    })

    assert.equal(run(fixture, { coverageInclude: ['src/subject.ts'] }).success, true)
  })

  it('replaces a built-in a spec declares with jest.mock', () => {
    const fixture = createFixture({
      'src/subject.ts': "import { basename } from 'node:path'\nexport const name = (): string => basename('/a/b')\n",
      'src/subject.spec.ts': `import assert from 'node:assert/strict'
import { it } from 'node:test'
import { jest } from '@hyperfrontend/testing'
import { name } from './subject'

jest.mock('node:path', () => ({ basename: () => 'mocked' }))

it('sees the replacement', () => {
  assert.equal(name(), 'mocked')
})
`,
    })

    assert.equal(run(fixture, { coverageInclude: ['src/subject.ts'] }).success, true)
  })

  it('applies a jest.mock a setup file declares to every spec in the project', () => {
    const fixture = createFixture({
      'src/dep.ts': "export const label = (): string => 'real'\n",
      'src/subject.ts': "import { label } from './dep'\nexport const describeIt = (): string => label()\n",
      'src/first.spec.ts': `import assert from 'node:assert/strict'
import { it } from 'node:test'
import { describeIt } from './subject'

it('sees the project-wide replacement', () => {
  assert.equal(describeIt(), 'mocked')
})
`,
      'src/second.spec.ts': `import assert from 'node:assert/strict'
import { it } from 'node:test'
import { describeIt } from './subject'

it('sees it too, without declaring anything', () => {
  assert.equal(describeIt(), 'mocked')
})
`,
      'test.setup.ts': `import { jest } from '@hyperfrontend/testing'

jest.mock('./src/dep', () => ({ label: () => 'mocked' }))
`,
    })

    assert.equal(
      run(fixture, {
        coverageInclude: ['src/subject.ts'],
        environments: [{ name: 'node', testMatch: ['src/**/*.spec.ts'], setupFiles: ['test.setup.ts'] }],
      }).success,
      true
    )
  })

  it('recognises a setup file when the project root is reached through a symbolic link', () => {
    const fixture = createFixture({
      'src/dep.ts': "export const label = (): string => 'real'\n",
      'src/subject.ts': "import { label } from './dep'\nexport const describeIt = (): string => label()\n",
      'src/subject.spec.ts': `import assert from 'node:assert/strict'
import { it } from 'node:test'
import { describeIt } from './subject'

it('sees the project-wide replacement', () => {
  assert.equal(describeIt(), 'mocked')
})
`,
      'test.setup.ts': `import { jest } from '@hyperfrontend/testing'

jest.mock('./src/dep', () => ({ label: () => 'mocked' }))
`,
    })
    const alias = createTempDir({ prefix: 'hf-runner-alias-' }).resolve('project')
    // why: a junction links a directory on Windows without the symlink privilege, and the type is ignored elsewhere.
    symlinkSync(fixture.projectRoot, alias, 'junction')

    assert.equal(
      run(
        { projectRoot: alias, coverageDir: join(alias, 'coverage') },
        {
          coverageInclude: ['src/subject.ts'],
          environments: [{ name: 'node', testMatch: ['src/**/*.spec.ts'], setupFiles: ['test.setup.ts'] }],
        }
      ).success,
      true
    )
  })

  it('lets a spec override a replacement its setup file declared', () => {
    const fixture = createFixture({
      'src/dep.ts': "export const label = (): string => 'real'\n",
      'src/subject.ts': "import { label } from './dep'\nexport const describeIt = (): string => label()\n",
      'src/subject.spec.ts': `import assert from 'node:assert/strict'
import { it } from 'node:test'
import { jest } from '@hyperfrontend/testing'
import { describeIt } from './subject'

jest.mock('./dep', () => ({ label: () => 'spec' }))

it('sees its own replacement rather than the project one', () => {
  assert.equal(describeIt(), 'spec')
})
`,
      'test.setup.ts': `import { jest } from '@hyperfrontend/testing'

jest.mock('./src/dep', () => ({ label: () => 'setup' }))
`,
    })

    assert.equal(
      run(fixture, {
        coverageInclude: ['src/subject.ts'],
        environments: [{ name: 'node', testMatch: ['src/**/*.spec.ts'], setupFiles: ['test.setup.ts'] }],
      }).success,
      true
    )
  })

  it('installs a DOM for an environment that asks for one', () => {
    const fixture = createFixture({
      'src/subject.ts': "export const tag = (): string => document.createElement('div').tagName\n",
      'src/subject.spec.ts': `import assert from 'node:assert/strict'
import { it } from 'node:test'
import { tag } from './subject'

it('reaches the document', () => {
  assert.equal(tag(), 'DIV')
})
`,
    })

    assert.equal(
      run(fixture, {
        coverageInclude: ['src/subject.ts'],
        environments: [{ name: 'browser', testMatch: ['src/**/*.spec.ts'], dom: true }],
      }).success,
      true
    )
  })

  it('hands a declared file limit to every spec file', () => {
    const fixture = createFixture({
      'src/double.ts': PASSING_SOURCE,
      'src/double.spec.ts': PASSING_SPEC.replace(
        'double(2), 4',
        "[double(2), process.env['HF_TEST_FILE_TIMEOUT_MS']], [4, '60000']"
      ).replace('assert.equal', 'assert.deepEqual'),
    })
    assert.equal(run(fixture, { fileTimeout: 60_000 }).success, true)
  })

  it('leaves the file limit variable as it found it when the project declares none', () => {
    const fixture = createFixture({
      'src/double.ts': PASSING_SOURCE,
      'src/double.spec.ts': PASSING_SPEC.replace(
        'double(2), 4',
        `[double(2), process.env['HF_TEST_FILE_TIMEOUT_MS']], [4, ${JSON.stringify(process.env['HF_TEST_FILE_TIMEOUT_MS'])}]`
      ).replace('assert.equal', 'assert.deepEqual'),
    })
    assert.equal(run(fixture).success, true)
  })

  it('ends a spec file that outlives the declared limit and reports the environment failed', () => {
    const fixture = createFixture({
      'src/double.ts': PASSING_SOURCE,
      'src/double.spec.ts': `${PASSING_SPEC}
it('keeps a timer the file never clears', () => {
  setInterval(() => {}, 1000)
})
`,
    })
    assert.match(run(fixture, { fileTimeout: 2000 }).failures.join('\n'), /environment "node" reported failures/)
  })

  it('refuses a file limit that is not a positive whole number before it runs anything', () => {
    const fixture = createFixture({ 'src/double.ts': PASSING_SOURCE, 'src/double.spec.ts': PASSING_SPEC })
    assert.throws(() => run(fixture, { fileTimeout: -1 }), /fileTimeout must be a positive whole number of milliseconds, received -1/)
  })

  it('names every test and spec file that passed above the share a project states', () => {
    const fixture = createFixture({ 'src/double.ts': PASSING_SOURCE, 'src/double.spec.ts': PASSING_SPEC })
    // why: a share this small is passed by whatever takes any time at all, so the outcome rests on no clock
    const { nearLimit } = run(fixture, { testTimeout: 20_000, fileTimeout: 60_000, nearLimitShare: 1e-9 })
    assert.deepEqual(
      nearLimit.map(({ file, test, limitMs }) => ({ file, test, limitMs })).sort((left, right) => left.limitMs - right.limitMs),
      [
        { file: 'src/double.spec.ts', test: 'doubles', limitMs: 20_000 },
        { file: 'src/double.spec.ts', test: null, limitMs: 60_000 },
      ]
    )
  })

  it('measures a test that states its own limit against that limit', () => {
    const fixture = createFixture({
      'src/double.ts': PASSING_SOURCE,
      'src/double.spec.ts': `import { expect, it } from '@hyperfrontend/testing'
import { double } from './double'

it('doubles', () => {
  expect(double(2)).toBe(4)
}, 45_000)
`,
    })
    assert.deepEqual(
      run(fixture, { nearLimitShare: 1e-9 }).nearLimit.map(({ test, limitMs }) => ({ test, limitMs })),
      [{ test: 'doubles', limitMs: 45_000 }]
    )
  })

  it('names the spec file of a test that a module it imports declares', () => {
    const fixture = createFixture({
      'src/double.ts': PASSING_SOURCE,
      'src/shared-suite.ts': `import { expect, it } from '@hyperfrontend/testing'
import { double } from './double'

export const declareSuite = (): void => {
  it('doubles', () => {
    expect(double(2)).toBe(4)
  })
}
`,
      'src/double.spec.ts': "import { declareSuite } from './shared-suite'\n\ndeclareSuite()\n",
    })
    assert.deepEqual(
      run(fixture, { nearLimitShare: 1e-9 }).nearLimit.map(({ file }) => file),
      ['src/double.spec.ts']
    )
  })

  it('leaves the output of a run that a spec starts with its own reporter as it is', () => {
    const fixture = createFixture({
      'src/double.ts': PASSING_SOURCE,
      'nested/inner.mjs': "import { it } from '@hyperfrontend/testing'\n\nit('runs inside', () => undefined, 45_000)\n",
      'src/double.spec.ts': `import { spawnSync } from 'node:child_process'
import { expect, it } from '@hyperfrontend/testing'
import { double } from './double'

it('doubles', () => {
  const { NODE_TEST_CONTEXT: _, ...env } = process.env
  const argv = ['--import', ${JSON.stringify(pathToFileURL(join(WORKSPACE_ROOT, 'libs/testing/src/hooks/index.ts')).href)}, '--test', '--test-reporter=tap', 'nested/inner.mjs']
  const { stdout } = spawnSync(process.execPath, argv, { encoding: 'utf8', env })
  expect({ four: double(2), ran: stdout.includes('runs inside'), marked: stdout.includes('hf:test') }).toEqual({ four: 4, ran: true, marked: false })
})
`,
    })
    assert.equal(run(fixture).success, true)
  })

  it('succeeds whatever passed above the share', () => {
    const fixture = createFixture({ 'src/double.ts': PASSING_SOURCE, 'src/double.spec.ts': PASSING_SPEC })
    assert.equal(run(fixture, { nearLimitShare: 1e-9 }).success, true)
  })

  it('refuses a share of a limit that is not above 0 and at most 1 before it runs anything', () => {
    const fixture = createFixture({ 'src/double.ts': PASSING_SOURCE, 'src/double.spec.ts': PASSING_SPEC })
    assert.throws(() => run(fixture, { nearLimitShare: 80 }), /nearLimitShare must be above 0 and at most 1, received 80/)
  })

  it('clears every mock before each test when the project sets clearMocks', () => {
    const fixture = createFixture({
      'src/subject.ts': 'export const noop = (): void => undefined\n',
      'src/subject.spec.ts': `import assert from 'node:assert/strict'
import { it } from 'node:test'
import { jest } from '@hyperfrontend/testing'
import { noop } from './subject'

const mock = jest.fn(noop)

it('calls the mock', () => {
  mock()
  assert.equal(mock.mock.calls.length, 1)
})

it('starts the next test with no recorded calls', () => {
  assert.equal(mock.mock.calls.length, 0)
})
`,
    })

    assert.equal(run(fixture, { coverageInclude: ['src/subject.ts'], clearMocks: true }).success, true)
  })
})
