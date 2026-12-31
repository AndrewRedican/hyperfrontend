import type { JsonValue } from '@hyperfrontend/server'
import type { Question, ReportKind } from '../contract/submissions'
import { isArray } from '@hyperfrontend/immutable-api-utils/built-in-copy/array'
import { isSafeInteger } from '@hyperfrontend/immutable-api-utils/built-in-copy/number'
import { freeze } from '@hyperfrontend/immutable-api-utils/built-in-copy/object'

/** Where a report stands with the operator. */
export type ReviewStatus = 'new' | 'reviewed' | 'dismissed'

/** Every status a report may stand at, in the order the operator's command lists them. */
export const REVIEW_STATUSES: readonly ReviewStatus[] = freeze(['new', 'reviewed', 'dismissed'])

/** A rating as it is kept. Nothing in it says who sent it. */
export type RatingDocument = {
  /** The question it answers. */
  readonly question: Question
  /** The page it is about, or `null` for the website as a whole. */
  readonly surface: string | null
  /** One to five stars. */
  readonly stars: number
  /** When it was received, in milliseconds since the epoch. */
  readonly at: number
}

/** A report as it is kept. */
export type ReportDocument = {
  /** A problem or a suggestion. */
  readonly kind: ReportKind
  /** The page it is about, or `null` for the website as a whole. */
  readonly surface: string | null
  /** What the visitor wrote. */
  readonly text: string
  /** The address the visitor gave, until it is past its days or the report is deleted; `null` when none was given or it was removed. */
  readonly contact: string | null
  /** When it was received, in milliseconds since the epoch. */
  readonly at: number
  /** Where it stands with the operator. */
  readonly status: ReviewStatus
  /** When the operator last set its status, or `null` while it is new and untouched. */
  readonly reviewedAt: number | null
  /** The SHA-256 digest, in hexadecimal, of the secret its visitor was given to delete it with; never the secret. */
  readonly keyDigest: string
}

// note: A SHA-256 digest as it is kept: 64 hexadecimal digits.
const DIGEST = /^[0-9a-f]{64}$/

/**
 * Reads a value as the members of an object.
 *
 * @param value - A stored JSON value.
 * @returns Its members, or `null` for anything but an object.
 */
function membersOf(value: JsonValue): Readonly<Record<string, JsonValue>> | null {
  return typeof value === 'object' && value !== null && !isArray(value) ? (value as Readonly<Record<string, JsonValue>>) : null
}

/**
 * Tells whether a value is a time: a whole number of milliseconds since the epoch.
 *
 * @param value - A stored member.
 * @returns `true` for a time.
 */
function isTime(value: JsonValue | undefined): boolean {
  return isSafeInteger(value) && (value as number) >= 0
}

/**
 * Tells whether a stored value is a rating.
 *
 * @param value - A stored JSON value.
 * @returns `true` for a rating.
 */
export function isRatingDocument(value: JsonValue): value is RatingDocument {
  const members = membersOf(value)
  return (
    members !== null &&
    (members['question'] === 'usefulness' || members['question'] === 'satisfaction') &&
    (members['surface'] === null || typeof members['surface'] === 'string') &&
    isSafeInteger(members['stars']) &&
    isTime(members['at'])
  )
}

/**
 * Tells whether a stored value is a report.
 *
 * @param value - A stored JSON value.
 * @returns `true` for a report.
 */
export function isReportDocument(value: JsonValue): value is ReportDocument {
  const members = membersOf(value)
  return (
    members !== null &&
    (members['kind'] === 'problem' || members['kind'] === 'suggestion') &&
    (members['surface'] === null || typeof members['surface'] === 'string') &&
    typeof members['text'] === 'string' &&
    (members['contact'] === null || typeof members['contact'] === 'string') &&
    isTime(members['at']) &&
    REVIEW_STATUSES.includes(members['status'] as ReviewStatus) &&
    (members['reviewedAt'] === null || isTime(members['reviewedAt'])) &&
    typeof members['keyDigest'] === 'string' &&
    DIGEST.test(members['keyDigest'])
  )
}
