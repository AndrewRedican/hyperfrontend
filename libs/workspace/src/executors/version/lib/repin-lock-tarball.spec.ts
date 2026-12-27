import { describe, expect, it } from '@hyperfrontend/testing'
import { repinLockTarball } from './repin-lock-tarball'

/**
 * A lock as npm writes it for a project that installs a package from a tarball.
 *
 * @param tarball - The tarball's filename
 * @param installed - The entry of the installed package
 * @returns What npm would have written, as parsed JSON
 */
function lockOf(tarball: string, installed: Record<string, unknown>): Record<string, unknown> {
  return {
    name: 'e2e-core',
    lockfileVersion: 3,
    packages: {
      '': { name: 'e2e-core', dependencies: { '@scope/core': `file:../../packs/${tarball}`, other: '1.0.0' } },
      'node_modules/@scope/core': installed,
      'node_modules/other': { version: '1.0.0', resolved: 'https://registry.npmjs.org/other/-/other-1.0.0.tgz', integrity: 'sha512-other' },
    },
  }
}

/**
 * Repins the core package's tarball in a lock to version 1.1.0.
 *
 * @param lock - What the project's package-lock.json holds, as parsed JSON
 * @returns The lock's new text, or null when nothing changed
 */
function repin(lock: Record<string, unknown>): string | null {
  return repinLockTarball(JSON.stringify(lock, null, 2) + '\n', '@scope/core', 'scope-core-', 'scope-core-1.1.0.tgz', '1.1.0')
}

describe('repinLockTarball', () => {
  it('brings the pin, the version and the resolved tarball to the new one, drops the hash, and writes as npm does', () => {
    expect(
      repin(
        lockOf('scope-core-1.0.0.tgz', {
          version: '1.0.0',
          resolved: 'file:../../packs/scope-core-1.0.0.tgz',
          integrity: 'sha512-core',
          license: 'MIT',
        })
      )
    ).toBe(
      JSON.stringify(
        lockOf('scope-core-1.1.0.tgz', { version: '1.1.0', resolved: 'file:../../packs/scope-core-1.1.0.tgz', license: 'MIT' }),
        null,
        2
      ) + '\n'
    )
  })

  it('repins a pin of another section whose package is not installed', () => {
    expect(repin({ packages: { '': { devDependencies: { '@scope/core': 'file:scope-core-1.0.0.tgz' } } } })).toBe(
      JSON.stringify({ packages: { '': { devDependencies: { '@scope/core': 'file:scope-core-1.1.0.tgz' } } } }, null, 2) + '\n'
    )
  })

  it('repins an installed entry of a lock without a root entry', () => {
    expect(repin({ packages: { 'node_modules/@scope/core': { version: '1.0.0', resolved: 'file:scope-core-1.0.0.tgz' } } })).toBe(
      JSON.stringify({ packages: { 'node_modules/@scope/core': { version: '1.1.0', resolved: 'file:scope-core-1.1.0.tgz' } } }, null, 2) +
        '\n'
    )
  })

  it('answers null for a lock that already names the new tarball', () => {
    expect(
      repin(
        lockOf('scope-core-1.1.0.tgz', { version: '1.1.0', resolved: 'file:../../packs/scope-core-1.1.0.tgz', integrity: 'sha512-core' })
      )
    ).toBeNull()
  })

  it('answers null for a lock that takes the package from a registry', () => {
    expect(
      repin({
        packages: {
          '': { dependencies: { '@scope/core': '1.0.0' } },
          'node_modules/@scope/core': { version: '1.0.0', resolved: 'https://registry.npmjs.org/@scope/core/-/core-1.0.0.tgz' },
        },
      })
    ).toBeNull()
  })

  it('answers null for a lock that lists no packages', () => {
    expect(repin({ lockfileVersion: 1, dependencies: {} })).toBeNull()
  })
})
