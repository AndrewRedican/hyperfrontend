/** Claim names to the exact text each must have: 1 to 16 entries, none empty. */
export type ClaimPins = Readonly<Record<string, string>>

/** What a caller may do: publish the names that list it, or read the private releases of the names that list it. */
export type Role = 'releases:publish' | 'releases:read'

/** What a workload may do when its token's claims equal every pin. */
export type GrantSettings = {
  /** The grant's name, in the caller's subject: lowercase letters, digits and hyphens, unique within the repository. */
  readonly name: string
  /** The one role the grant gives. */
  readonly role: Role
  /** Every claim here must equal its text exactly. */
  readonly claims: ClaimPins
}

/** One repository an issuer's workloads act for. */
export type RepositorySettings = {
  /** The value the repository claim must have, as text: the issuer's immutable id of the repository. */
  readonly repositoryId: string
  /** The tenant this repository's workloads act in. */
  readonly tenant: string
  /** The grants, tried in order: the first whose every pin holds decides. */
  readonly grants: readonly GrantSettings[]
}

/** One issuer of workload tokens: a CI host. */
export type IssuerSettings = {
  /** The service's name for the CI host, never `key`. */
  readonly host: string
  /** The `iss` of its tokens, as they spell it: https, or http on a loopback host. */
  readonly issuer: string
  /** The audience a token must be asked for. */
  readonly audience: string
  /** Where its key set is fetched. */
  readonly jwksUri: string
  /** The claim holding the issuer's immutable id of the repository. */
  readonly repositoryClaim: string
  /** The longest a token may live from `iat` to `exp`, in milliseconds; null is ten minutes. */
  readonly maxTokenLifetimeMs: number | null
  /** The repositories its workloads act for. */
  readonly repositories: readonly RepositorySettings[]
}

/** A service key: a caller with a secret read from the environment. */
export type KeySettings = {
  /** The key's name, which is its caller's subject. */
  readonly name: string
  /** The environment variable its secret is read from. */
  readonly variable: string
  /** The tenant its caller acts in. */
  readonly tenant: string
  /** The one role its caller has. */
  readonly role: Role
}

/** One name of a tenant: the package its releases carry, who publishes and reads it, and what of it is withdrawn. */
export type NameSettings = {
  /** The name, one path segment. */
  readonly name: string
  /** The manifest's `name` a release of this name must carry: npm's package name rule. Unique within the tenant. */
  readonly package: string
  /** Recorded on each release when it is published. */
  readonly visibility: 'public' | 'private'
  /** Caller references that may publish this name, each of this tenant with role `releases:publish`. */
  readonly publishers: readonly string[]
  /** Caller references that may read its private releases, each of this tenant with role `releases:read`. A publisher may read too. */
  readonly readers: readonly string[]
  /** Versions that are withdrawn: never served, never selected, never published again. */
  readonly withdrawn: readonly string[]
}

/** One tenant: how many bytes it may hold, and its names. */
export type TenantSettings = {
  /** The tenant's name. */
  readonly tenant: string
  /** The most bytes of blobs the tenant may hold: 1048576 to 1099511627776. */
  readonly quotaBytes: number
  /** Its names, at most 256. */
  readonly names: readonly NameSettings[]
}

/** A count of requests over a period. */
export type LimitSettings = {
  /** How many requests one subject may make per period. */
  readonly limit: number
  /** The period, in milliseconds. */
  readonly perMs: number
}

/** The two counts a publish is held to. */
export type PublishLimitSettings = {
  /** Every publish, counted per credential. */
  readonly perCredential: LimitSettings
  /** Every publish, counted per tenant and name. */
  readonly perName: LimitSettings
}

/** The structural settings of the service: who may publish and read what, the tenants and their names, and the limits of a publish. */
export type ArtifactHostSettings = {
  /** The issuers whose workloads may act, at most 16. With `keys`, at least one of the two holds an entry. */
  readonly issuers: readonly IssuerSettings[]
  /** The service keys, at most 32. */
  readonly keys: readonly KeySettings[]
  /** The tenants, at most 64. */
  readonly tenants: readonly TenantSettings[]
  /** The counts a publish is held to. */
  readonly publishLimits: PublishLimitSettings
}

/** The longest a token may live when its issuer's settings say nothing, in milliseconds: ten minutes. */
export const DEFAULT_TOKEN_LIFETIME_MS = 600000

/** The host name a workload's reference never has, since it opens every key's reference. */
export const KEY_HOST = 'key'

/**
 * Answers the reference of a workload a grant matched, which is also its subject: the host, the repository's id and the grant's name.
 *
 * @param host - The service's name for the CI host.
 * @param repositoryId - The issuer's immutable id of the repository.
 * @param grant - The grant's name.
 * @returns `<host>:<repositoryId>:<grant>`.
 *
 * @example Naming the workload that publishes the shells
 * ```typescript
 * workloadReference('github', '1137650466', 'shells') // => 'github:1137650466:shells'
 * ```
 */
export function workloadReference(host: string, repositoryId: string, grant: string): string {
  return `${host}:${repositoryId}:${grant}`
}
