import { readFileSync } from 'node:fs'
import { describe, expect, it } from '@hyperfrontend/testing'
import { useTempDir } from '@hyperfrontend/testing/fs'
import { tarballStem, updateE2eDependencies } from './update-e2e-dependencies'

const workspace = useTempDir({
  tree: {
    'e2e/core/package.json': JSON.stringify({ name: 'e2e-core', dependencies: { '@scope/core': 'file:../../packs/scope-core-1.0.0.tgz' } }),
    'e2e/pinned/package.json': JSON.stringify({ name: 'e2e-pinned', dependencies: { '@scope/core': '1.0.0' } }),
    'e2e/current/package.json': JSON.stringify({
      name: 'e2e-current',
      dependencies: { '@scope/core': 'file:../../packs/scope-core-1.1.0.tgz' },
    }),
    'e2e/flat/package.json': JSON.stringify({ name: 'e2e-flat', dependencies: { '@scope/core': 'file:scope-core-1.0.0.tgz' } }),
    'e2e/foreign/package.json': JSON.stringify({
      name: 'e2e-foreign',
      dependencies: { '@scope/core': 'file:../../packs/other-1.0.0.tgz' },
    }),
    'e2e/tar/package.json': JSON.stringify({ name: 'e2e-tar', dependencies: { '@scope/core': 'file:../../packs/scope-core-1.0.0.tar' } }),
    'e2e/none/package.json': JSON.stringify({ name: 'e2e-none', dependencies: { other: '1.0.0' } }),
    'e2e/locked/package.json': JSON.stringify({
      name: 'e2e-locked',
      dependencies: { '@scope/core': 'file:../../packs/scope-core-1.0.0.tgz' },
    }),
    'e2e/locked/package-lock.json': lockOf('1.0.0'),
    'e2e/trailing/package.json': JSON.stringify({
      name: 'e2e-trailing',
      dependencies: { '@scope/core': 'file:../../packs/scope-core-1.1.0.tgz' },
    }),
    'e2e/trailing/package-lock.json': lockOf('0.9.0'),
  },
})

/**
 * The lock of an e2e project that installed the core package's tarball at a version.
 *
 * @param version - The version the tarball carried
 * @returns The lock's text
 */
function lockOf(version: string): string {
  return JSON.stringify({
    packages: {
      '': { dependencies: { '@scope/core': `file:../../packs/scope-core-${version}.tgz` } },
      'node_modules/@scope/core': { version, resolved: `file:../../packs/scope-core-${version}.tgz`, integrity: 'sha512-core' },
    },
  })
}

/**
 * Reads what an e2e lock holds of the core package.
 *
 * @param relativePath - The lock, workspace-relative
 * @returns The root's pin and the installed entry
 */
function lockedOf(relativePath: string): unknown {
  const { packages } = JSON.parse(readFileSync(workspace.resolve(relativePath), 'utf8')) as {
    packages: Record<string, { dependencies?: Record<string, string> }>
  }
  return { pin: packages[''].dependencies?.['@scope/core'], installed: packages['node_modules/@scope/core'] }
}

/**
 * Reads the pin an e2e manifest holds on the core package.
 *
 * @param relativePath - The manifest, workspace-relative
 * @returns The dependency value the manifest holds for the package
 */
function pinOf(relativePath: string): string | undefined {
  return (JSON.parse(readFileSync(workspace.resolve(relativePath), 'utf8')) as { dependencies: Record<string, string> }).dependencies[
    '@scope/core'
  ]
}

describe('tarballStem', () => {
  it('joins the scope and the name of a scoped package', () => {
    expect(tarballStem('@scope/core')).toBe('scope-core')
  })

  it('keeps the name of an unscoped package', () => {
    expect(tarballStem('core')).toBe('core')
  })
})

describe('updateE2eDependencies', () => {
  it('renames the tarball the dependents pin, and names their manifests', () => {
    const files = updateE2eDependencies('@scope/core', '1.1.0', workspace.path, [{ root: 'e2e/core' }], false)
    expect({ files, pin: pinOf('e2e/core/package.json') }).toEqual({
      files: ['e2e/core/package.json'],
      pin: 'file:../../packs/scope-core-1.1.0.tgz',
    })
  })

  it('renames a tarball pinned without a directory', () => {
    const files = updateE2eDependencies('@scope/core', '1.1.0', workspace.path, [{ root: 'e2e/flat' }], false)
    expect({ files, pin: pinOf('e2e/flat/package.json') }).toEqual({ files: ['e2e/flat/package.json'], pin: 'file:scope-core-1.1.0.tgz' })
  })

  it('leaves a dependent whose pin is not this package tarball at an older version, and one without a manifest', () => {
    expect(
      updateE2eDependencies(
        '@scope/core',
        '1.1.0',
        workspace.path,
        [
          { root: 'e2e/pinned' },
          { root: 'e2e/current' },
          { root: 'e2e/foreign' },
          { root: 'e2e/tar' },
          { root: 'e2e/none' },
          { root: 'e2e/absent' },
        ],
        false
      )
    ).toEqual([])
  })

  it('brings the lock of a dependent along with its manifest, without the hash of the old tarball', () => {
    const files = updateE2eDependencies('@scope/core', '1.1.0', workspace.path, [{ root: 'e2e/locked' }], false)
    expect({ files, locked: lockedOf('e2e/locked/package-lock.json') }).toEqual({
      files: ['e2e/locked/package.json', 'e2e/locked/package-lock.json'],
      locked: {
        pin: 'file:../../packs/scope-core-1.1.0.tgz',
        installed: { version: '1.1.0', resolved: 'file:../../packs/scope-core-1.1.0.tgz' },
      },
    })
  })

  it('brings a lock that trails its manifest to the version the manifest already pins', () => {
    const files = updateE2eDependencies('@scope/core', '1.1.0', workspace.path, [{ root: 'e2e/trailing' }], false)
    expect({ files, locked: lockedOf('e2e/trailing/package-lock.json') }).toEqual({
      files: ['e2e/trailing/package-lock.json'],
      locked: {
        pin: 'file:../../packs/scope-core-1.1.0.tgz',
        installed: { version: '1.1.0', resolved: 'file:../../packs/scope-core-1.1.0.tgz' },
      },
    })
  })

  it('leaves the lock on a dry run and still names it', () => {
    expect({
      files: updateE2eDependencies('@scope/core', '1.1.0', workspace.path, [{ root: 'e2e/locked' }], true),
      lock: readFileSync(workspace.resolve('e2e/locked/package-lock.json'), 'utf8'),
    }).toEqual({ files: ['e2e/locked/package.json', 'e2e/locked/package-lock.json'], lock: lockOf('1.0.0') })
  })

  it('answers nothing when no project depends on the package', () => {
    expect(updateE2eDependencies('@scope/core', '1.1.0', workspace.path, [], false)).toEqual([])
  })

  it('writes nothing on a dry run and still names what it would change', () => {
    expect({
      files: updateE2eDependencies('@scope/core', '1.1.0', workspace.path, [{ root: 'e2e/core' }], true),
      pin: pinOf('e2e/core/package.json'),
    }).toEqual({ files: ['e2e/core/package.json'], pin: 'file:../../packs/scope-core-1.0.0.tgz' })
  })

  it('answers nothing when the dependents cannot be read', () => {
    expect(updateE2eDependencies('@scope/core', '1.1.0', workspace.path, null as unknown as [], false)).toEqual([])
  })
})
