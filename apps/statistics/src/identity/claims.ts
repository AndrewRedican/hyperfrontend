import type { ClaimMapper, TokenIssuer } from '@hyperfrontend/server/identity'
import type { IssuerSettings } from '../settings'
import { isSafeInteger } from '@hyperfrontend/immutable-api-utils/built-in-copy/number'
import { TENANT } from '../state/documents'

/** The longest a token may live, from its `iat` to its `exp`, in milliseconds: ten minutes. */
export const LONGEST_TOKEN_MS = 600000

// note: the longest claim read as text; a longer one matches nothing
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
 * claimText({ id: 7 }) // => null
 * ```
 */
export function claimText(value: unknown): string | null {
  const text = isSafeInteger(value) ? `${value as number}` : value
  return typeof text === 'string' && text.length >= 1 && text.length <= LONGEST_CLAIM ? text : null
}

/**
 * Builds the mapping of one issuer's verified claims to who is calling: the repository by its immutable id, then the first grant whose ref
 * and definition claims equal its pins, whole. The caller's subject is `<host>:<repositoryId>:<grant>`, built from the settings alone, and
 * its one role is the grant's. A token without a numeric `iat`, one that lives longer than ten minutes, and one that matches no repository or
 * no grant map to nobody.
 *
 * @param issuer - The issuer's settings.
 * @returns The mapping, for the kernel's token verifier.
 *
 * @example Mapping the token of a main run's job
 * ```typescript
 * import config from '../../service.config'
 *
 * const mapClaims = claimMapper(config.immutable.issuers[0])
 * // claims: repository_id 1137650466, ref refs/heads/main, job_workflow_ref of ci-main.yml at refs/heads/main
 * // => { tenant: 'statistics', subject: 'github:1137650466:main', roles: ['sizes:write'], scopes: [] }
 * ```
 */
export function claimMapper(issuer: IssuerSettings): ClaimMapper {
  return (claims) => {
    const { iat, exp } = claims
    if (typeof iat !== 'number' || ((exp as number) - iat) * 1000 > LONGEST_TOKEN_MS) return null
    const repositoryId = claimText(claims[issuer.repositoryClaim])
    const repository = issuer.repositories.find((candidate) => candidate.repositoryId === repositoryId)
    const grant = repository?.grants.find(
      (candidate) =>
        claimText(claims[candidate.refClaim]) === candidate.refPattern &&
        claimText(claims[candidate.definitionClaim]) === candidate.definitionPattern
    )
    if (repository === undefined || grant === undefined) return null
    return { tenant: TENANT, subject: `${issuer.host}:${repository.repositoryId}:${grant.name}`, roles: [grant.role], scopes: [] }
  }
}

/**
 * The issuers as the kernel's token verifier takes them.
 *
 * @param issuers - The issuers' settings.
 * @returns Each issuer with its mapping.
 *
 * @example
 * ```typescript
 * createTokenVerifier({ issuers: tokenIssuers(config.immutable.issuers) })
 * ```
 */
export function tokenIssuers(issuers: readonly IssuerSettings[]): TokenIssuer[] {
  return issuers.map((issuer) => ({
    issuer: issuer.issuer,
    audience: issuer.audience,
    jwksUri: issuer.jwksUri,
    mapClaims: claimMapper(issuer),
  }))
}
