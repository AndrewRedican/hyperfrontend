/** The entity tags of the last answers the host gave, so the next requests ask only whether anything changed. */
export type RepositoryTags = {
  /** The tag of the repository's own document. */
  readonly repository: string | null
  /** The tag of the contributors file. */
  readonly contributors: string | null
}

/** What the repository's badges show, as one reading of its host left it. A value the host wrote in another shape is kept as one the badge draws as invalid. */
export type RepositoryReading = {
  /** How many stars the repository has. */
  readonly stars: number | null
  /** The repository's licence, as its host identifies it. */
  readonly license: string | null
  /** How many contributors `.all-contributorsrc` lists. */
  readonly contributors: number | null
  /** The tags of the answers the values were read from. */
  readonly tags: RepositoryTags
}

/** One reading of the host, and whether the host refused it for its rate. */
export interface RepositoryRead {
  /** The values: those read, or the previous ones where the host answered that nothing changed or refused the request. */
  readonly reading: RepositoryReading
  /** Whether the host refused a request for its rate, so the previous values stand. */
  readonly rateLimited: boolean
}

/**
 * The repository's facts as one host serves them: what an adapter of a host implements, and all the service knows of any host.
 */
export interface RepositoryFacts {
  /**
   * Reads the repository's stars, licence and contributors, asking with the tags of the previous reading.
   *
   * @param previous - The previous reading, or null where none is held.
   * @returns The reading, and whether the host refused it for its rate.
   */
  read(previous: RepositoryReading | null): Promise<RepositoryRead>
}

/** A reading that holds nothing yet. */
export const NOTHING_READ: RepositoryReading = {
  stars: null,
  license: null,
  contributors: null,
  tags: { repository: null, contributors: null },
}
