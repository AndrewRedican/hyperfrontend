import type { PlantedFixture } from './__test-utils__/workspace-fixtures'
import { execFileSync } from 'node:child_process'
import { existsSync, lstatSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { after as afterAll } from 'node:test'
import { createError } from '@hyperfrontend/immutable-api-utils/built-in-copy/error'
import { keys } from '@hyperfrontend/immutable-api-utils/built-in-copy/object'
import { describe, expect, it } from '@hyperfrontend/testing'
import { fixtureNamed, plantFixture } from './__test-utils__/workspace-fixtures'
import { selectAffected } from './affected/select'
import { buildGraph } from './build'
import { changeSet } from './changes'
import { CACHE_FILE } from './imports'
import {
  baseRecords,
  graphAtRevision,
  previousBaseTsconfigFile,
  previousGraph,
  previousLockFile,
  previousRootManifest,
  previousWorkspaceFile,
  withRevision,
} from './revision'

const planted: PlantedFixture[] = []

afterAll(() => {
  for (const fixture of planted.splice(0)) fixture.remove()
})

/**
 * Plants a fixture and remembers it for removal.
 *
 * @param name - The scenario's name
 * @returns The planted repository
 */
function plant(name: string): PlantedFixture {
  const fixture = plantFixture(fixtureNamed(name))
  planted.push(fixture)
  return fixture
}

/**
 * The worktrees a repository lists.
 *
 * @param root - The repository root
 * @returns The count of `worktree` lines
 */
function worktreeCount(root: string): number {
  return execFileSync('git', ['worktree', 'list', '--porcelain'], { cwd: root, encoding: 'utf8' })
    .split(/\r?\n/)
    .filter((line) => line.startsWith('worktree ')).length
}

/**
 * Installs a package and an import cache in a planted repository, both left untracked.
 *
 * @param root - The repository root
 */
function install(root: string): void {
  mkdirSync(join(root, 'node_modules', 'left-pad'), { recursive: true })
  writeFileSync(join(root, 'node_modules', 'left-pad', 'package.json'), '{ "name": "left-pad" }')
  mkdirSync(join(root, CACHE_FILE, '..'), { recursive: true })
  writeFileSync(join(root, CACHE_FILE), '{ "version": "remembered", "files": {} }')
}

describe('withRevision', () => {
  it('checks the revision out', () => {
    const { root, base } = plant('deleted-module')
    expect(withRevision(root, base, (checkout) => existsSync(join(checkout, 'libs/alpha/src/shared.ts')))).toBe(true)
  })

  it('removes the worktree when the work ends', () => {
    const { root, base } = plant('deleted-module')
    withRevision(root, base, () => null)
    expect(worktreeCount(root)).toBe(1)
  })

  it('removes the worktree when the work throws', () => {
    const { root, base } = plant('deleted-module')
    try {
      withRevision(root, base, () => {
        throw createError('work failed')
      })
    } catch {
      // why: the throw is the case under test; the count below is the assertion.
    }
    expect(worktreeCount(root)).toBe(1)
  })

  it('links the installed packages into the checkout', () => {
    const { root, base } = plant('deleted-module')
    install(root)
    expect(withRevision(root, base, (checkout) => lstatSync(join(checkout, 'node_modules', 'left-pad')).isSymbolicLink())).toBe(true)
  })

  it('copies the import cache rather than linking it', () => {
    const { root, base } = plant('deleted-module')
    install(root)
    expect(withRevision(root, base, (checkout) => readFileSync(join(checkout, CACHE_FILE), 'utf8'))).toContain('remembered')
  })

  it('links the packages without an import cache to copy', () => {
    const { root, base } = plant('deleted-module')
    mkdirSync(join(root, 'node_modules', 'left-pad'), { recursive: true })
    expect(withRevision(root, base, (checkout) => existsSync(join(checkout, CACHE_FILE)))).toBe(false)
  })
})

describe('graphAtRevision', () => {
  it('builds the graph as it stood at the revision', () => {
    const { root, base } = plant('deleted-module')
    expect(graphAtRevision(root, base).nodes.has('file:libs/alpha/src/shared.ts')).toBe(true)
  })
})

describe('previousGraph', () => {
  it('builds nothing for a selection of everything', () => {
    expect(previousGraph('/nowhere', null)).toBeUndefined()
  })

  it('builds nothing when no change removed a path', () => {
    expect(
      previousGraph('/nowhere', { base: 'b', head: null, changes: [{ status: 'modified', path: 'a.ts', previousPath: null }] })
    ).toBeUndefined()
  })

  it('builds the base graph for a renamed path', () => {
    const { root, base, head } = plant('renamed-module')
    expect(previousGraph(root, changeSet(root, base, head))?.nodes.has('file:libs/alpha/src/extra/extra-impl.ts')).toBe(true)
  })

  it('lets the selection report a module deleted with its importers', () => {
    const { root, base, head } = plant('deleted-module-rewired')
    const changes = changeSet(root, base, head)
    const set = selectAffected({ graph: buildGraph(root), changes, targets: ['build'], previous: previousGraph(root, changes) }).get(
      'build'
    )
    expect(set?.selected.find((decision) => decision.task === 'app-consumer:build')?.reasons.map((reason) => reason.rule)).toContain(
      'deleted-module'
    )
  })
})

describe('previousWorkspaceFile', () => {
  it('reads nothing for a selection of everything', () => {
    expect(previousWorkspaceFile('/nowhere', null)).toBeUndefined()
  })

  it('reads nothing when the change set leaves hf.json alone', () => {
    expect(
      previousWorkspaceFile('/nowhere', { base: 'b', head: null, changes: [{ status: 'modified', path: 'a.ts', previousPath: null }] })
    ).toBeUndefined()
  })

  it('reads the file as it stood at the base', () => {
    const { root, base, head } = plant('global-config-target-edit')
    expect(previousWorkspaceFile(root, changeSet(root, base, head))?.targetDefaults?.['build']?.inputs).toEqual([
      'production',
      '^production',
    ])
  })

  it('reads the empty file for a base that has none', () => {
    const { root } = plant('global-config-target-edit')
    expect(
      previousWorkspaceFile(root, {
        base: 'no-such-revision',
        head: null,
        changes: [{ status: 'added', path: 'hf.json', previousPath: null }],
      })
    ).toEqual({})
  })

  it('reads a base saved with a byte order mark', () => {
    const fixture = plantFixture({
      name: 'marked-workspace-file',
      description: 'hf.json saved with a byte order mark at the base',
      base: { 'hf.json': '\uFEFF{ "namedInputs": { "kept": [] } }' },
      head: { 'hf.json': '{}' },
      expectedChanges: ['M\thf.json'],
    })
    planted.push(fixture)
    expect(previousWorkspaceFile(fixture.root, changeSet(fixture.root, fixture.base, fixture.head))).toEqual({ namedInputs: { kept: [] } })
  })
})

describe('previousBaseTsconfigFile', () => {
  it('reads nothing for a selection of everything', () => {
    expect(previousBaseTsconfigFile('/nowhere', null)).toBeUndefined()
  })

  it('reads nothing when the change set leaves tsconfig.base.json alone', () => {
    expect(
      previousBaseTsconfigFile('/nowhere', { base: 'b', head: null, changes: [{ status: 'modified', path: 'a.ts', previousPath: null }] })
    ).toBeUndefined()
  })

  it('reads the file as it stood at the base', () => {
    const { root, base, head } = plant('alias-edit')
    expect(keys(previousBaseTsconfigFile(root, changeSet(root, base, head))?.compilerOptions?.paths ?? {})).not.toContain(
      '@fixture/testing/extra'
    )
  })

  it('reads nothing for a base that has none', () => {
    const { root } = plant('alias-edit')
    expect(
      previousBaseTsconfigFile(root, {
        base: 'no-such-revision',
        head: null,
        changes: [{ status: 'added', path: 'tsconfig.base.json', previousPath: null }],
      })
    ).toBeUndefined()
  })
})

describe('previousLockFile', () => {
  it('reads nothing when the change set leaves package-lock.json alone', () => {
    expect(
      previousLockFile('/nowhere', { base: 'b', head: null, changes: [{ status: 'modified', path: 'a.ts', previousPath: null }] })
    ).toBeUndefined()
  })

  it('reads the file as it stood at the base', () => {
    const { root, base } = plant('alias-edit')
    const changes = [{ status: 'modified', path: 'package-lock.json', previousPath: null }] as const
    expect(previousLockFile(root, { base, head: null, changes })).toEqual(expect.objectContaining({ lockfileVersion: 3 }))
  })

  it('reads nothing for a base that has none', () => {
    const { root } = plant('alias-edit')
    const changes = [{ status: 'added', path: 'package-lock.json', previousPath: null }] as const
    expect(previousLockFile(root, { base: 'no-such-revision', head: null, changes })).toBeUndefined()
  })
})

describe('previousRootManifest', () => {
  it('reads nothing when the change set leaves package.json alone', () => {
    expect(
      previousRootManifest('/nowhere', { base: 'b', head: null, changes: [{ status: 'modified', path: 'a.ts', previousPath: null }] })
    ).toBeUndefined()
  })

  it('reads the file as it stood at the base', () => {
    const { root, base } = plant('alias-edit')
    const changes = [{ status: 'modified', path: 'package.json', previousPath: null }] as const
    expect(previousRootManifest(root, { base, head: null, changes })).toEqual(expect.objectContaining({ name: '@fixture/workspace' }))
  })

  it('reads nothing for a base that has none', () => {
    const { root } = plant('alias-edit')
    const changes = [{ status: 'added', path: 'package.json', previousPath: null }] as const
    expect(previousRootManifest(root, { base: 'no-such-revision', head: null, changes })).toBeUndefined()
  })
})

describe('baseRecords', () => {
  it('reads from the base only what the change asks for', () => {
    const { root, base, head } = plant('alias-edit')
    expect(baseRecords(root, changeSet(root, base, head))).toEqual({
      previous: undefined,
      previousWorkspace: undefined,
      previousBaseTsconfig: expect.objectContaining({ compilerOptions: expect.anything() }),
      previousLock: undefined,
      previousManifest: undefined,
    })
  })
})
