import type { Readable } from 'node:stream'
import { createHash, randomBytes } from 'node:crypto'
import {
  closeSync,
  createReadStream,
  createWriteStream,
  existsSync,
  fsyncSync,
  linkSync,
  mkdirSync,
  openSync,
  readdirSync,
  rmdirSync,
  rmSync,
  statSync,
} from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { Transform } from 'node:stream'
import { pipeline } from 'node:stream/promises'
import { createError } from '@hyperfrontend/immutable-api-utils/built-in-copy/error'
import { floor } from '@hyperfrontend/immutable-api-utils/built-in-copy/math'
import { freeze } from '@hyperfrontend/immutable-api-utils/built-in-copy/object'

/** One object of a backup store. */
export interface BackupObject {
  /** Its key: `^[a-z0-9][a-z0-9._-]*(/[a-z0-9][a-z0-9._-]*)*$`, at most 255 characters, no segment `.` or `..`. */
  readonly key: string
  /** Its size in bytes. */
  readonly size: number
  /** When the store wrote it, in milliseconds since the epoch, by the store's clock: a file's modification time, an S3 object's `LastModified`. */
  readonly modifiedAt: number
}

/** A page of a listing. */
export interface BackupPage {
  /** The objects, in key order. */
  readonly objects: readonly BackupObject[]
  /** The `after` of the next page, or `null` at the end. */
  readonly next: string | null
}

/** What `put` is given. */
export interface BackupBody {
  /** The bytes from `start` (0 when omitted) up to `end`, exclusive (`size` when omitted). */
  readonly open: (start?: number, end?: number) => Readable
  /** The whole object's size in bytes. */
  readonly size: number
  /** The whole object's SHA-256, in lower-case hexadecimal. */
  readonly sha256: string
}

/** Where backups are written: S3-compatible object storage, a directory, or a store of the consumer's own. */
export interface BackupStore {
  /**
   * Writes an object whole or not at all, under a key that does not exist yet. `open` is called once per attempt, or once per part of a
   * multipart upload; `size` and `sha256` are what the whole object's bytes are, and a store that can have the provider check the digest
   * does. Rejects on a key that exists.
   */
  put(key: string, object: BackupBody, signal: AbortSignal): Promise<void>
  /** The object's bytes, or `null` when there is none. */
  get(key: string, signal: AbortSignal): Promise<Readable | null>
  /** One page of the objects whose key starts with the prefix, in key order, after the key `after` (from the start when `null`): at most 1,000, and `next`, the `after` of the next page, or `null` at the end. */
  list(prefix: string, after: string | null, signal: AbortSignal): Promise<BackupPage>
  /** Removes the object; resolves for an object that is not there. */
  delete(key: string, signal: AbortSignal): Promise<void>
  /**
   * Ends what an interrupted `put` left behind that no listing shows: an S3 store aborts every multipart upload under its prefix, a
   * directory store removes its partial files. A backup turn calls it once, before its first `put`: with one writer and turns that never
   * overlap, whatever is found then is a crashed turn's. Optional: a store whose `put` leaves nothing behind omits it.
   */
  abandon?(signal: AbortSignal): Promise<void>
}

/** How a directory is opened and flushed; the file system's own for what is omitted. */
export interface FlushDeps {
  /** Opens a path for reading and answers its descriptor. */
  readonly open?: (path: string, flags: string) => number
  /** Flushes what a descriptor holds to its disk. */
  readonly sync?: (descriptor: number) => void
}

// note: The most objects one page of a listing holds.
const PAGE = 1000

// note: One segment of a key, and the ending of a file a `put` has not finished, which is no object.
const SEGMENT = /^[a-z0-9][a-z0-9._-]*$/
const PARTIAL = /\.partial-[0-9a-f]{16}$/

/**
 * Tells whether a text is a key a backup store takes: segments of lower-case letters, digits, dots, underscores and hyphens, each
 * starting with a letter or a digit, joined by slashes, 255 characters at most. Lower case alone keeps two keys apart on a file system
 * that ignores case.
 *
 * @param key - The text to judge.
 * @returns `true` for a key.
 *
 * @example A set's manifest and a path that climbs
 * ```typescript
 * isBackupKey('manifests/20261207020000000.json') // true
 * isBackupKey('sets/../forge.db') // false
 * ```
 */
export function isBackupKey(key: string): boolean {
  return key.length <= 255 && key.split('/').every((segment) => SEGMENT.test(segment))
}

/**
 * Flushes a directory's entries to its disk where the platform lets a directory be opened and flushed, and does nothing more where it
 * does not: Windows opens a directory for reading but refuses to flush it, and flushes a file's entry with the file. A directory it
 * opened is closed whether its flush succeeded or not.
 *
 * @param directory - The directory whose entries were changed.
 * @param deps - How it is opened and flushed; the file system's own for what is omitted.
 * @param deps.open - Opens a path for reading and answers its descriptor.
 * @param deps.sync - Flushes what a descriptor holds to its disk.
 *
 * @example After a file was linked into a directory
 * ```typescript
 * linkSync(partial, target)
 * flushDirectory(dirname(target))
 * ```
 */
export function flushDirectory(directory: string, { open = openSync, sync = fsyncSync }: FlushDeps = {}): void {
  let descriptor: number
  try {
    descriptor = open(directory, 'r')
  } catch {
    // why: a platform that cannot open a directory keeps its entries with the files themselves, which were flushed when they were written
    return
  }
  try {
    sync(descriptor)
  } catch {
    // why: a platform that opens a directory but cannot flush it, as Windows, keeps its entries with the files themselves too
  } finally {
    closeSync(descriptor)
  }
}

/**
 * Lists the files below a directory as keys, descending only where a wanted key can be.
 *
 * @param directory - The directory to read.
 * @param base - The key of that directory, ending in a slash, or empty for the root.
 * @param descend - Tells whether a directory's key can hold a wanted file.
 * @param wanted - Tells whether a file's key is wanted.
 * @returns The keys, in no order.
 */
function filesBelow(directory: string, base: string, descend: (key: string) => boolean, wanted: (key: string) => boolean): string[] {
  return readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const key = `${base}${entry.name}`
    if (entry.isDirectory()) return descend(`${key}/`) ? filesBelow(join(directory, entry.name), `${key}/`, descend, wanted) : []
    return entry.isFile() && wanted(key) ? [key] : []
  })
}

/**
 * Removes the directories a deletion emptied, from the one given up to the store's root, which stays.
 *
 * @param directory - The directory the deleted object was in.
 * @param root - The store's root.
 */
function removeEmptied(directory: string, root: string): void {
  let current = directory
  while (current !== root) {
    try {
      rmdirSync(current)
    } catch {
      // why: a directory that still holds an object, or that was never made, ends the climb
      return
    }
    current = dirname(current)
  }
}

/**
 * Builds a backup store in a directory: a key is a relative path below the root, so the directory is laid out as an object store's keys
 * are and can be copied to one, or from one, by any tool. An object is written beside its place under a name no listing shows, checked
 * against the size and the SHA-256 it was announced with, flushed, and only then linked at its key, so it appears whole or not at all and
 * never replaces an object that is there. Files and directories are made for the service's user alone, since a set holds the database.
 * A key that ends as an unfinished file's name does is refused. The directory's file system must make hard links, as every disk a
 * Linux, macOS or Windows host formats does; one that cannot, such as FAT, fails every put with the link's own error.
 *
 * @param directory - The directory, which is made when the first object is put; a relative one is taken from the working directory
 * at once.
 * @returns A store whose objects are that directory's files.
 *
 * @example Backups on a mounted disk, in place of the environment's target
 * ```typescript
 * import { defineForge, directoryBackupStore } from '@hyperfrontend/forge/service'
 *
 * const service = defineForge({ settings, backupStore: directoryBackupStore('/mnt/backups/forge') })
 * ```
 */
export function directoryBackupStore(directory: string): BackupStore {
  return linkedBackupStore(directory, linkSync)
}

/**
 * Builds the directory store of `directoryBackupStore` with the hard link it is given, so a spec can have a link fail as a file system
 * without hard links fails it.
 *
 * @param directory - The directory, which is made when the first object is put.
 * @param link - Links an unfinished file at its key: the file system's own, or a stand-in.
 * @returns A store whose objects are that directory's files, linked into place by `link`.
 *
 * @example A store on a file system that makes no hard link, as a spec has it
 * ```typescript
 * const store = linkedBackupStore(directory, () => {
 *   throw Object.assign(new Error('EPERM: operation not permitted, link'), { code: 'EPERM' })
 * })
 * ```
 */
export function linkedBackupStore(directory: string, link: (existing: string, created: string) => void): BackupStore {
  // why: deleting climbs to the root and stops there, which only a root written as `join` writes the directories above it can be
  const root = resolve(directory)
  const pathOf = (key: string): string => {
    if (!isBackupKey(key) || PARTIAL.test(key)) throw createError('backup-key-invalid')
    return join(root, ...key.split('/'))
  }
  const everyFile = (descend: (key: string) => boolean, wanted: (key: string) => boolean): string[] =>
    existsSync(root) ? filesBelow(root, '', descend, wanted) : []
  return freeze<BackupStore>({
    put: async (key, object, signal) => {
      const target = pathOf(key)
      mkdirSync(dirname(target), { recursive: true, mode: 0o700 })
      if (existsSync(target)) throw createError('backup-key-exists')
      const partial = `${target}.partial-${randomBytes(8).toString('hex')}`
      try {
        const hash = createHash('sha256')
        let size = 0
        const measure = new Transform({
          transform: (chunk: Buffer, _encoding, pass) => {
            size += chunk.length
            hash.update(chunk)
            pass(null, chunk)
          },
        })
        await pipeline(object.open(), measure, createWriteStream(partial, { flags: 'wx', mode: 0o600, flush: true }), { signal })
        if (size !== object.size || hash.digest('hex') !== object.sha256) throw createError('backup-object-mismatch')
        try {
          // why: a link fails on a key that exists, where a rename would replace the object under it
          link(partial, target)
        } catch (error) {
          throw (error as NodeJS.ErrnoException).code === 'EEXIST' ? createError('backup-key-exists') : error
        }
      } finally {
        rmSync(partial, { force: true })
      }
      flushDirectory(dirname(target))
    },
    get: async (key, signal) => {
      const target = pathOf(key)
      return statSync(target, { throwIfNoEntry: false })?.isFile() === true ? createReadStream(target, { signal }) : null
    },
    list: async (prefix, after) => {
      const found = everyFile(
        (key) => key.startsWith(prefix) || prefix.startsWith(key),
        (key) => key.startsWith(prefix) && (after === null || key > after) && isBackupKey(key) && !PARTIAL.test(key)
      ).sort((left, right) => (left < right ? -1 : 1))
      const objects = found.slice(0, PAGE).map((key) => {
        const file = statSync(join(root, ...key.split('/')))
        return freeze({ key, size: file.size, modifiedAt: floor(file.mtimeMs) })
      })
      return freeze({ objects, next: found.length > PAGE ? (found[PAGE - 1] as string) : null })
    },
    delete: async (key) => {
      const target = pathOf(key)
      rmSync(target, { force: true })
      removeEmptied(dirname(target), root)
    },
    abandon: async () => {
      for (const key of everyFile(
        () => true,
        (name) => PARTIAL.test(name)
      )) {
        rmSync(join(root, ...key.split('/')), { force: true })
      }
    },
  })
}
