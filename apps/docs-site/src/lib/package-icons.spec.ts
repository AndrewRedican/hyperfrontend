import { readFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { parse } from '@hyperfrontend/immutable-api-utils/built-in-copy/json'
import { keys } from '@hyperfrontend/immutable-api-utils/built-in-copy/object'
import { PACKAGE_MARKS } from '../components/package/package-marks'
import { LIBRARIES } from './content'

/** The workspace root, three directories above this spec. */
const WORKSPACE_ROOT = resolve(__dirname, '../../../..')

/**
 * Whether a package is a reserved library of the workspace: private, unpublished, holding its
 * name for a later release, so its mark is drawn ahead of the page it will get.
 *
 * @param packageName - The package's full name
 * @returns True when the library its path alias points into is tagged `scope:reserved`
 */
function isReserved(packageName: string): boolean {
  const tsconfig = parse(readFileSync(join(WORKSPACE_ROOT, 'tsconfig.base.json'), 'utf-8')) as {
    compilerOptions: { paths: Record<string, string[]> }
  }
  const entry = tsconfig.compilerOptions.paths[packageName]?.[0]
  if (entry === undefined) return false
  let directory = dirname(join(WORKSPACE_ROOT, entry))
  while (directory.startsWith(WORKSPACE_ROOT) && directory !== WORKSPACE_ROOT) {
    try {
      const project = parse(readFileSync(join(directory, 'project.json'), 'utf-8')) as { tags?: string[] }
      return project.tags?.includes('scope:reserved') ?? false
    } catch {
      directory = dirname(directory)
    }
  }
  return false
}

describe('PACKAGE_MARKS', () => {
  it('covers every documented package, so no card falls back to the generic outline', () => {
    const missing = LIBRARIES.filter((library) => !(library.packageName in PACKAGE_MARKS)).map((library) => library.packageName)
    expect(missing).toEqual([])
  })

  it('draws nothing beyond the documented packages and the reserved ones preparing to publish', () => {
    const published = LIBRARIES.map((library) => library.packageName)
    const orphaned = keys(PACKAGE_MARKS).filter((packageName) => !published.includes(packageName) && !isReserved(packageName))
    expect(orphaned).toEqual([])
  })
})
