import type { Stats } from 'node:fs'
import type { BlobFiles, BlobFileStat } from './contract'
import {
  closeSync,
  createReadStream,
  createWriteStream,
  fsyncSync,
  linkSync,
  lstatSync,
  mkdirSync,
  openSync,
  readdirSync,
  renameSync,
  rmSync,
  unlinkSync,
  utimesSync,
} from 'node:fs'
import { dirname } from 'node:path'
import { createError } from '@hyperfrontend/immutable-api-utils/built-in-copy/error'
import { assign, freeze } from '@hyperfrontend/immutable-api-utils/built-in-copy/object'
import { withDefaults } from './built-in-support'

/** The two functions of `node:fs` whose answers differ between volumes and platforms, replaceable so that a spec can play each. */
export interface BlobFileSystem {
  /** Makes a hard link, and throws with the code `EEXIST` when something is at the new name. */
  readonly link: (from: string, to: string) => void
  /** Reads what is at a path without following a symbolic link, and throws with the code `ENOENT` when nothing is. */
  readonly inspect: (path: string) => Stats
}

// note: The functions the store reads the disk with when a spec replaces neither.
const NODE_FILE_SYSTEM: BlobFileSystem = /*#__PURE__*/ freeze({ link: linkSync, inspect: lstatSync })

/**
 * Reads the code of what a file function threw.
 *
 * @param error - What was thrown.
 * @returns The system's code, such as `ENOENT`, or `undefined` when the value carries none.
 */
function codeOf(error: unknown): unknown {
  return (error as NodeJS.ErrnoException | null)?.code
}

/**
 * Builds the file access the directory store uses for every function a caller did not replace:
 * the synchronous functions of `node:fs` and its two stream constructors.
 *
 * `place` makes a hard link, which changes nothing and answers `false` when the blob is already there, then removes the temporary name.
 * When the link fails for any other reason, as on a volume that has no links, it tests the target and renames when nothing is there;
 * a failure of that rename is thrown. A temporary file on another volume than the blobs therefore fails: a rename cannot cross volumes either.
 *
 * @param files - The functions a caller replaced; each one left out is the default.
 * @param fileSystem - The link and the inspection the defaults are built on, replaceable in a spec.
 * @returns Every function, frozen.
 *
 * @example Failing one step of a `put` in a spec
 * ```typescript
 * const files = blobFiles({
 *   sync: () => {
 *     throw Object.assign(new Error('no space left on device'), { code: 'ENOSPC' })
 *   },
 * })
 * ```
 */
export function blobFiles(files?: Partial<BlobFiles>, fileSystem: BlobFileSystem = NODE_FILE_SYSTEM): BlobFiles {
  const stat = (path: string): BlobFileStat | null => {
    try {
      const stats = fileSystem.inspect(path)
      return stats.isFile() ? { size: stats.size, modifiedMs: stats.mtimeMs } : null
    } catch (error) {
      if (codeOf(error) !== 'ENOENT') {
        throw error
      }
    }
    let above: Stats
    try {
      above = fileSystem.inspect(dirname(path))
    } catch {
      return null
    }
    // why: a path through a regular file is absent on one platform and an error on another, and a store must not answer "no blob" for a directory it cannot read
    if (above.isFile()) {
      throw assign(createError('A regular file is where a directory belongs.'), { code: 'ENOTDIR' })
    }
    return null
  }
  const defaults: BlobFiles = {
    makeDirectory: (path) => {
      mkdirSync(path, { recursive: true })
    },
    stat,
    list: (path) => {
      try {
        return readdirSync(path)
      } catch (error) {
        if (codeOf(error) === 'ENOENT') {
          return []
        }
        throw error
      }
    },
    writeStream: (path) => createWriteStream(path, { flags: 'wx' }),
    readStream: (path) => createReadStream(path),
    sync: (path) => {
      // why: Windows flushes only a handle that may write
      const descriptor = openSync(path, 'r+')
      try {
        fsyncSync(descriptor)
      } finally {
        closeSync(descriptor)
      }
    },
    setModified: (path, milliseconds) => {
      utimesSync(path, milliseconds / 1000, milliseconds / 1000)
    },
    place: (from, to) => {
      try {
        fileSystem.link(from, to)
      } catch (error) {
        if (codeOf(error) === 'EEXIST' || stat(to) !== null) {
          return false
        }
        // why: a volume may refuse links with any code, and a rename still puts the file in place there
        renameSync(from, to)
        return true
      }
      unlinkSync(from)
      return true
    },
    remove: (path) => {
      rmSync(path, { force: true })
    },
  }
  return freeze(withDefaults(defaults, files))
}
