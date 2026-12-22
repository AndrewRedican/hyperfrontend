import type { WorkspaceGraph } from '../build'
import type { LockFile } from '../lockfile'
import type { PackageManifest } from '../model'
import type { AffectedSet, ChangeSet, ChangeStatus } from '../selection'
import { stringify } from '@hyperfrontend/immutable-api-utils/built-in-copy/json'
import { fromEntries } from '@hyperfrontend/immutable-api-utils/built-in-copy/object'
import { describe, expect, it } from '@hyperfrontend/testing'
import { createInstallWorkspace, INSTALL_LOCK, INSTALL_MANIFEST } from '../__test-utils__/install-workspace'
import { workspaceGraph } from '../build'
import { selectAffected } from './select'

/** The targets of the install workspace. */
const TARGETS = ['build', 'test', 'lint', 'pack', 'notes', 'audit', 'exec', 'docs']

/** Every task of the install workspace, by target. */
const EVERY_TASK = {
  build: ['lib-page:build', 'lib-plain:build', 'lib-text:build', 'lib-view:build'],
  test: ['lib-core:test', 'lib-kit:test', 'lib-page:test', 'lib-plain:test', 'lib-text:test', 'lib-view:test', 'site:test'],
  lint: ['lib-view:lint'],
  pack: ['lib-plain:pack'],
  notes: ['lib-plain:notes', 'lib-view:notes'],
  audit: ['lib-text:audit'],
  exec: ['lib-plain:exec'],
  docs: ['root:docs'],
}

/** No task but the one naming the lock file among its inputs. */
const ONLY_THE_AUDIT = { build: [], test: [], lint: [], pack: [], notes: [], audit: ['lib-text:audit'], exec: [], docs: [] }

/** What a root manifest that asks for other packages selects: the tasks of the root project and the task naming the manifest among its inputs. */
const ONLY_ITS_READERS = { build: [], test: [], lint: ['lib-view:lint'], pack: [], notes: [], audit: [], exec: [], docs: ['root:docs'] }

/** What a different install of `dom`, a package that runs, selects: the library loading it, whatever uses that library, and the audit. */
const USERS_OF_THE_VIEW = {
  build: ['lib-page:build', 'lib-text:build', 'lib-view:build'],
  test: ['lib-page:test', 'lib-text:test', 'lib-view:test'],
  lint: ['lib-view:lint'],
  pack: [],
  notes: ['lib-view:notes'],
  audit: ['lib-text:audit'],
  exec: [],
  docs: [],
}

/** The root manifest as it stood before it asked for another `dom`. */
const ASKED_FOR_ANOTHER: PackageManifest = { ...INSTALL_MANIFEST, devDependencies: { ...INSTALL_MANIFEST.devDependencies, dom: '1.0.0' } }

const { 'node_modules/parser': parser, ...others } = INSTALL_LOCK.packages

/** The lock file as it stood while `parser` sat below `dom`, the package depending on it, and not at the top level. */
const NESTED: LockFile = { ...INSTALL_LOCK, packages: { ...others, 'node_modules/dom/node_modules/parser': parser } }

const graph = workspaceGraph(createInstallWorkspace())

/**
 * The lock file as it stood before one of its top-level packages was bumped.
 *
 * @param name - The package
 * @returns The lock file with another version of the package
 */
function before(name: string): LockFile {
  const packages: Record<string, object> = INSTALL_LOCK.packages
  const path = `node_modules/${name}`
  return { ...INSTALL_LOCK, packages: { ...packages, [path]: { ...packages[path], version: '0.0.1' } } }
}

/** What a change set holds and what the base held. */
interface Change {
  /** The lock file at the base, when the lock file changed and its base content is given. */
  readonly previousLock?: LockFile
  /** The root manifest at the base, when the manifest changed and its base content is given. */
  readonly previousManifest?: PackageManifest
  /** The changed files, the lock file alone by default. */
  readonly paths?: readonly string[]
  /** What happened to them. */
  readonly status?: ChangeStatus
  /** The graph at the head. */
  readonly of?: WorkspaceGraph
}

/**
 * The decisions a change to the lock file or the root manifest comes to.
 *
 * @param change - The changed files and what the base held
 * @returns The affected set of each target
 */
function decided(change: Change): Map<string, AffectedSet> {
  const { paths = ['package-lock.json'], status = 'modified', of = graph, previousLock, previousManifest } = change
  const changes: ChangeSet = { base: 'base', head: null, changes: paths.map((path) => ({ status, path, previousPath: null })) }
  return selectAffected({ graph: of, changes, targets: TARGETS, previousLock, previousManifest })
}

/**
 * The tasks selected, by target.
 *
 * @param sets - The affected set of each target
 * @returns The selected task ids of each target
 */
function selected(sets: Map<string, AffectedSet>): Record<string, string[]> {
  return fromEntries(TARGETS.map((target) => [target, (sets.get(target) as AffectedSet).selected.map((decision) => decision.task)]))
}

/**
 * The rules one task's decision rests on.
 *
 * @param sets - The affected set of each target
 * @param task - The task id
 * @returns The reasons of the selected or skipped decision
 */
function reasonsOf(sets: Map<string, AffectedSet>, task: string): unknown {
  const set = sets.get(task.slice(task.indexOf(':') + 1)) as AffectedSet
  return [...set.selected, ...set.skipped].find((decision) => decision.task === task)?.reasons
}

describe('a changed lock file judged package by package', () => {
  it('selects, for a types package, the tasks reading a file that imports what it describes and those of a project declaring it', () => {
    expect(selected(decided({ previousLock: before('@types/dom') }))).toEqual({
      build: ['lib-page:build', 'lib-view:build'],
      test: ['lib-page:test', 'lib-view:test', 'site:test'],
      lint: ['lib-view:lint'],
      pack: [],
      notes: ['lib-view:notes'],
      audit: ['lib-text:audit'],
      exec: [],
      docs: [],
    })
  })

  it('names the package, the file read and its import', () => {
    expect(reasonsOf(decided({ previousLock: before('@types/dom') }), 'lib-page:test')).toEqual([
      {
        rule: 'install-changed',
        file: 'package-lock.json',
        path: ['file:libs/view/src/index.ts'],
        message: 'package-lock.json installs @types/dom differently; lib-page:test reads libs/view/src/index.ts, which imports dom',
      },
    ])
  })

  it('selects every task of a project whose manifest declares the package, naming the manifest key', () => {
    expect(reasonsOf(decided({ previousLock: before('@types/dom') }), 'lib-view:notes')).toEqual([
      {
        rule: 'install-changed',
        file: 'package-lock.json',
        path: ['file:libs/view/package.json'],
        message:
          'package-lock.json installs @types/dom differently; lib-view:notes reads libs/view/package.json, which declares peerDependencies.dom',
      },
    ])
  })

  it('skips a task that reads no such file, naming the lock file', () => {
    expect(reasonsOf(decided({ previousLock: before('@types/dom') }), 'lib-text:test')).toEqual([
      {
        rule: 'same-installs',
        file: 'package-lock.json',
        path: [],
        message: 'package-lock.json changed, but installs the same packages for every file lib-text:test reads and every project it uses',
      },
    ])
  })

  it('selects, for a package that runs, every task using a project that loads it, and none of a project that installs it for itself', () => {
    expect(selected(decided({ previousLock: before('dom') }))).toEqual(USERS_OF_THE_VIEW)
  })

  it('names the project used and the file loading the package', () => {
    expect(reasonsOf(decided({ previousLock: before('dom') }), 'lib-text:test')).toEqual([
      {
        rule: 'install-changed',
        file: 'package-lock.json',
        path: ['file:libs/view/package.json'],
        message:
          'package-lock.json installs dom differently; lib-text:test uses lib-view, where libs/view/package.json declares peerDependencies.dom',
      },
    ])
  })

  it('selects the same tasks when a package the loaded one depends on is bumped', () => {
    expect(selected(decided({ previousLock: before('parser') }))).toEqual(USERS_OF_THE_VIEW)
  })

  it('selects the tasks running a tool whose implementation reaches the project loading the package', () => {
    expect(selected(decided({ previousLock: before('codec') }))).toEqual({
      build: EVERY_TASK.build,
      test: ['lib-core:test', 'lib-kit:test'],
      lint: [],
      pack: [],
      notes: [],
      audit: ['lib-text:audit'],
      exec: [],
      docs: [],
    })
  })

  it('selects the tasks running a tool of the project loading the package, and those naming the project as an input', () => {
    expect(selected(decided({ previousLock: before('bundler') }))).toEqual({
      build: EVERY_TASK.build,
      test: ['lib-kit:test'],
      lint: [],
      pack: ['lib-plain:pack'],
      notes: [],
      audit: ['lib-text:audit'],
      exec: [],
      docs: [],
    })
  })

  it('names the project a task names as an input', () => {
    expect(reasonsOf(decided({ previousLock: before('bundler') }), 'lib-plain:pack')).toEqual([
      {
        rule: 'install-changed',
        file: 'package-lock.json',
        path: ['file:libs/kit/package.json'],
        message:
          'package-lock.json installs bundler differently; lib-plain:pack uses lib-kit, where libs/kit/package.json declares dependencies.bundler',
      },
    ])
  })

  it('still selects a task naming the lock file among its inputs', () => {
    expect(reasonsOf(decided({ previousLock: before('stray') }), 'lib-text:audit')).toEqual([
      expect.objectContaining({ rule: 'changed-input', file: 'package-lock.json' }),
    ])
  })

  it.each([
    ['a package nothing declares and nothing imports is bumped', before('stray')],
    ['such a package ships a command', before('shim')],
    ['the lock file installs the same packages', INSTALL_LOCK],
    ['a package only moved from below the one depending on it to the top level', NESTED],
  ])('selects no other task when %s', (_title, previousLock) => {
    expect(selected(decided({ previousLock }))).toEqual(ONLY_THE_AUDIT)
  })
})

describe('a changed lock file that selects everything', () => {
  it.each([
    ['its content at the base is not given', {}],
    ['it was added', { previousLock: before('dom'), status: 'added' }],
    [
      'it does not parse at the head',
      { previousLock: before('dom'), of: workspaceGraph(createInstallWorkspace({ 'package-lock.json': `${stringify(INSTALL_LOCK)} {` })) },
    ],
    ['its format differs from the one at the base', { previousLock: { ...before('dom'), lockfileVersion: 2 } }],
    ['the one at the base lists no packages', { previousLock: { lockfileVersion: 3 } }],
    ['a package installed differently ships a command', { previousLock: before('compiler') }],
    ['a package installed differently is one a target runs', { previousLock: before('runner') }],
    ['a package installed differently is declared and imported nowhere', { previousLock: before('helper') }],
  ] as const)('does so when %s', (_title, change) => {
    expect(selected(decided(change))).toEqual(EVERY_TASK)
  })

  it('gives the global rule as the reason when it is not judged', () => {
    expect(reasonsOf(decided({}), 'lib-core:test')).toEqual([
      {
        rule: 'global-config',
        file: 'package-lock.json',
        path: [],
        message: 'package-lock.json changed, which invalidates every task; lib-core:test runs',
      },
    ])
  })

  it('names the package no file answers for, and why', () => {
    expect(reasonsOf(decided({ previousLock: before('compiler') }), 'lib-core:test')).toEqual([
      {
        rule: 'global-config',
        file: 'package-lock.json',
        path: [],
        message: 'package-lock.json installs compiler differently, and compiler ships a command any task may run; lib-core:test runs',
      },
    ])
  })
})

describe('a changed root manifest judged by what it asks for', () => {
  const requests = { paths: ['package.json'], previousManifest: ASKED_FOR_ANOTHER }

  it('selects the tasks of the root project and those naming the manifest as an input, where only the packages asked for differ', () => {
    expect(selected(decided(requests))).toEqual(ONLY_ITS_READERS)
  })

  it('selects the same tasks where only the overrides differ', () => {
    const overridden = { ...INSTALL_MANIFEST, overrides: { parser: '8.0.0' } }
    expect(selected(decided({ ...requests, previousManifest: overridden }))).toEqual(ONLY_ITS_READERS)
  })

  it('skips a task that depends on the root project, naming the manifest', () => {
    expect(reasonsOf(decided(requests), 'lib-text:test')).toEqual([
      {
        rule: 'same-installs',
        file: 'package.json',
        path: [],
        message: 'package.json changed only in the packages it asks for, which the lock file answers; lib-text:test does not read it',
      },
    ])
  })

  it('selects the tasks of the root project as those of any project whose manifest changed', () => {
    expect(reasonsOf(decided(requests), 'root:docs')).toEqual([
      expect.objectContaining({ rule: 'dependency-manifest', file: 'package.json' }),
    ])
  })

  it('selects with it what the lock file selects when both changed', () => {
    const both = decided({ ...requests, paths: ['package-lock.json', 'package.json'], previousLock: before('dom') })
    expect(selected(both)).toEqual({ ...USERS_OF_THE_VIEW, docs: ['root:docs'] })
  })

  it.each([
    ['its content at the base is not given', { paths: ['package.json'] }],
    ['another field differs', { ...requests, previousManifest: { ...ASKED_FOR_ANOTHER, engines: { node: '>=20' } } }],
    ['it was added', { ...requests, status: 'added' }],
    ['it does not parse at the head', { ...requests, of: workspaceGraph(createInstallWorkspace({ 'package.json': '{' })) }],
  ] as const)('selects everything when %s', (_title, change) => {
    expect(selected(decided(change))).toEqual(EVERY_TASK)
  })
})
