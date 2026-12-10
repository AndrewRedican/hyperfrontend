import type { Readable } from 'node:stream'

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
}
