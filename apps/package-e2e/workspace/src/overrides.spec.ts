/**
 * Consumer E2E tests for source overrides: a workspace that installs a package, and whose clone takes that package from
 * the sources of a second repository checked out beside it.
 *
 * The packed tarball is installed into a consumer that is made a workspace with one library. The library depends on a
 * package the consumer has installed, and a second repository beside it holds that package's sources, which export one
 * name more than the installed build. The clone's local file overrides the package, so the type check and the tests
 * read the sources, the build reads the install, and nothing is overridden where `CI` is set.
 */

import type { ConsumerRun } from '@hyperfrontend/testing/consumer'
import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { join, posix, relative, sep } from 'node:path'
import { after, before } from 'node:test'
import { describe, expect, it } from '@hyperfrontend/testing'
import { usePackedConsumer } from '@hyperfrontend/testing/consumer'
import { createTempDir } from '@hyperfrontend/testing/fs'

/** The compiler options of the consumer's library. */
const COMPILER_OPTIONS = {
  strict: true,
  target: 'ES2022',
  module: 'ESNext',
  moduleResolution: 'bundler',
  declaration: true,
  types: ['node'],
}

/** The spec of the library: it passes on the sources alone, which export a name the installed build does not have. */
const SPEC = [
  "import { describe, expect, it } from '@hyperfrontend/testing'",
  "import { added } from '@upstream/data'",
  "import { where } from './index'",
  '',
  "describe('where', () => {",
  "  it('names the sources', () => {",
  "    expect([where(), added]).toEqual(['the sources', 'added in the sources'])",
  '  })',
  '})',
  '',
].join('\n')

/** The workspace written into the consumer. */
const WORKSPACE = {
  '.gitignore': 'node_modules\n.hf\nhf.local.json\n',
  'hf.json': { targetDefaults: { '@hyperfrontend/workspace:build': { options: { outputPath: 'out/{projectRoot}' } } } },
  'tsconfig.base.json': { compilerOptions: { baseUrl: '.', paths: { '@product/app': ['packages/app/src/index.ts'] } } },
  'packages/app/project.json': {
    name: 'app',
    projectType: 'library',
    targets: {
      typecheck: { executor: '@hyperfrontend/workspace:typecheck' },
      test: { executor: '@hyperfrontend/workspace:test' },
      build: { executor: '@hyperfrontend/workspace:build', options: { esm: {} } },
    },
  },
  'packages/app/package.json': {
    name: '@product/app',
    version: '1.0.0',
    license: 'MIT',
    dependencies: { '@upstream/data': '1.0.0' },
    exports: { '.': './src/index.js', './package.json': './package.json' },
  },
  'packages/app/README.md': '# @product/app\n',
  'packages/app/tsconfig.json': { extends: '../../tsconfig.base.json', compilerOptions: COMPILER_OPTIONS },
  'packages/app/tsconfig.lib.json': { extends: './tsconfig.json', include: ['src/**/*.ts'], exclude: ['src/**/*.spec.ts'] },
  'packages/app/tsconfig.spec.json': { extends: './tsconfig.json', compilerOptions: { noEmit: true }, include: ['src/**/*.ts'] },
  'packages/app/test.config.ts': [
    "import type { TestConfig } from '@hyperfrontend/testing/runner'",
    '',
    "const config: TestConfig = { environments: [{ name: 'node', testMatch: ['src/**/*.spec.ts'] }], coverageInclude: ['src/**/*.ts'] }",
    '',
    'export default config',
    '',
  ].join('\n'),
  'packages/app/src/index.ts': "import { origin } from '@upstream/data'\n\nexport const where = (): string => origin\n",
  'packages/app/src/index.spec.ts': SPEC,
}

/** The package as the consumer has it installed: the build of a release before the sources gained a name. */
const INSTALLED = {
  'node_modules/@upstream/data/package.json': {
    name: '@upstream/data',
    version: '1.0.0',
    type: 'module',
    exports: { '.': { types: './index.d.ts', default: './index.js' } },
  },
  'node_modules/@upstream/data/index.js': "export const origin = 'the install'\n",
  'node_modules/@upstream/data/index.d.ts': 'export declare const origin: string\n',
}

/** The repository checked out beside the consumer: the package's sources, which import a neighbour through an alias and a sibling without its extension. */
const upstream = createTempDir({
  prefix: 'hf-overrides-upstream-',
  tree: {
    'hf.json': '{}',
    'tsconfig.base.json': JSON.stringify({
      compilerOptions: { paths: { '@upstream/data': ['libs/data/src/index.ts'], '@upstream/text': ['libs/text/src/index.ts'] } },
    }),
    'libs/data/package.json': JSON.stringify({ name: '@upstream/data', version: '1.1.0' }),
    'libs/data/src/index.ts': [
      "import { lower } from '@upstream/text'",
      "import { suffix } from './suffix'",
      '',
      "export const origin: string = `${lower('THE')} ${suffix}`",
      "export const added: string = 'added in the sources'",
      '',
    ].join('\n'),
    'libs/data/src/suffix.ts': "export const suffix: string = 'sources'\n",
    'libs/text/src/index.ts': 'export const lower = (text: string): string => text.toLowerCase()\n',
  },
})

const consumer = usePackedConsumer({
  tarball: process.env['HF_E2E_TARBALL'],
  peers: ['typescript@5.7.3', '@types/node@25.3.3', '@hyperfrontend/testing@0.5.1'],
})

/** A clone that works on its own machine, and the same clone in continuous integration. */
const LOCAL = { CI: '' }
const IN_CI = { CI: 'true' }

before(() => {
  consumer.writeTree({ ...WORKSPACE, ...INSTALLED })
  execFileSync('git', ['init', '-q'], { cwd: consumer.path })
  // why: the directory is written as the local file documents it, relative to the workspace root and with forward slashes on every platform
  const directory = relative(consumer.path, join(upstream.path, 'libs', 'data'))
    .split(sep)
    .join(posix.sep)
  consumer.write('hf.local.json', { sourceOverrides: { '@upstream/data': directory } })
})

after(() => {
  upstream.remove()
})

/**
 * Runs the installed executable in the consumer.
 *
 * @param args - The arguments after `hf`
 * @param env - What the run's environment says about continuous integration
 * @returns What the run reported
 */
function hf(args: readonly string[], env: NodeJS.ProcessEnv): ConsumerRun {
  return consumer.node([join(consumer.path, 'node_modules', '@hyperfrontend', 'workspace', 'bin', 'hf.mjs'), ...args], { env })
}

/**
 * How often a run said that the local file was left unread.
 *
 * @param run - What the run reported
 * @returns The number of lines that say so, on either stream
 */
function ignoredNotes(run: ConsumerRun): number {
  return `${run.stdout}\n${run.stderr}`
    .split(/\r?\n/)
    .filter((line) => line === 'hf.local.json: source overrides are ignored, because CI is set').length
}

describe('a clone that overrides a package with the sources of a repository beside it', () => {
  it('type checks a library against those sources, a name the installed build lacks included', () => {
    expect(hf(['run', 'app:typecheck'], LOCAL)).toEqual(expect.objectContaining({ status: 0 }))
  })

  it('runs the suites of the library on those sources, with the aliases and the relative imports of their own repository', () => {
    expect(hf(['run', 'app:test'], LOCAL)).toEqual(
      expect.objectContaining({ status: 0, stdout: expect.stringContaining('names the sources') })
    )
  })

  it('builds the library from the installed package all the same', () => {
    const run = hf(['run', 'app:build'], LOCAL)
    const built = consumer
      .listFiles('out/packages/app')
      .filter((file) => file.endsWith('.js') || file.endsWith('.mjs'))
      .map((file) => readFileSync(join(consumer.path, 'out', 'packages', 'app', file), 'utf8'))
      .join('\n')
    expect({ status: run.status, sources: built.includes('sources'), built: built.includes('where') }).toEqual({
      status: 0,
      sources: false,
      built: true,
    })
  })
})

describe('the same clone in continuous integration', () => {
  it('type checks against the installed package, which lacks the name', () => {
    const run = hf(['run', 'app:typecheck'], IN_CI)
    expect({ status: run.status, reported: run.stdout.includes('TS2305') }).toEqual({ status: 1, reported: true })
  })

  it('runs the suites on the installed package, which fails the spec written against the sources', () => {
    expect(hf(['run', 'app:test'], IN_CI).status).toBe(1)
  })

  it('says once for the whole run that the local file was left unread', () => {
    expect(ignoredNotes(hf(['run-many', '-t', 'typecheck', '-p', 'app', '--stream'], IN_CI))).toBe(1)
  })
})

describe('a local file with a problem', () => {
  it('stops every command and names the problem', () => {
    consumer.write('hf.local.json', { sourceOverrides: { '@upstream/data': join(upstream.path, 'libs', 'text') } })
    const run = hf(['show', 'projects'], LOCAL)
    expect({ status: run.status, stderr: run.stderr }).toEqual({
      status: 1,
      stderr: expect.stringContaining('hf.local.json: sourceOverrides names'),
    })
  })
})
