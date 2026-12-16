import type { ClaimMapper, TokenIssuer } from '@hyperfrontend/server/identity'
import type { IssuerSettings } from '../settings'
import { pinnedClaimMapper } from '@hyperfrontend/server/identity'
import { TENANT } from '../state/documents'

/** The longest a token may live, from its `iat` to its `exp`, in milliseconds: ten minutes. */
export const LONGEST_TOKEN_MS = 600000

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
  const ids = issuer.repositories.map(({ repositoryId }) => repositoryId)
  return pinnedClaimMapper({
    maxLifetimeMs: LONGEST_TOKEN_MS,
    grants: issuer.repositories
      // why: a repository listed twice is who its first entry says, so a token that entry's grants refuse is not tried on another's
      .filter(({ repositoryId }, index) => ids.indexOf(repositoryId) === index)
      .flatMap(({ repositoryId, grants }) =>
        grants.map((grant) => ({
          claims: [
            { claim: issuer.repositoryClaim, value: repositoryId },
            { claim: grant.refClaim, value: grant.refPattern },
            { claim: grant.definitionClaim, value: grant.definitionPattern },
          ],
          subject: `${issuer.host}:${repositoryId}:${grant.name}`,
          tenant: TENANT,
          roles: [grant.role],
          scopes: [],
        }))
      ),
  })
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
