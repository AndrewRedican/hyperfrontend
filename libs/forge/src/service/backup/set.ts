/* lint-disable workspace/lib-require-jsdoc-example */
import type { BackupBody, BackupObject, BackupStore } from './store'
import { createHash } from 'node:crypto'
import { createReadStream } from 'node:fs'
import { Readable } from 'node:stream'
import { isArray } from '@hyperfrontend/immutable-api-utils/built-in-copy/array'
import { createDate, dateUTC } from '@hyperfrontend/immutable-api-utils/built-in-copy/date'
import { createError } from '@hyperfrontend/immutable-api-utils/built-in-copy/error'
import { parse } from '@hyperfrontend/immutable-api-utils/built-in-copy/json'
import { max } from '@hyperfrontend/immutable-api-utils/built-in-copy/math'
import { isSafeInteger } from '@hyperfrontend/immutable-api-utils/built-in-copy/number'
import { freeze } from '@hyperfrontend/immutable-api-utils/built-in-copy/object'
import { isBackupKey } from './store'

/** An object a manifest names: where it is, and what its bytes must be. */
export interface StoredObject {
  /** Its key in the backup store. */
  readonly key: string
  /** Its size in bytes. */
  readonly size: number
  /** Its SHA-256, in lower-case hexadecimal. */
  readonly sha256: string
}

/** One repository of a set. */
export interface ManifestRepository {
  /** The repository's id. */
  readonly id: string
  /** Its path, `<namespace>/<name>`. */
  readonly path: string
  /** Who may read it without a collaborator entry. */
  readonly visibility: 'public' | 'private'
  /** The branch its `HEAD` names. */
  readonly defaultBranch: string
  /** The SHA-256 of its refs as the bundle lists them, or `null` for a repository with no ref. */
  readonly heads: string | null
  /** Its bundle, or `null` for a repository with no ref. */
  readonly bundle: StoredObject | null
}

/** A set's manifest, written last: a set is complete when, and only when, it has one. */
export interface BackupManifest {
  /** Always 1. */
  readonly schema: 1
  /** The set's id. */
  readonly set: string
  /** When its turn started, in milliseconds since the epoch. */
  readonly startedAt: number
  /** When its last object but this one was written. */
  readonly endedAt: number
  /** Every repository in it, in path order. */
  readonly repositories: readonly ManifestRepository[]
  /** The database's copy, or `null` for a set made on stores that cannot copy themselves. */
  readonly database: StoredObject | null
}

/** A file's size and digest, read once. */
export interface Measured {
  /** Its size in bytes. */
  readonly size: number
  /** Its SHA-256, in lower-case hexadecimal. */
  readonly sha256: string
}

/** A set id: 17 digits, `YYYYMMDDHHMMSSmmm`, in UTC. */
export const SET_ID = /^[0-9]{17}$/

// note: The most bytes a manifest may be: 100,000 repositories take about 40 MiB.
export const MANIFEST_BYTES = 268435456

// note: The last millisecond a set id of 17 digits names, 9999-12-31T23:59:59.999Z: a later time is written with a year of six digits.
const LAST_SET_TIME = 253402300799999

const HEX_64 = /^[0-9a-f]{64}$/
const REPOSITORY_ID = /^[0-9a-f]{32}$/

/** The keys of a set, each under a prefix of its own so that finding the sets never lists their objects. */
export const SET_KEYS = /*#__PURE__*/ freeze({
  /** The prefix of every marker. */
  markers: 'started/',
  /** The prefix of every manifest. */
  manifests: 'manifests/',
  /**
   * The marker of a set, written first.
   *
   * @param set - The set's id.
   * @returns The key.
   */
  marker: (set: string): string => `started/${set}`,
  /**
   * The manifest of a set, written last.
   *
   * @param set - The set's id.
   * @returns The key.
   */
  manifest: (set: string): string => `manifests/${set}.json`,
  /**
   * The prefix of a set's objects.
   *
   * @param set - The set's id.
   * @returns The prefix, ending in a slash.
   */
  objects: (set: string): string => `sets/${set}/`,
  /**
   * The bundle of a repository in a set.
   *
   * @param set - The set's id.
   * @param repository - The repository's id.
   * @returns The key.
   */
  bundle: (set: string, repository: string): string => `sets/${set}/repositories/${repository}.bundle`,
  /**
   * The database's copy in a set.
   *
   * @param set - The set's id.
   * @returns The key.
   */
  database: (set: string): string => `sets/${set}/forge.db`,
})

/**
 * Reads a set id as the time it names.
 *
 * @param set - A set id.
 * @returns The time, in milliseconds since the epoch.
 */
export function setTimeOf(set: string): number {
  const part = (from: number, to: number): number => Number(set.slice(from, to))
  return dateUTC(part(0, 4), part(4, 6) - 1, part(6, 8), part(8, 10), part(10, 12), part(12, 14), part(14, 17))
}

/**
 * Names a turn's set: the later of the turn's start and one millisecond after the newest set the store holds, so two turns in one
 * millisecond, or a clock set back, never write under the keys of a set that exists. The id orders sets and says nothing else.
 *
 * @param startedAt - When the turn started, in milliseconds since the epoch.
 * @param newest - The newest set id the store holds, or `null` for none.
 * @returns The id, 17 digits in UTC; rejects with `backup-set-id-exhausted` when the newest set is of the last millisecond an id names.
 */
export function nextSetId(startedAt: number, newest: string | null): string {
  const time = newest === null ? startedAt : max(startedAt, setTimeOf(newest) + 1)
  // why: a marker of the year 9999, as a damaged or hostile store may hold, leaves no later id, and an id of 19 digits is no set's
  if (time > LAST_SET_TIME) throw createError('backup-set-id-exhausted')
  return createDate(time)
    .toISOString()
    .replace(/[^0-9]/g, '')
}

/**
 * Hashes a repository's refs as a bundle lists them, or as `for-each-ref` prints them with the object id first: the lines
 * `<object id> <ref>` of every ref under `refs/`, in byte order, each ended by a line feed. `HEAD` is left out, since the default branch
 * a manifest records sets it.
 *
 * @param listing - What Git printed, a ref a line.
 * @returns The SHA-256, in lower-case hexadecimal.
 */
export function headsDigest(listing: string): string {
  const hash = createHash('sha256')
  const lines = listing
    .split(/\r?\n/)
    .filter((line) => line.slice(line.indexOf(' ') + 1).startsWith('refs/'))
    .map((line) => Buffer.from(`${line}\n`))
    .sort((left, right) => left.compare(right))
  for (const line of lines) hash.update(line)
  return hash.digest('hex')
}

/**
 * Tells whether a value is a time a set can have: whole milliseconds from the epoch to the last a set id names, so a day and a month
 * can be read from it.
 *
 * @param value - Anything a manifest held.
 * @returns `true` for such a time.
 */
function isSetTime(value: unknown): value is number {
  return isSafeInteger(value) && (value as number) >= 0 && (value as number) <= LAST_SET_TIME
}

/**
 * Tells whether a value names a stored object: a key the store takes, a size, and a digest.
 *
 * @param value - Anything a manifest held.
 * @returns `true` for a stored object.
 */
function isStoredObject(value: unknown): value is StoredObject {
  const { key, size, sha256 } = (value ?? {}) as Readonly<Record<string, unknown>>
  return typeof key === 'string' && isBackupKey(key) && isSafeInteger(size) && typeof sha256 === 'string' && HEX_64.test(sha256)
}

/**
 * Tells whether a value is a manifest's entry for a repository. The id is held to its form, since a restore names a directory by it.
 *
 * @param value - Anything a manifest held.
 * @returns `true` for an entry.
 */
function isManifestRepository(value: unknown): value is ManifestRepository {
  const { id, path, visibility, defaultBranch, heads, bundle } = (value ?? {}) as Readonly<Record<string, unknown>>
  return (
    typeof id === 'string' &&
    REPOSITORY_ID.test(id) &&
    typeof path === 'string' &&
    (visibility === 'public' || visibility === 'private') &&
    typeof defaultBranch === 'string' &&
    (heads === null || (typeof heads === 'string' && HEX_64.test(heads))) &&
    (bundle === null || isStoredObject(bundle))
  )
}

/**
 * Reads a manifest's text, trusting nothing of it: a restore reads what any holder of the backup store could have written.
 *
 * @param text - The manifest's bytes as text.
 * @returns The manifest, or `null` for anything that is not one.
 */
export function readManifest(text: string): BackupManifest | null {
  let value: unknown
  try {
    value = parse(text)
  } catch {
    return null
  }
  const { schema, set, startedAt, endedAt, repositories, database } = (value ?? {}) as Readonly<Record<string, unknown>>
  return schema === 1 &&
    typeof set === 'string' &&
    SET_ID.test(set) &&
    isSetTime(startedAt) &&
    isSetTime(endedAt) &&
    isArray(repositories) &&
    repositories.every(isManifestRepository) &&
    (database === null || isStoredObject(database))
    ? (value as BackupManifest)
    : null
}

/**
 * Reads a stream whole, up to a bound.
 *
 * @param stream - What a store's `get` answered.
 * @param most - The most bytes it may hold.
 * @returns Its bytes, or `null` past the bound, with the stream ended unread.
 */
export async function bytesOf(stream: Readable, most: number): Promise<Buffer | null> {
  const chunks: Buffer[] = []
  let size = 0
  for await (const chunk of stream) {
    size += (chunk as Buffer).length
    if (size > most) return null
    chunks.push(chunk as Buffer)
  }
  return Buffer.concat(chunks)
}

/**
 * Reads a set's manifest from a store.
 *
 * @param store - The backup store.
 * @param set - The set's id.
 * @param signal - What cuts the read short.
 * @returns The manifest, or `null` when the set has none, or one that is no manifest of that set, or one past `MANIFEST_BYTES`.
 */
export async function fetchManifest(store: BackupStore, set: string, signal: AbortSignal): Promise<BackupManifest | null> {
  const stream = await store.get(SET_KEYS.manifest(set), signal)
  if (stream === null) return null
  const bytes = await bytesOf(stream, MANIFEST_BYTES)
  if (bytes === null) return null
  const manifest = readManifest(bytes.toString('utf8'))
  return manifest?.set === set ? manifest : null
}

/**
 * Lists every object under a prefix, a page at a time.
 *
 * @param store - The backup store.
 * @param prefix - What every listed key starts with.
 * @param signal - What cuts the listing short.
 * @returns The objects, in key order.
 */
export async function everyObject(store: BackupStore, prefix: string, signal: AbortSignal): Promise<readonly BackupObject[]> {
  const objects: BackupObject[] = []
  let after: string | null = null
  do {
    const page = await store.list(prefix, after, signal)
    objects.push(...page.objects)
    after = page.next
  } while (after !== null)
  return objects
}

/**
 * Lists the ids of the sets a store holds under one of the two prefixes that hold an object a set.
 *
 * @param objects - A listing of markers or of manifests.
 * @param prefix - The prefix they were listed under.
 * @param ending - What follows the id in a key: nothing for a marker, `.json` for a manifest.
 * @returns The ids, in order, each with the time the store wrote its object; a key that holds no set id is left out.
 */
export function setsOf(objects: readonly BackupObject[], prefix: string, ending: string): readonly (readonly [string, number])[] {
  return objects.flatMap((object) => {
    const set = object.key.slice(prefix.length, object.key.length - ending.length)
    return object.key.endsWith(ending) && SET_ID.test(set) ? [[set, object.modifiedAt] as const] : []
  })
}

/**
 * Reads a file once for its size and its digest.
 *
 * @param path - Where the bundle or the database's copy was written.
 * @returns What its bytes are.
 */
export async function measureFile(path: string): Promise<Measured> {
  const hash = createHash('sha256')
  let size = 0
  for await (const chunk of createReadStream(path)) {
    size += (chunk as Buffer).length
    hash.update(chunk as Buffer)
  }
  return freeze({ size, sha256: hash.digest('hex') })
}

/**
 * Builds what `put` is given for a file.
 *
 * @param path - Where the bundle or the database's copy was written.
 * @param measured - Its size and digest.
 * @returns The body, which opens the file anew for each attempt or part.
 */
export function fileBody(path: string, measured: Measured): BackupBody {
  return freeze({
    open: (start = 0, end = measured.size) => (start < end ? createReadStream(path, { start, end: end - 1 }) : Readable.from([])),
    size: measured.size,
    sha256: measured.sha256,
  })
}

/**
 * Builds what `put` is given for bytes held in memory: a marker, a manifest.
 *
 * @param bytes - The object's bytes.
 * @returns What `put` takes, opening the same bytes for each attempt.
 */
export function memoryBody(bytes: Buffer): BackupBody {
  return freeze({
    open: (start = 0, end = bytes.length) => Readable.from([bytes.subarray(start, end)]),
    size: bytes.length,
    sha256: createHash('sha256').update(bytes).digest('hex'),
  })
}
