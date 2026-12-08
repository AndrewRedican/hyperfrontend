/** Where the services the statistics service reads from answer: npm's registry and download counts, and the API of the repository's host. */
export type UpstreamSettings = {
  /** npm's registry, which answers a package's manifests. */
  readonly npmRegistry: string
  /** npm's download counts. */
  readonly npmDownloads: string
  /** The API of the host the repository is on. */
  readonly repositoryApi: string
}

/** The structural settings of the service: what it tracks and where it reads it from. */
export type StatisticsSettings = {
  /** Every package the service tracks, by full npm name: the only packages any route answers for. */
  readonly packages: readonly string[]
  /** The address of the repository whose badges the service draws. */
  readonly repository: string
  /** Where npm and the repository's host answer. */
  readonly upstream: UpstreamSettings
}
