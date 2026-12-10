/**
 * The free space of the volume Forge's data lives on.
 *
 * @module service/volume
 */

/**
 * How many bytes the volume holding a path has free for a writer that is not the superuser.
 *
 * `statfsSync` is reached through `process.getBuiltinModule` at the call, so the entry still loads on a release that lacks it (Node.js before 18.15), where the package's floor is probed.
 *
 * @param path - Any file or directory on the volume to measure.
 * @returns How many bytes a new file could still take on that volume.
 *
 * @example Refusing a write when the data volume runs low
 * ```typescript
 * if (freeBytesOf(layout.root) < limits.FORGE_MIN_FREE_BYTES) throw httpError(507, 'volume-full')
 * ```
 */
export function freeBytesOf(path: string): number {
  const { statfsSync } = process.getBuiltinModule('node:fs')
  const volume = statfsSync(path)
  return volume.bavail * volume.bsize
}
