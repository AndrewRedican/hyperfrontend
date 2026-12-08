import type { MetadataStore } from '@hyperfrontend/server/store'
import type { Paced } from '../upstream/paced'
import type { RepositoryFacts, RepositoryReading } from './facts'
import { repositoryAt } from '@hyperfrontend/forge/hosts'
import { createDate } from '@hyperfrontend/immutable-api-utils/built-in-copy/date'
import { createError } from '@hyperfrontend/immutable-api-utils/built-in-copy/error'
import { stringify } from '@hyperfrontend/immutable-api-utils/built-in-copy/json'
import { githubRepositoryFacts } from '../host/github/repository'
import { writeDocument } from '../state/documents'

/** The collection the repository's document is kept in. */
export const REPOSITORY = 'repository'

/** The id of the repository's one document. */
export const REPOSITORY_ID = 'repository'

/** When the repository's host was last asked. */
export type RepositoryChecked = {
  /** When the host was last asked, as an ISO timestamp. */
  readonly checkedAt: string
}

/** The repository's document: the last reading, and when it was taken. */
export type RepositoryDocument = RepositoryReading & RepositoryChecked

/** What picks the adapter of the repository's host. */
export interface RepositoryHost {
  /** The repository's address. */
  readonly repository: string
  /** Where the host's API answers. */
  readonly api: string
  /** A token that reads public repositories, or null. */
  readonly token: string | null
}

/** What one turn of the repository schedule found. */
export type RepositoryTurn = 'changed' | 'unchanged' | 'rate-limited'

/** What one turn of the repository schedule wrote and found. */
export interface RepositoryRefresh {
  /** The document written. */
  readonly document: RepositoryDocument
  /** What the reading found. */
  readonly found: RepositoryTurn
}

/**
 * Picks the adapter of the host the repository is on, by the host `repositoryAt` of `@hyperfrontend/forge/hosts` reads from its address.
 *
 * @param host - The repository, the API and the token.
 * @returns For a turn's sender, the adapter that reads through it.
 * @throws {Error} When the address names no repository on a host an adapter is written for.
 *
 * @example The repository on GitHub
 * ```typescript
 * const adapterOf = repositoryFactsFor({ repository: 'https://github.com/AndrewRedican/hyperfrontend', api: 'https://api.github.com', token: null })
 * ```
 */
export function repositoryFactsFor(host: RepositoryHost): (paced: Paced) => RepositoryFacts {
  const found = repositoryAt(host.repository)
  if (found?.host.kind !== 'github') throw createError(`no adapter reads the repository ${host.repository}`)
  return (paced) => githubRepositoryFacts({ api: host.api, path: found.path, paced, token: host.token })
}

/**
 * Reads the repository's facts through its adapter and writes its document. A reading the host refused for its rate keeps the values
 * held, and so does an unchanged one; either way the document records when the host was asked.
 *
 * @param facts - The adapter, on the turn's sender.
 * @param metadata - Where the document is kept.
 * @param held - The document held, or null.
 * @param now - The time of the turn, in milliseconds since the epoch.
 * @returns The document written, and what the turn found.
 *
 * @example One hourly turn
 * ```typescript
 * declare const facts: RepositoryFacts
 * declare const metadata: MetadataStore
 *
 * const { found } = await refreshRepository(facts, metadata, null, Date.now())
 * found // => 'changed' on the first turn
 * ```
 */
export async function refreshRepository(
  facts: RepositoryFacts,
  metadata: MetadataStore,
  held: RepositoryDocument | null,
  now: number
): Promise<RepositoryRefresh> {
  const previous = held === null ? null : { stars: held.stars, license: held.license, contributors: held.contributors, tags: held.tags }
  const { reading, rateLimited } = await facts.read(previous)
  const document: RepositoryDocument = { ...reading, checkedAt: createDate(now).toISOString() }
  await writeDocument(metadata, REPOSITORY, REPOSITORY_ID, document)
  if (rateLimited) return { document, found: 'rate-limited' }
  const same = stringify({ ...reading, tags: null }) === stringify({ ...previous, tags: null })
  return { document, found: same ? 'unchanged' : 'changed' }
}
