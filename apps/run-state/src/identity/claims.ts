import type { ClaimMapper, PinnedClaimMapper } from '@hyperfrontend/server/identity'
import type { GrantSettings, IssuerSettings } from '../settings'
import type { ClaimMatcher } from './patterns'
import { isRunStateName } from '@hyperfrontend/forge/runs'
import { claimText, pinnedClaimMapper } from '@hyperfrontend/server/identity'
import { DEFAULT_TOKEN_LIFETIME_MS } from '../settings'
import { compilePattern } from './patterns'

/** A grant with what a token must pass for it: the pin of its repository, then its two patterns. */
interface CompiledGrant {
  /** Answers the grant's caller for a token of its repository that lives no longer than it may. */
  readonly callerOf: PinnedClaimMapper
  /** The grant as the settings write it. */
  readonly grant: GrantSettings
  /** The test of the ref claim. */
  readonly ref: ClaimMatcher
  /** The test of the definition claim. */
  readonly definition: ClaimMatcher
}

// note: A commit's id, as the header of a run must write it.
const OBJECT_ID = /^(?:[0-9a-f]{40}|[0-9a-f]{64})$/

/**
 * Answers the subject of a workload a grant matched: the host, the repository's immutable id and the grant's name.
 * It is built from settings alone, so no token can produce a subject of its own choosing.
 *
 * @param host - The service's name for the CI host.
 * @param repositoryId - The issuer's immutable id of the repository.
 * @param grant - The grant's name.
 * @returns `<host>:<repositoryId>:<grant>`.
 *
 * @example Naming the workload of a main run
 * ```typescript
 * grantSubject('github', '1137650466', 'main') // => 'github:1137650466:main'
 * ```
 */
export function grantSubject(host: string, repositoryId: string, grant: string): string {
  return `${host}:${repositoryId}:${grant}`
}

/**
 * Tries one grant on a token's claims.
 *
 * @param compiled - The grant and its tests.
 * @param claims - The verified claims.
 * @returns The scopes the grant adds to the run's own (the change request its ref names, the commit it carries), or null for a token the grant does not match.
 */
function grantScopes(compiled: CompiledGrant, claims: Readonly<Record<string, unknown>>): string[] | null {
  const { grant, ref, definition } = compiled
  const matched = ref(claimText(claims[grant.refClaim]) ?? '')
  if (matched === null || definition(claimText(claims[grant.definitionClaim]) ?? '') === null) {
    return null
  }
  const commit = grant.commitClaim === null ? null : claimText(claims[grant.commitClaim])
  if (grant.commitClaim !== null && (commit === null || !OBJECT_ID.test(commit))) {
    return null
  }
  return [...(matched.change === null ? [] : [`change:${matched.change}`]), ...(commit === null ? [] : [`commit:${commit}`])]
}

/**
 * Builds the mapping of one issuer's verified claims to who is writing: the repository by its immutable id, then the first grant whose ref and
 * definition patterns match. The caller's tenant is the repository's, its subject names the grant, its one role is the grant's, and its scopes
 * name the run and the try it may write, the change request its ref names and the commit it carries. A token that lives longer than the issuer
 * allows, that has no `iat`, or that matches no repository or no grant maps to nobody.
 *
 * @param issuer - The issuer's settings.
 * @returns The mapping, for the kernel's token verifier.
 *
 * @example Mapping the token of a main run's job
 * ```typescript
 * import config from '../../service.config'
 *
 * const mapClaims = claimMapper(config.immutable.issuers[0])
 * // claims: repository_id 1137650466, run_id 8127, run_attempt 2, ref refs/heads/main, the main definition, a sha
 * // => { tenant: 'hyperfrontend', subject: 'github:1137650466:main', roles: ['runs:main'], scopes: ['run:github/8127:2', 'commit:<sha>'] }
 * ```
 */
export function claimMapper(issuer: IssuerSettings): ClaimMapper {
  const ids = issuer.repositories.map(({ repositoryId }) => repositoryId)
  const grants: readonly CompiledGrant[] = issuer.repositories
    // why: a repository listed twice is who its first entry says, so a token that entry's grants refuse is not tried on another's
    .filter(({ repositoryId }, index) => ids.indexOf(repositoryId) === index)
    .flatMap(({ repositoryId, tenant, grants: granted }) =>
      granted.map((grant) => ({
        grant,
        callerOf: pinnedClaimMapper({
          maxLifetimeMs: issuer.maxTokenLifetimeMs ?? DEFAULT_TOKEN_LIFETIME_MS,
          grants: [
            {
              claims: [{ claim: issuer.repositoryClaim, value: repositoryId }],
              subject: grantSubject(issuer.host, repositoryId, grant.name),
              tenant,
              roles: [grant.role],
              scopes: [],
            },
          ],
        }),
        ref: compilePattern(grant.refPattern),
        definition: compilePattern(grant.definitionPattern),
      }))
    )
  return (claims) => {
    const run = claimText(claims[issuer.runClaim]) ?? ''
    const attempt = issuer.attemptClaim === null ? '*' : (claimText(claims[issuer.attemptClaim]) ?? '')
    if (!isRunStateName('run', run) || (issuer.attemptClaim !== null && !isRunStateName('attempt', attempt))) {
      return null
    }
    for (const compiled of grants) {
      const caller = compiled.callerOf(claims)
      const scopes = caller === null ? null : grantScopes(compiled, claims)
      if (caller !== null && scopes !== null) {
        return { ...caller, scopes: [`run:${issuer.host}/${run}:${attempt}`, ...scopes] }
      }
    }
    return null
  }
}
