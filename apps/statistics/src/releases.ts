import type { ServiceResponse } from '@hyperfrontend/server'
import type { FactsDocument } from './facts/facts'
import { dateParse } from '@hyperfrontend/immutable-api-utils/built-in-copy/date'
import { entries } from '@hyperfrontend/immutable-api-utils/built-in-copy/object'
import { jsonResponse } from '@hyperfrontend/server'

/** One version of a package as `GET /v1/releases` lists it. */
export interface ReleasedVersion {
  /** The version. */
  readonly version: string
  /** When npm says it was published, as an ISO timestamp. */
  readonly publishedAt: string
}

/** One tracked package as `GET /v1/releases` lists it. */
export interface PackageReleases {
  /** Full npm package name. */
  readonly package: string
  /** Every version its facts hold a publication time for, oldest first; none while nothing is known of it. */
  readonly versions: readonly ReleasedVersion[]
}

/** What `GET /v1/releases` answers with. */
export interface ReleasesAnswer {
  /** The answer's schema. */
  readonly schema: 1
  /** Every tracked package, in the order the settings list them. */
  readonly packages: readonly PackageReleases[]
}

// note: how long an answer may be reused: the facts change hourly at most
const MAX_AGE_SECONDS = 300

/**
 * Answers every version of every tracked package with the time npm published it, from the facts held in memory.
 *
 * @param packages - The tracked packages, in order.
 * @param facts - Each package's facts, by full name.
 * @returns The answer, reusable for five minutes.
 *
 * @example
 * ```typescript
 * route('GET', '/v1/releases', () => answerReleases(config.immutable.packages, held.facts))
 * ```
 */
export function answerReleases(packages: readonly string[], facts: ReadonlyMap<string, FactsDocument>): ServiceResponse {
  const answer: ReleasesAnswer = {
    schema: 1,
    packages: packages.map((name) => ({
      package: name,
      versions: entries(facts.get(name)?.published ?? {})
        .map(([version, publishedAt]) => ({ version, publishedAt }))
        // why: npm writes a time with or without its fraction of a second, and the two forms do not order as text
        .sort((left, right) => dateParse(left.publishedAt) - dateParse(right.publishedAt)),
    })),
  }
  return jsonResponse(200, answer, { 'Cache-Control': `public, max-age=${MAX_AGE_SECONDS}` })
}
