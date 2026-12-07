import type { JsonValue } from '@hyperfrontend/server'
import { isArray } from '@hyperfrontend/immutable-api-utils/built-in-copy/array'
import { stringify } from '@hyperfrontend/immutable-api-utils/built-in-copy/json'
import { isSafeInteger } from '@hyperfrontend/immutable-api-utils/built-in-copy/number'
import { keys } from '@hyperfrontend/immutable-api-utils/built-in-copy/object'

/** A release as list, select and the count need it, under `releases/<name>/<version>`: the commit of a publish. */
export type ReleaseSummary = {
  /** Always 1. */
  readonly schema: 1
  /** The release's version. */
  readonly version: string
  /** The package its manifest names, recorded when it was published. */
  readonly package: string
  /** The SHA-256 of its manifest's bytes. */
  readonly release: string
  /** The SHA-256 of the tarball the host holds for it. */
  readonly tarball: string
  /** Who may read it, recorded when it was published. */
  readonly visibility: 'public' | 'private'
  /** How many files its manifest lists. */
  readonly files: number
  /** The sum of their sizes. */
  readonly bytes: number
  /** The size of its manifest. */
  readonly manifestSize: number
  /** The size of its tarball. */
  readonly tarballSize: number
  /** When the host stored it, on the service's clock. */
  readonly receivedAt: number
}

/** One listed path of a release, under `paths/<release>/<sha256 of the path>`: read only where a file is served. */
export type PathDocument = {
  /** Always 1. */
  readonly schema: 1
  /** The path as the manifest lists it. */
  readonly path: string
  /** Its size. */
  readonly size: number
  /** The SHA-256 of its bytes, under which its blob is held. */
  readonly sha256: string
}

/** Which release a digest names, under `digests/<release>`. */
export type DigestPointer = {
  /** Always 1. */
  readonly schema: 1
  /** The name the release was published under. */
  readonly name: string
  /** Its version. */
  readonly version: string
}

/** The bytes of every blob a tenant holds, counted once and never lower than the truth, under `usage/bytes`. */
export type UsageDocument = {
  /** Always 1. */
  readonly schema: 1
  /** The bytes. */
  readonly bytes: number
}

/** The most bytes a summary or a path document weighs as JSON in UTF-8. */
export const MAX_DOCUMENT_BYTES = 768

// note: A SHA-256 as the documents hold one.
const SHA256 = /^[0-9a-f]{64}$/

/**
 * Tells whether a value is a record with exactly the members given.
 *
 * @param value - A stored value.
 * @param members - The members it must hold, and no other.
 * @returns `true` for such a record.
 */
function isShaped(value: JsonValue, members: readonly string[]): value is Readonly<Record<string, JsonValue>> {
  return (
    typeof value === 'object' &&
    value !== null &&
    !isArray(value) &&
    keys(value).length === members.length &&
    members.every((member) => member in value) &&
    (value as Readonly<Record<string, JsonValue>>)['schema'] === 1
  )
}

/**
 * Tells whether a value is a count: a whole number of at least zero.
 *
 * @param value - A member of a stored value.
 * @returns `true` for a count.
 */
function isCount(value: JsonValue | undefined): boolean {
  return isSafeInteger(value) && (value as number) >= 0
}

/**
 * Tells whether a stored value is a release's summary.
 *
 * @param value - The value the store holds.
 * @returns `true` for a summary as the host writes one.
 *
 * @example A summary's guard on a value of another shape
 * ```typescript
 * isReleaseSummary({ schema: 1, bytes: 0 }) // => false
 * ```
 */
export function isReleaseSummary(value: JsonValue): value is ReleaseSummary {
  return (
    isShaped(value, [
      'schema',
      'version',
      'package',
      'release',
      'tarball',
      'visibility',
      'files',
      'bytes',
      'manifestSize',
      'tarballSize',
      'receivedAt',
    ]) &&
    typeof value['version'] === 'string' &&
    typeof value['package'] === 'string' &&
    SHA256.test(`${value['release']}`) &&
    SHA256.test(`${value['tarball']}`) &&
    (value['visibility'] === 'public' || value['visibility'] === 'private') &&
    ['files', 'bytes', 'manifestSize', 'tarballSize', 'receivedAt'].every((member) => isCount(value[member]))
  )
}

/**
 * Tells whether a stored value is a path document.
 *
 * @param value - The value the store holds.
 * @returns `true` for a path document as the host writes one.
 *
 * @example A path document
 * ```typescript
 * isPathDocument({ schema: 1, path: 'index.mjs', size: 12, sha256: '0'.repeat(64) }) // => true
 * ```
 */
export function isPathDocument(value: JsonValue): value is PathDocument {
  return (
    isShaped(value, ['schema', 'path', 'size', 'sha256']) &&
    typeof value['path'] === 'string' &&
    isCount(value['size']) &&
    SHA256.test(`${value['sha256']}`)
  )
}

/**
 * Tells whether a stored value is a digest's pointer.
 *
 * @param value - The value the store holds.
 * @returns `true` for a pointer as the host writes one.
 *
 * @example A pointer
 * ```typescript
 * isDigestPointer({ schema: 1, name: 'demo-clock-shell', version: '0.3.0' }) // => true
 * ```
 */
export function isDigestPointer(value: JsonValue): value is DigestPointer {
  return isShaped(value, ['schema', 'name', 'version']) && typeof value['name'] === 'string' && typeof value['version'] === 'string'
}

/**
 * Tells whether a stored value is a tenant's count of bytes.
 *
 * @param value - The value the store holds.
 * @returns `true` for a count as the host writes one.
 *
 * @example A count
 * ```typescript
 * isUsageDocument({ schema: 1, bytes: 680960 }) // => true
 * ```
 */
export function isUsageDocument(value: JsonValue): value is UsageDocument {
  return isShaped(value, ['schema', 'bytes']) && isCount(value['bytes'])
}

/**
 * Measures a document as the store writes it: its JSON in UTF-8.
 *
 * @param document - A summary, a path document or any value the store would hold.
 * @returns Its bytes.
 *
 * @example The weight of a pointer
 * ```typescript
 * documentBytes({ schema: 1, name: 'a', version: '1.0.0' }) // => 42
 * ```
 */
export function documentBytes(document: unknown): number {
  return Buffer.byteLength(stringify(document), 'utf8')
}
