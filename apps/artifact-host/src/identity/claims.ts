import type { ClaimMapper, Principal } from '@hyperfrontend/server/identity'
import type { IssuerSettings } from '../settings'
import { isSafeInteger } from '@hyperfrontend/immutable-api-utils/built-in-copy/number'
import { entries } from '@hyperfrontend/immutable-api-utils/built-in-copy/object'
import { DEFAULT_TOKEN_LIFETIME_MS, KEY_HOST, workloadReference } from '../settings'

// note: The longest claim read as text; a longer one matches nothing.
const LONGEST_CLAIM = 1024

/**
 * Reads a claim as text: a text as it is, a whole number as its digits. An issuer may write an id as either.
 *
 * @param value - The claim as the token's JSON gave it.
 * @returns The text, or null for a claim that is missing, empty, too long or of another type.
 *
 * @example Reading an id an issuer writes as a number
 * ```typescript
 * claimText(1137650466) // => '1137650466'
 * claimText('refs/heads/main') // => 'refs/heads/main'
 * claimText({ id: 7 }) // => null
 * ```
 */
export function claimText(value: unknown): string | null {
  const text = isSafeInteger(value) ? `${value as number}` : value
  return typeof text === 'string' && text.length >= 1 && text.length <= LONGEST_CLAIM ? text : null
}

/**
 * Builds the mapping of one issuer's verified claims to who is calling: the repository by its immutable id, then the first grant whose every
 * pinned claim, read as text, equals its pin. The caller's tenant is the repository's, its subject is its reference, and its one role is the
 * grant's. A token without a numeric `iat`, one that lives longer than the issuer allows, and one that matches no repository or no grant map
 * to nobody.
 *
 * @param issuer - The issuer's settings.
 * @returns The mapping, for the kernel's token verifier.
 *
 * @example Mapping the token of the job that publishes the shells
 * ```typescript
 * import config from '../../service.config'
 *
 * const mapClaims = claimMapper(config.immutable.issuers[0])
 * // claims: repository_id 1137650466, ref refs/heads/main, the main definition, environment artifact-host
 * // => { tenant: 'hyperfrontend', subject: 'github:1137650466:shells', roles: ['releases:publish'], scopes: [] }
 * ```
 */
export function claimMapper(issuer: IssuerSettings): ClaimMapper {
  const longestMs = issuer.maxTokenLifetimeMs ?? DEFAULT_TOKEN_LIFETIME_MS
  return (claims) => {
    const { iat, exp } = claims
    if (typeof iat !== 'number' || ((exp as number) - iat) * 1000 > longestMs) {
      return null
    }
    const repositoryId = claimText(claims[issuer.repositoryClaim])
    const repository = issuer.repositories.find((candidate) => candidate.repositoryId === repositoryId)
    const grant = repository?.grants.find((candidate) =>
      entries(candidate.claims).every(([claim, pin]) => claimText(claims[claim]) === pin)
    )
    if (repository === undefined || grant === undefined) {
      return null
    }
    return {
      tenant: repository.tenant,
      subject: workloadReference(issuer.host, repository.repositoryId, grant.name),
      roles: [grant.role],
      scopes: [],
    }
  }
}

/**
 * Answers how the settings name a caller: a workload by its subject, which this service's mapping builds as `<host>:<repositoryId>:<grant>`,
 * and a key as `key:<name>`. A host is never named `key`, so the two kinds never collide.
 *
 * @param principal - The caller, as an identity step handed it over.
 * @returns The reference a name's `publishers` or `readers` list it under.
 *
 * @example The reference of a service key
 * ```typescript
 * declare const principal: Principal // the key named local
 *
 * callerReference(principal) // => 'key:local'
 * ```
 */
export function callerReference(principal: Principal): string {
  return principal.credential.kind === 'key' ? `${KEY_HOST}:${principal.subject}` : principal.subject
}
