import { parse, stringify } from '@hyperfrontend/immutable-api-utils/built-in-copy/json'
import { isTgzReference, replaceTgzInValue } from './replace-dependency-version'

/** The sections of a lock's root entry that can pin a package. */
const PIN_SECTIONS: readonly string[] = ['dependencies', 'devDependencies', 'peerDependencies', 'optionalDependencies']

/** What a package-lock.json records at one install path, as far as a repin reads it. */
interface LockEntry {
  /** The version installed there. */
  version?: unknown
  /** Where npm took the package from. */
  resolved?: unknown
  /** The hash of what npm took. */
  integrity?: unknown
  /** Everything else, the root's dependency sections among it. */
  [field: string]: unknown
}

/** The part of a package-lock.json a repin reads: its entries by install path, the root under the empty path. */
interface Lock {
  /** The entries, each a record of what npm installed there. */
  readonly packages?: Record<string, LockEntry | undefined>
}

/**
 * The value a tarball reference takes once it names the new tarball.
 *
 * @param value - What the lock holds
 * @param tgzPrefix - The prefix of the package's tarballs
 * @param newTgzName - The filename of the new tarball
 * @returns The renamed reference, or null for a value that is no tarball of the package or already names the new one
 */
function renamed(value: unknown, tgzPrefix: string, newTgzName: string): string | null {
  if (typeof value !== 'string' || !isTgzReference(value, tgzPrefix)) return null
  const next = replaceTgzInValue(value, tgzPrefix, newTgzName)
  return next === value ? null : next
}

/**
 * Brings a package-lock.json to a package's new tarball, as its manifest was: the root's pin, and the installed entry's
 * `version` and `resolved`. The entry's `integrity` is removed, since it is the hash of the tarball the lock named before
 * and the new one is not built yet.
 *
 * @param content - The lock's text
 * @param packageName - The package the tarball carries
 * @param tgzPrefix - The prefix of the package's tarballs
 * @param newTgzName - The filename of the new tarball
 * @param newVersion - The version the new tarball carries
 * @returns The lock's new text, or null when it names no older tarball of the package
 *
 * @example The lock of an e2e project after its package's bump
 * ```typescript
 * repinLockTarball(readFileSync('/repo/e2e/core/package-lock.json', 'utf8'), '@acme/core', 'acme-core-', 'acme-core-1.1.0.tgz', '1.1.0')
 * // => the lock with "file:../../packs/acme-core-1.1.0.tgz" as the root's pin and the entry's resolved, "1.1.0" as its version, no integrity
 * // => null for a lock that already names acme-core-1.1.0.tgz, or pins a plain version
 * ```
 */
export function repinLockTarball(
  content: string,
  packageName: string,
  tgzPrefix: string,
  newTgzName: string,
  newVersion: string
): string | null {
  const lock = parse(content) as Lock
  let changed = false

  for (const section of PIN_SECTIONS) {
    const pins = lock.packages?.['']?.[section] as Record<string, unknown> | undefined
    const pin = renamed(pins?.[packageName], tgzPrefix, newTgzName)
    if (pins && pin !== null) {
      pins[packageName] = pin
      changed = true
    }
  }

  const installed = lock.packages?.[`node_modules/${packageName}`]
  const resolved = renamed(installed?.resolved, tgzPrefix, newTgzName)
  if (installed && resolved !== null) {
    installed.version = newVersion
    installed.resolved = resolved
    delete installed.integrity
    changed = true
  }

  return changed ? stringify(lock, null, 2) + '\n' : null
}
