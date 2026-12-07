import type { ServiceResponse } from '@hyperfrontend/server'
import { jsonResponse } from '@hyperfrontend/server'

/** A refusal a handler answers: its code, and the part of the request it names, never a value from it. */
export type RefusalDocument = {
  /** Always 1. */
  readonly schema: 1
  /** What was refused, as a client acts on it. */
  readonly code: string
  /** The part of the request at fault, such as `range`, `tarball` or `files[3].sha256`, or null. */
  readonly member: string | null
}

/** What a publish answers: 201 when it created the release, 200 when the release was held. */
export type PublishDocument = {
  /** Always 1. */
  readonly schema: 1
  /** Whether this request stored the release. */
  readonly applied: boolean
  /** The name it was published under. */
  readonly name: string
  /** The package its manifest names. */
  readonly package: string
  /** Its version. */
  readonly version: string
  /** The SHA-256 of its manifest's bytes. */
  readonly release: string
  /** The SHA-256 of the tarball the host holds, which is the first one uploaded. */
  readonly tarball: string
  /** How many files its manifest lists. */
  readonly files: number
  /** The sum of their sizes. */
  readonly bytes: number
}

/** One release of a list. */
export type ListedRelease = {
  /** Its version. */
  readonly version: string
  /** The package its manifest names, recorded when it was published. */
  readonly package: string
  /** The SHA-256 of its manifest's bytes. */
  readonly release: string
  /** The SHA-256 of its tarball. */
  readonly tarball: string
  /** Who may read it. */
  readonly visibility: 'public' | 'private'
  /** When the host stored it. */
  readonly receivedAt: number
}

/** A page of the releases of a name, newest first. */
export type ReleaseListDocument = {
  /** Always 1. */
  readonly schema: 1
  /** The name. */
  readonly name: string
  /** At most 100 releases. */
  readonly releases: readonly ListedRelease[]
  /** The version to pass as `after` for the next page, or null where none follows. */
  readonly next: string | null
}

/** The highest version a range admits among the releases a caller may read. */
export type SelectionDocument = {
  /** Always 1. */
  readonly schema: 1
  /** The name. */
  readonly name: string
  /** The package its manifest names. */
  readonly package: string
  /** The version chosen. */
  readonly version: string
  /** The SHA-256 of its manifest's bytes. */
  readonly release: string
  /** The SHA-256 of its tarball. */
  readonly tarball: string
}

// note: A refusal is the caller's own and is never kept by a cache.
const UNCACHED = { 'Cache-Control': 'no-store' }

/**
 * Answers a refusal: its status, and `{ schema, code, member }` that no cache keeps.
 *
 * @param status - The status of the answer.
 * @param code - What was refused.
 * @param member - The part of the request at fault, or null.
 * @param headers - Headers laid over the defaults, such as `Retry-After`.
 * @returns The response.
 *
 * @example Refusing a malformed range
 * ```typescript
 * refusal(400, 'invalid', 'range').status // => 400
 * ```
 */
export function refusal(
  status: number,
  code: string,
  member: string | null,
  headers: Readonly<Record<string, string>> = {}
): ServiceResponse {
  return jsonResponse(status, { schema: 1, code, member } satisfies RefusalDocument, { ...UNCACHED, ...headers })
}
