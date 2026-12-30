import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { readJsonFileIfExists } from './core/fs'

/** The name the package publishes under, which marks its own manifest among the ones above it. */
const PACKAGE_NAME = '@hyperfrontend/project-scope'

/** The fields of a manifest the version lookup reads. */
interface ManifestIdentity {
  /** Package name */
  name?: unknown
  /** Package version */
  version?: unknown
}

/**
 * Find the version of this package from the manifests above a directory.
 *
 * Walks up from the directory to the first `package.json` named `@hyperfrontend/project-scope`.
 * A manifest of another name is passed over, so a copy bundled into another package does not
 * report that package's version.
 *
 * @param startDir - Absolute directory to start from
 * @returns The version that manifest declares, or `'unknown'` when no manifest above names this package
 *
 * @example Reading the version beside an installed copy
 * ```typescript
 * findPackageVersion('/app/node_modules/@hyperfrontend/project-scope/cli') // => '0.7.3'
 * findPackageVersion('/tmp') // => 'unknown'
 * ```
 */
export function findPackageVersion(startDir: string): string {
  let dir = startDir
  for (;;) {
    const manifest = readJsonFileIfExists<ManifestIdentity>(join(dir, 'package.json'))
    if (manifest?.name === PACKAGE_NAME && typeof manifest.version === 'string') return manifest.version
    const parent = dirname(dir)
    if (parent === dir) return 'unknown'
    dir = parent
  }
}

/**
 * The version of the running copy of this package, read from its own manifest.
 *
 * @returns The package's version, or `'unknown'` when its manifest cannot be found
 *
 * @example Stamping a report with the version that produced it
 * ```typescript
 * const metadata = { version: packageVersion(), analyzedAt: new Date().toISOString() }
 * ```
 */
export function packageVersion(): string {
  // why: `typeof` guards the CommonJS-only global, so the ES-module build falls through to `import.meta.url` instead of failing on an undefined identifier.
  const moduleDir = typeof __dirname !== 'undefined' ? __dirname : dirname(fileURLToPath(import.meta.url))
  return findPackageVersion(moduleDir)
}
