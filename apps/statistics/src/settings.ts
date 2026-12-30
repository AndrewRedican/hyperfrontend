/** Where the services the statistics service reads from answer: npm's registry and download counts, and the API of the repository's host. */
export type UpstreamSettings = {
  /** npm's registry, which answers a package's manifests. */
  readonly npmRegistry: string
  /** npm's download counts. */
  readonly npmDownloads: string
  /** The API of the host the repository is on. */
  readonly repositoryApi: string
}

/** The structural settings of the service: what it tracks, where it reads it from, and who may write size reports. */
export type StatisticsSettings = {
  /** Every package the service tracks, by full npm name: the only packages any route answers for. */
  readonly packages: readonly string[]
  /** The tracked packages that give one API on more than one platform, each from an implementation of its own: the packages the isomorphic badge marks. */
  readonly isomorphic: readonly string[]
  /** The address of the repository whose badges the service draws. */
  readonly repository: string
  /** Where npm and the repository's host answer. */
  readonly upstream: UpstreamSettings
  /** The issuers whose workloads may write size reports, each under a host name of its own. */
  readonly issuers: readonly IssuerSettings[]
}

/** What a workload of the repository may do when its token matches: one role, pinned exactly to a ref and to the pipeline definition a job was read from. */
export type GrantSettings = {
  /** A name for the grant, in the caller's subject. */
  readonly name: string
  /** The role it gives: `sizes:write` writes size reports and failure records. */
  readonly role: string
  /** The claim that holds the ref. */
  readonly refClaim: string
  /** The ref the claim must equal, whole. */
  readonly refPattern: string
  /** The claim that names the pipeline definition the job was read from and the ref it was read at. */
  readonly definitionClaim: string
  /** The definition the claim must equal, whole. */
  readonly definitionPattern: string
}

/** One repository an issuer's workloads may write for. */
export type RepositorySettings = {
  /** The value the repository claim must have, as text: the issuer's immutable id of the repository. */
  readonly repositoryId: string
  /** The grants, tried in order: the first whose claims all equal their pins decides. */
  readonly grants: readonly GrantSettings[]
}

/** One issuer of workload tokens: a CI host. */
export type IssuerSettings = {
  /** The service's name for this CI host, in the caller's subject. */
  readonly host: string
  /** The `iss` of its tokens, as they spell it. */
  readonly issuer: string
  /** The audience a token must be asked for. */
  readonly audience: string
  /** Where its key set is fetched. */
  readonly jwksUri: string
  /** The claim that holds the issuer's immutable id of the repository. */
  readonly repositoryClaim: string
  /** The repositories its workloads may write for. */
  readonly repositories: readonly RepositorySettings[]
}
