import type { LockEntry, LockFile } from '../lockfile'
import type { Install, InstallRecords } from './installs'
import { describe, expect, it } from '@hyperfrontend/testing'
import { createInstallWorkspace, INSTALL_LOCK, INSTALL_MANIFEST } from '../__test-utils__/install-workspace'
import { workspaceGraph } from '../build'
import { attributeInstalls, installedDifferently, sameBesidesRequests } from './installs'

/** The entries of a lock file under test, by path. */
type Entries = Readonly<Record<string, LockEntry>>

const { 'node_modules/parser': parser, ...others } = INSTALL_LOCK.packages

/** The lock file as it stood while `parser` sat below `dom`, the package depending on it, and not at the top level. */
const NESTED: LockFile = { ...INSTALL_LOCK, packages: { ...others, 'node_modules/dom/node_modules/parser': parser } }

/** Two packages that depend on each other, and one that depends on neither. */
const CIRCLE: Entries = {
  'node_modules/left': { version: '1.0.0', dependencies: { right: '*' } },
  'node_modules/right': { version: '1.0.0', peerDependencies: { left: '*' } },
  'node_modules/apart': { version: '1.0.0', optionalDependencies: { absent: '*' } },
}

/** A package that holds its own copy of `shared`, beside one that takes the copy at the top level. */
const COPIES: Entries = {
  'node_modules/keeper': { version: '1.0.0', dependencies: { shared: '^1.0.0' } },
  'node_modules/keeper/node_modules/shared': { version: '1.0.0' },
  'node_modules/taker': { version: '1.0.0', optionalDependencies: { shared: '^2.0.0' } },
  'node_modules/shared': { version: '2.0.0' },
}

/** A link to a directory the lock file lists, which depends on a package, and a link to one it does not list. */
const LINKS: Entries = {
  'node_modules/@fixture/cli': { resolved: 'tools/cli', link: true },
  'tools/cli': { version: '0.0.0', dependencies: { codec: '*' } },
  'node_modules/codec': { version: '1.0.0' },
  'node_modules/@fixture/gone': { resolved: 'tools/gone', link: true },
}

/** What the attribution reads besides the graph: the fixture's lock file and root manifest, at the base and at the head. */
const RECORDS: InstallRecords = { locks: [INSTALL_LOCK, INSTALL_LOCK], manifests: [INSTALL_MANIFEST, INSTALL_MANIFEST] }

const graph = workspaceGraph(createInstallWorkspace())

/**
 * A lock file of the current format.
 *
 * @param packages - Its entries
 * @returns The lock file
 */
function lock(packages: Entries): LockFile {
  return { lockfileVersion: 3, packages }
}

/**
 * The entries with one of them at another version.
 *
 * @param packages - The entries
 * @param path - The entry to bump
 * @param entry - What the entry holds in place of its version
 * @returns The entries, the one replaced
 */
function bumped(packages: Entries, path: string, entry: LockEntry = { version: '9.9.9' }): LockFile {
  return lock({ ...packages, [path]: { ...packages[path], ...entry } })
}

/**
 * The installs of packages at the top level.
 *
 * @param names - The packages
 * @returns One install each, serving the whole workspace
 */
function topLevel(...names: string[]): Install[] {
  return names.map((name) => ({ name, under: '' }))
}

/**
 * The names of the installs two sets of entries differ in.
 *
 * @param previous - The lock file at the base
 * @param current - The lock file at the head
 * @returns The package names, or null when the two cannot be compared
 */
function differing(previous: LockFile, current: LockFile): string[] | undefined {
  return installedDifferently(previous, current)?.map((install) => install.name)
}

describe('installedDifferently', () => {
  it.each([
    ['the one at the base lists no packages', { lockfileVersion: 3 }, INSTALL_LOCK],
    ['the one at the head lists no packages', INSTALL_LOCK, { lockfileVersion: 3 }],
    ['their formats differ', { ...INSTALL_LOCK, lockfileVersion: 2 }, INSTALL_LOCK],
  ])('does not compare two lock files when %s', (_title, previous, current) => {
    expect(installedDifferently(previous, current)).toBeNull()
  })

  it('finds no install that differs between two lock files installing the same', () => {
    expect(installedDifferently(INSTALL_LOCK, { ...INSTALL_LOCK })).toEqual([])
  })

  it('names a bumped package and the package that depends on it, each with the directory it serves', () => {
    expect(installedDifferently(INSTALL_LOCK, bumped(INSTALL_LOCK.packages, 'node_modules/parser'))).toEqual([
      { name: 'dom', under: '' },
      { name: 'parser', under: '' },
    ])
  })

  it('counts another checksum of the same version', () => {
    expect(differing(INSTALL_LOCK, bumped(INSTALL_LOCK.packages, 'node_modules/parser', { integrity: 'sha512-other' }))).toEqual([
      'dom',
      'parser',
    ])
  })

  it('counts where a package without a checksum was fetched from', () => {
    const fetched: Entries = { 'node_modules/fork': { version: '1.0.0', resolved: 'git+ssh://host/fork.git#one' } }
    expect(differing(lock(fetched), bumped(fetched, 'node_modules/fork', { resolved: 'git+ssh://host/fork.git#two' }))).toEqual(['fork'])
  })

  it('leaves the package depending on one that moved to the top level installed the same', () => {
    expect(differing(NESTED, INSTALL_LOCK)).toEqual(['parser'])
  })

  it('names a package only the lock file at the base installs at the top level', () => {
    expect(differing(INSTALL_LOCK, NESTED)).toEqual(['parser'])
  })

  it('follows peer dependencies, and ends on packages that depend on each other', () => {
    expect(differing(lock(CIRCLE), bumped(CIRCLE, 'node_modules/left'))).toEqual(['left', 'right'])
  })

  it('leaves out a dependency the lock file does not install', () => {
    expect(differing(lock(CIRCLE), bumped(CIRCLE, 'node_modules/apart'))).toEqual(['apart'])
  })

  it('resolves a dependency to the copy nearest the package, as Node.js does', () => {
    expect(differing(lock(COPIES), bumped(COPIES, 'node_modules/shared'))).toEqual(['shared', 'taker'])
  })

  it('counts the copy a package holds below itself for that package alone', () => {
    expect(differing(lock(COPIES), bumped(COPIES, 'node_modules/keeper/node_modules/shared'))).toEqual(['keeper'])
  })

  it('follows a link to the directory it points at, where the lock file lists the directory', () => {
    expect(differing(lock(LINKS), bumped(LINKS, 'node_modules/codec'))).toEqual(['@fixture/cli', 'codec'])
  })

  it('names the directory whose own node_modules holds an install', () => {
    const below: Entries = { 'libs/site/node_modules/dom': { version: '1.0.0' } }
    expect(installedDifferently(lock(below), bumped(below, 'libs/site/node_modules/dom'))).toEqual([{ name: 'dom', under: 'libs/site/' }])
  })

  it('ends a search for a dependency at the topmost directory of a rooted path', () => {
    const rooted: Entries = { '/opt/node_modules/alone': { version: '1.0.0', dependencies: { absent: '*' } } }
    expect(installedDifferently(lock(rooted), lock(rooted))).toEqual([])
  })

  it('reads an entry that is no object as one that installs nothing', () => {
    const malformed = lock({ 'node_modules/broken': null } as unknown as Entries)
    expect(installedDifferently(malformed, malformed)).toEqual([])
  })
})

describe('attributeInstalls', () => {
  it('gives a package that runs the file importing it and the manifest declaring it, less a project that installs it for itself', () => {
    expect([...attributeInstalls(graph, topLevel('dom'), RECORDS).loads]).toEqual([
      ['libs/view/package.json', { name: 'dom', written: 'peerDependencies.dom', project: 'lib-view', declared: true, runs: true }],
      ['libs/view/src/index.ts', { name: 'dom', written: 'dom', project: 'lib-view', declared: false, runs: true }],
    ])
  })

  it('gives a types package the loads of the package it describes, as types alone', () => {
    expect([...attributeInstalls(graph, topLevel('@types/dom'), RECORDS).loads]).toEqual([
      ['apps/site/package.json', { name: '@types/dom', written: 'dependencies.dom', project: 'site', declared: true, runs: false }],
      ['apps/site/src/main.ts', { name: '@types/dom', written: 'dom', project: 'site', declared: false, runs: false }],
      ['libs/view/package.json', { name: '@types/dom', written: 'peerDependencies.dom', project: 'lib-view', declared: true, runs: false }],
      ['libs/view/src/index.ts', { name: '@types/dom', written: 'dom', project: 'lib-view', declared: false, runs: false }],
    ])
  })

  it('pairs the types package of a scoped package with it', () => {
    expect([...attributeInstalls(graph, topLevel('@types/scope__widget'), RECORDS).loads]).toEqual([
      [
        'libs/plain/src/index.ts',
        { name: '@types/scope__widget', written: '@scope/widget', project: 'lib-plain', declared: false, runs: false },
      ],
    ])
  })

  it('keeps, for a file that loads two of them, the package that runs', () => {
    expect(attributeInstalls(graph, topLevel('@types/dom', 'dom'), RECORDS).loads.get('libs/view/src/index.ts')?.name).toBe('dom')
  })

  it('counts an install a directory holds only for the files below it', () => {
    const below = [{ name: '@types/dom', under: 'libs/view/' }]
    expect([...attributeInstalls(graph, below, RECORDS).loads.keys()]).toEqual(['libs/view/package.json', 'libs/view/src/index.ts'])
  })

  it('counts a package installed in two places for the files of both', () => {
    const places = [
      { name: '@types/dom', under: 'libs/view/' },
      { name: '@types/dom', under: 'apps/site/' },
    ]
    expect(attributeInstalls(graph, places, RECORDS).loads.size).toBe(4)
  })

  it.each([
    ['ships a command', 'compiler', 'compiler ships a command any task may run'],
    ['links a directory that ships a command', '@fixture/cli', '@fixture/cli ships a command any task may run'],
    ['is one a target runs as its executor', 'runner', 'a target runs runner:exec'],
    ['is declared by a project and imported nowhere', 'helper', 'nothing imports it by name'],
    ['is declared by the root manifest alone', '@types/env', 'nothing imports it by name'],
  ])('finds no file to answer for a package that %s', (_title, name, why) => {
    expect(attributeInstalls(graph, topLevel('dom', name), RECORDS)).toEqual({ unattributed: { name, why }, loads: new Map() })
  })

  it.each([
    ['a package nothing declares and nothing imports', topLevel('stray')],
    ['such a package that ships a command', topLevel('shim')],
    ['a package the root manifest declares, installed for a directory below it', [{ name: '@types/env', under: 'libs/view/' }]],
  ])('leaves out %s', (_title, installs) => {
    expect(attributeInstalls(graph, installs, RECORDS)).toEqual({ unattributed: null, loads: new Map() })
  })

  it('takes a root manifest that could not be read to declare nothing', () => {
    const unread = { locks: RECORDS.locks, manifests: [undefined, null] }
    expect(attributeInstalls(graph, topLevel('@types/env'), unread).unattributed).toBeNull()
  })

  it('takes a lock file that lists no packages to ship no command', () => {
    const unlisted = { locks: [{}], manifests: RECORDS.manifests }
    expect(attributeInstalls(graph, topLevel('compiler'), unlisted).unattributed?.why).toBe('nothing imports it by name')
  })
})

describe('sameBesidesRequests', () => {
  it.each(['dependencies', 'devDependencies', 'peerDependencies', 'optionalDependencies', 'overrides'])(
    'holds two manifests that differ in %s to say the same',
    (field) => {
      expect(sameBesidesRequests(INSTALL_MANIFEST, { ...INSTALL_MANIFEST, [field]: { parser: '8.1.1' } })).toBe(true)
    }
  )

  it.each([
    ['holds another value', { ...INSTALL_MANIFEST, engines: { node: '>=24' } }],
    ['was added', { ...INSTALL_MANIFEST, version: '1.0.0' }],
  ])('tells them apart when a field that asks for no package %s', (_title, current) => {
    expect(sameBesidesRequests(INSTALL_MANIFEST, current)).toBe(false)
  })
})
