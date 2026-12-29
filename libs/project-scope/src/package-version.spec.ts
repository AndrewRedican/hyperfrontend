import { mkdirSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { join } from 'node:path'
import { describe, expect, it } from '@hyperfrontend/testing'
import { useTempDir } from '@hyperfrontend/testing/fs'
import { findPackageVersion, packageVersion } from './package-version'

const OWN_VERSION = (createRequire(import.meta.url)('../package.json') as { version: string }).version

describe('findPackageVersion', () => {
  const tempDir = useTempDir({ prefix: 'package-version-test-' })

  it('reads the version of the nearest manifest named for the package', () => {
    writeFileSync(join(tempDir.path, 'package.json'), JSON.stringify({ name: '@hyperfrontend/project-scope', version: '9.8.7' }))
    mkdirSync(join(tempDir.path, 'cli'))

    expect(findPackageVersion(join(tempDir.path, 'cli'))).toBe('9.8.7')
  })

  it('passes over a manifest of another name on the way up', () => {
    writeFileSync(join(tempDir.path, 'package.json'), JSON.stringify({ name: '@hyperfrontend/project-scope', version: '9.8.7' }))
    mkdirSync(join(tempDir.path, 'host'))
    writeFileSync(join(tempDir.path, 'host', 'package.json'), JSON.stringify({ name: 'host-tool', version: '1.0.0' }))

    expect(findPackageVersion(join(tempDir.path, 'host'))).toBe('9.8.7')
  })

  it('answers unknown when no manifest above names the package', () => {
    writeFileSync(join(tempDir.path, 'package.json'), JSON.stringify({ name: 'host-tool', version: '1.0.0' }))

    expect(findPackageVersion(tempDir.path)).toBe('unknown')
  })
})

describe('packageVersion', () => {
  it('reports the version the package manifest declares', () => {
    expect(packageVersion()).toBe(OWN_VERSION)
  })
})
