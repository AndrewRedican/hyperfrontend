import type { ServiceResponse } from '@hyperfrontend/server'
import type { NewestSize } from './sizes/model'
import type { Held } from './state/held'
import { jsonResponse } from '@hyperfrontend/server'
import { lastMonth } from './downloads'
import { newestVerified } from './sizes/model'

/** One tracked package as `GET /v1/packages` lists it; every member null while nothing is known of it. */
export interface PackageEntry {
  /** Full npm package name. */
  readonly package: string
  /** The version `latest` names. */
  readonly version: string | null
  /** The manifest's `license`. */
  readonly license: string | null
  /** The manifest's `engines.node`. */
  readonly node: string | null
  /** The manifest's `sideEffects`: `false` where it declares none, `true` for anything else. */
  readonly sideEffects: boolean | null
  /** When that version was published, as an ISO timestamp. */
  readonly publishedAt: string | null
  /** Downloads over the last 30 counted days. */
  readonly downloads30: number | null
  /** The newest verified size report's version, analyser format and headline. */
  readonly size: NewestSize | null
  /** When its facts were last read from npm, as an ISO timestamp. */
  readonly checkedAt: string | null
}

/** The repository as `GET /v1/packages` lists it. */
export interface RepositoryEntry {
  /** How many stars it has. */
  readonly stars: number | null
  /** How many contributors `.all-contributorsrc` lists. */
  readonly contributors: number | null
  /** Its licence, as its host identifies it. */
  readonly license: string | null
  /** When its host was last asked, as an ISO timestamp. */
  readonly checkedAt: string | null
}

/** What `GET /v1/packages` answers with. */
export interface PackagesAnswer {
  /** The answer's schema. */
  readonly schema: 1
  /** Every tracked package, in the order the settings list them. */
  readonly packages: readonly PackageEntry[]
  /** The repository. */
  readonly repository: RepositoryEntry
}

// note: how long an answer may be reused: the facts change hourly at most
const MAX_AGE_SECONDS = 300

/**
 * Answers the list of every tracked package with what the service holds of it, and the repository's facts, from memory.
 *
 * @param packages - The tracked packages, in order.
 * @param held - What the service holds.
 * @returns The answer, reusable for five minutes.
 *
 * @example
 * ```typescript
 * route('GET', '/v1/packages', () => answerPackages(config.immutable.packages, held))
 * ```
 */
export function answerPackages(packages: readonly string[], held: Held): ServiceResponse {
  const repository = held.repository
  const answer: PackagesAnswer = {
    schema: 1,
    packages: packages.map((name) => {
      const facts = held.facts.get(name)
      return {
        package: name,
        version: facts?.version ?? null,
        license: facts?.license ?? null,
        node: facts?.node ?? null,
        sideEffects: facts?.sideEffects ?? null,
        publishedAt: facts?.published[facts.version] ?? null,
        downloads30: lastMonth(held.history, name),
        size: newestVerified(held.sizes.get(name)),
        checkedAt: facts?.checkedAt ?? null,
      }
    }),
    repository: {
      stars: repository?.stars ?? null,
      contributors: repository?.contributors ?? null,
      license: repository?.license ?? null,
      checkedAt: repository?.checkedAt ?? null,
    },
  }
  return jsonResponse(200, answer, { 'Cache-Control': `public, max-age=${MAX_AGE_SECONDS}` })
}
