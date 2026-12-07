import type { Principal, TokenIssuer } from '@hyperfrontend/server/identity'
import type { ArtifactHostSettings, NameSettings, TenantSettings } from '../settings'
import { createMap } from '@hyperfrontend/immutable-api-utils/built-in-copy/map'
import { freeze } from '@hyperfrontend/immutable-api-utils/built-in-copy/object'
import { DEFAULT_TOKEN_LIFETIME_MS } from '../settings'
import { callerReference, claimMapper } from './claims'

/** What the settings say of who may publish and read what, ready for a request. */
export interface Trust {
  /** The issuers, for the kernel's token verifier. */
  readonly issuers: readonly TokenIssuer[]
  /** Finds a tenant of the current settings, or null. */
  tenant(tenant: string): TenantSettings | null
  /** Finds a name of a tenant of the current settings, or null where either is not there. */
  name(tenant: string, name: string): NameSettings | null
  /** Tells whether a caller may publish a name of a tenant: its tenant is the tenant, and its reference is in the name's publishers. */
  mayPublish(principal: Principal, tenant: string, name: NameSettings): boolean
  /** Tells whether a caller may read a release of a name: anyone for a public one, else a caller of the tenant the name lists as a reader or a publisher. */
  mayRead(principal: Principal | null, tenant: string, name: NameSettings, visibility: 'public' | 'private'): boolean
  /** The longest a token of an issuer may live, in milliseconds, for the lifetime of the record that spends it. */
  tokenLifetimeMs(issuer: string): number
}

/**
 * Builds, from the structural settings, what every request asks of them: the issuers for the token verifier, the tenants and names, and who
 * may publish and read a name.
 *
 * @param settings - The immutable section, already checked.
 * @returns The trust, frozen.
 *
 * @example Finding a name of the deployed settings
 * ```typescript
 * import config from '../../service.config'
 *
 * const trust = createTrust(config.immutable)
 * trust.name('hyperfrontend', 'demo-clock-shell')?.package // => '@hyperfrontend/demo-clock-shell'
 * trust.name('hyperfrontend', 'elsewhere') // => null
 * ```
 */
export function createTrust(settings: ArtifactHostSettings): Trust {
  const tenants = createMap<string, TenantSettings>(settings.tenants.map((tenant) => [tenant.tenant, tenant]))
  const lifetimes = createMap<string, number>(
    settings.issuers.map((issuer) => [issuer.issuer, issuer.maxTokenLifetimeMs ?? DEFAULT_TOKEN_LIFETIME_MS])
  )
  const lists = (principal: Principal, tenant: string, references: readonly string[]): boolean =>
    principal.tenant === tenant && references.includes(callerReference(principal))
  return freeze({
    issuers: settings.issuers.map((issuer) => ({
      issuer: issuer.issuer,
      audience: issuer.audience,
      jwksUri: issuer.jwksUri,
      mapClaims: claimMapper(issuer),
    })),
    tenant: (tenant: string) => tenants.get(tenant) ?? null,
    name: (tenant: string, name: string) => tenants.get(tenant)?.names.find((candidate) => candidate.name === name) ?? null,
    mayPublish: (principal: Principal, tenant: string, name: NameSettings) => lists(principal, tenant, name.publishers),
    mayRead: (principal: Principal | null, tenant: string, name: NameSettings, visibility: 'public' | 'private') =>
      visibility === 'public' || (principal !== null && lists(principal, tenant, [...name.readers, ...name.publishers])),
    // why: a workload's token reaches here only through one of these issuers' own verifier, so its issuer is always one the map holds
    tokenLifetimeMs: (issuer: string) => lifetimes.get(issuer) as number,
  })
}
