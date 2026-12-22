import type { ProjectRecord } from '../model'
import { describe, expect, it } from '@hyperfrontend/testing'
import {
  aliasChanged,
  changedInput,
  configurationKind,
  dependentTask,
  fallback,
  globalConfig,
  installChanged,
  isGlobalConfig,
  reached,
  sameAliases,
  sameInstalls,
  sameRequests,
  skipped,
  unattributedInstall,
} from './rules'

const lib: ProjectRecord = {
  name: 'lib-a',
  root: 'libs/a',
  type: 'lib',
  tags: [],
  implicitDependencies: [],
  files: [],
  manifest: null,
  configuration: null,
}
const root: ProjectRecord = { ...lib, name: 'root', root: '.' }

describe('isGlobalConfig', () => {
  it('names the four files whose change invalidates everything', () => {
    expect(
      ['hf.json', 'package.json', 'package-lock.json', 'tsconfig.base.json', 'libs/a/package.json', 'lint.base.config.ts'].map(
        isGlobalConfig
      )
    ).toEqual([true, true, true, true, false, false])
  })
})

describe('configurationKind', () => {
  it.each([
    ['libs/a/package.json', lib, 'manifest'],
    ['libs/a/project.json', lib, 'configuration'],
    ['libs/a/tsconfig.spec.json', lib, 'configuration'],
    ['libs/a/test.config.ts', lib, 'configuration'],
    ['libs/a/lint.config.ts', lib, 'configuration'],
    ['libs/a/src/index.ts', lib, null],
    ['libs/a/src/package.json', lib, null],
    ['project.json', root, 'configuration'],
    ['docs/guide.md', root, null],
  ])('classifies %s', (path, project, kind) => {
    expect(configurationKind(path, project)).toBe(kind)
  })
})

describe('the reasons of a change to the path aliases', () => {
  it('name the alias, the file read and its import for a task selected', () => {
    expect(aliasChanged('tsconfig.base.json', 'lib-a:test', '@fixture/b/csv', 'libs/a/src/x.ts', '@fixture/b/csv')).toEqual({
      rule: 'alias-changed',
      file: 'tsconfig.base.json',
      path: ['file:libs/a/src/x.ts'],
      message: 'tsconfig.base.json changed the alias @fixture/b/csv; lib-a:test reads libs/a/src/x.ts, which imports @fixture/b/csv',
    })
  })

  it('name the file for a task left out', () => {
    expect(sameAliases('tsconfig.base.json', 'lib-a:test')).toEqual({
      rule: 'same-aliases',
      file: 'tsconfig.base.json',
      path: [],
      message: 'tsconfig.base.json changed only in its path aliases, and no file lib-a:test reads imports through one that differs',
    })
  })
})

describe('the reasons of a change to what the lock file installs', () => {
  it('name the package, the file read and its import for a task reading the file', () => {
    const load = { name: '@types/dom', loader: 'libs/a/src/x.ts', written: 'dom/parse', declared: false, users: null }
    expect(installChanged('package-lock.json', 'lib-a:test', load)).toEqual({
      rule: 'install-changed',
      file: 'package-lock.json',
      path: ['file:libs/a/src/x.ts'],
      message: 'package-lock.json installs @types/dom differently; lib-a:test reads libs/a/src/x.ts, which imports dom/parse',
    })
  })

  it('name the project used and the manifest key for a task using the project that declares the package', () => {
    const load = { name: 'dom', loader: 'libs/b/package.json', written: 'dependencies.dom', declared: true, users: 'lib-b' }
    expect(installChanged('package-lock.json', 'lib-a:test', load).message).toBe(
      'package-lock.json installs dom differently; lib-a:test uses lib-b, where libs/b/package.json declares dependencies.dom'
    )
  })

  it('name the package no file answers for, and why, for every task', () => {
    expect(unattributedInstall('package-lock.json', 'lib-a:test', 'compiler', 'compiler ships a command any task may run')).toEqual({
      rule: 'global-config',
      file: 'package-lock.json',
      path: [],
      message: 'package-lock.json installs compiler differently, and compiler ships a command any task may run; lib-a:test runs',
    })
  })

  it('name the lock file for a task left out', () => {
    expect(sameInstalls('package-lock.json', 'lib-a:test')).toEqual({
      rule: 'same-installs',
      file: 'package-lock.json',
      path: [],
      message: 'package-lock.json changed, but installs the same packages for every file lib-a:test reads and every project it uses',
    })
  })

  it('name the manifest for a task it leaves out', () => {
    expect(sameRequests('package.json', 'lib-a:test')).toEqual({
      rule: 'same-installs',
      file: 'package.json',
      path: [],
      message: 'package.json changed only in the packages it asks for, which the lock file answers; lib-a:test does not read it',
    })
  })
})

describe('the reason constructors', () => {
  it('write one sentence each with the rule, the file and the path', () => {
    expect([
      globalConfig('hf.json', 'lib-a:build'),
      changedInput('libs/a/src/x.ts', 'lib-a:build', 'production file of lib-a'),
      reached('cycle', 'libs/b/src/x.ts', 'lib-a:build', ['file:a', 'file:b'], 'lib-b is in a cycle'),
      dependentTask('e2e-a:e2e', 'lib-a:build'),
      skipped('unreachable', 'libs/b/src/x.ts', 'lib-a:build', 'lib-a does not depend on lib-b'),
      fallback('parse-failure', 'libs/b/src/x.ts', ['file:x', 'project:lib-b'], 'libs/b/src/x.ts does not parse'),
    ]).toEqual([
      { rule: 'global-config', file: 'hf.json', path: [], message: 'hf.json changed, which invalidates every task; lib-a:build runs' },
      {
        rule: 'changed-input',
        file: 'libs/a/src/x.ts',
        path: [],
        message: 'libs/a/src/x.ts is an input of lib-a:build (production file of lib-a)',
      },
      {
        rule: 'cycle',
        file: 'libs/b/src/x.ts',
        path: ['file:a', 'file:b'],
        message: 'libs/b/src/x.ts reaches lib-a:build: lib-b is in a cycle',
      },
      { rule: 'dependent-task', file: null, path: ['task:lib-a:build'], message: 'e2e-a:e2e runs after lib-a:build, which is selected' },
      {
        rule: 'unreachable',
        file: 'libs/b/src/x.ts',
        path: [],
        message: 'libs/b/src/x.ts does not reach lib-a:build: lib-a does not depend on lib-b',
      },
      { rule: 'parse-failure', file: 'libs/b/src/x.ts', path: ['file:x', 'project:lib-b'], message: 'libs/b/src/x.ts does not parse' },
    ])
  })
})
