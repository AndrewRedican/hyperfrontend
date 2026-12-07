import { chmodSync, existsSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from '@hyperfrontend/testing'
import { useTempDir } from '@hyperfrontend/testing/fs'
import { formatRun, libraryUnderTest, missingDom, packPackage, testingAliases } from './executor'

describe('formatRun', () => {
  it.each([
    ['cjs', ['src/cjs.spec.ts'], false],
    ['esm', ['src/esm.spec.ts'], false],
    ['browser', ['src/iife.spec.ts', 'src/umd.spec.ts'], true],
  ] as const)('runs the conventional specs of the built-in format %s', (format, candidates, dom) => {
    expect(formatRun(format, 'linux')).toEqual({ name: format, candidates, dom, timeoutMs: 30_000, serial: false })
  })

  it('knows no built-in format by another name', () => {
    expect(formatRun('nx' as 'cjs', 'linux')).toBe(undefined)
  })

  it('runs the suite a project declares with the defaults it leaves unset', () => {
    expect(formatRun({ name: 'cli', specs: ['src/cli.spec.ts'] }, 'linux')).toEqual({
      name: 'cli',
      candidates: ['src/cli.spec.ts'],
      dom: false,
      timeoutMs: 30_000,
      serial: false,
    })
  })

  it('takes the timeout and the DOM preload a declared suite asks for', () => {
    expect(formatRun({ name: 'slow', specs: ['src/slow.spec.ts'], timeoutMs: 900_000, dom: true }, 'linux')).toEqual(
      expect.objectContaining({ dom: true, timeoutMs: 900_000 })
    )
  })

  it.each([
    ['win32', true],
    ['linux', false],
  ])('runs a suite declared serial on win32 one at a time on %s: %s', (platform, serial) => {
    expect(formatRun({ name: 'nx', specs: ['src/nx.spec.ts'], serialOn: ['win32'] }, platform)?.serial).toBe(serial)
  })
})

describe('libraryUnderTest', () => {
  const projects = {
    docs: { root: 'docs' },
    alpha: { root: 'libs/alpha', targets: { build: {} } },
    beta: { root: 'libs/beta', targets: { build: {} } },
  }

  it('answers the first implicit dependency that builds', () => {
    expect(libraryUnderTest(projects, { root: 'e2e/alpha', implicitDependencies: ['docs', 'alpha', 'beta'] })).toBe(projects.alpha)
  })

  it.each([
    ['depends on nothing', { root: 'e2e/none' }],
    ['depends on no project that builds', { root: 'e2e/docs', implicitDependencies: ['docs'] }],
    ['depends on a project the workspace does not have', { root: 'e2e/gone', implicitDependencies: ['gone'] }],
  ])('answers nothing for a project that %s', (_, project) => {
    expect(libraryUnderTest(projects, project)).toBe(undefined)
  })
})

describe('packPackage', () => {
  // note: the prefix holds a space, as a workspace under a home directory such as `C:\Users\Jane Doe` does
  const workspace = useTempDir({
    prefix: 'e2e pack-',
    tree: {
      'dist/libs/time/package.json': { name: '@fixture/time', version: '1.2.0', main: 'index.js' },
      'dist/libs/time/index.js': 'module.exports = 1\n',
    },
  })

  it('writes the tarball into tmp/e2e-packs of the workspace and answers its path', () => {
    const tarball = packPackage(join(workspace.path, 'dist', 'libs', 'time'), workspace.path)
    expect({ tarball, written: existsSync(tarball) }).toEqual({
      tarball: join(workspace.path, 'tmp', 'e2e-packs', 'fixture-time-1.2.0.tgz'),
      written: true,
    })
  })

  it('writes nothing into the built package, not even while it packs', () => {
    const built = join(workspace.path, 'dist', 'libs', 'time')
    // how: a directory that cannot be written refuses a tarball made inside it, which is how a tarball that only passes through would show
    chmodSync(built, 0o555)
    try {
      packPackage(built, workspace.path)
    } finally {
      chmodSync(built, 0o755)
    }
    expect(readdirSync(built).sort()).toEqual(['index.js', 'package.json'])
  })

  it('refuses a directory that holds no package', () => {
    expect(() => packPackage(join(workspace.path, 'dist', 'libs'), workspace.path)).toThrow()
  })
})

describe('testingAliases', () => {
  const workspace = useTempDir({
    prefix: 'e2e-aliases-',
    tree: {
      'source/tsconfig.base.json': {
        compilerOptions: {
          paths: {
            '@hyperfrontend/testing': ['libs/testing/src/index.ts'],
            '@hyperfrontend/testing/hooks': ['libs/testing/src/hooks/index.ts'],
            '@hyperfrontend/testing-extras': ['libs/extras/src/index.ts'],
            '@fixture/alpha': ['libs/alpha/src/index.ts'],
          },
        },
      },
      'installed/keep.txt': '',
    },
  })

  it('keeps the aliases of the test runtime and drops every other', () => {
    expect(testingAliases(join(workspace.path, 'source'))).toEqual({
      '@hyperfrontend/testing': ['libs/testing/src/index.ts'],
      '@hyperfrontend/testing/hooks': ['libs/testing/src/hooks/index.ts'],
    })
  })

  it('answers none in a workspace that declares no aliases', () => {
    expect(testingAliases(join(workspace.path, 'installed'))).toEqual({})
  })
})

describe('missingDom', () => {
  it('says nothing in a workspace that resolves the DOM package', () => {
    expect(missingDom('/repo', () => '/repo/node_modules/jsdom/lib/api.js')).toBeNull()
  })

  it('names the command that installs the DOM package where the workspace has none', () => {
    expect(missingDom('/repo', () => null)).toBe(
      'The browser suites preload a DOM, which needs jsdom beside @hyperfrontend/testing: npm install --save-dev jsdom'
    )
  })

  it('looks the package up from the workspace root', () => {
    const asked: string[][] = []
    missingDom('/repo', (root, specifier) => {
      asked.push([root, specifier])
      return null
    })
    expect(asked).toEqual([['/repo', 'jsdom']])
  })
})
