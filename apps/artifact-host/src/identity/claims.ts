import type { ClaimMapper, Principal } from '@hyperfrontend/server/identity'
import type { IssuerSettings } from '../settings'
import { entries } from '@hyperfrontend/immutable-api-utils/built-in-copy/object'
import { pinnedClaimMapper } from '@hyperfrontend/server/identity'
import { DEFAULT_TOKEN_LIFETIME_MS, KEY_HOST, workloadReference } from '../settings'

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
  const ids = issuer.repositories.map(({ repositoryId }) => repositoryId)
  return pinnedClaimMapper({
    maxLifetimeMs: issuer.maxTokenLifetimeMs ?? DEFAULT_TOKEN_LIFETIME_MS,
    grants: issuer.repositories
      // why: a repository listed twice is who its first entry says, so a token that entry's grants refuse is not tried on another's
      .filter(({ repositoryId }, index) => ids.indexOf(repositoryId) === index)
      .flatMap(({ repositoryId, tenant, grants }) =>
        grants.map((grant) => ({
          claims: [
            { claim: issuer.repositoryClaim, value: repositoryId },
            ...entries(grant.claims).map(([claim, value]) => ({ claim, value })),
          ],
          subject: workloadReference(issuer.host, repositoryId, grant.name),
          tenant,
          roles: [grant.role],
          scopes: [],
        }))
      ),
  })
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
