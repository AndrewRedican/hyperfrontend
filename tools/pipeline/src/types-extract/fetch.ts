/**
 * Reads the files of a repository over the global `fetch`, behind a boundary a test can replace:
 * the engine never touches the network itself.
 *
 * @module types-extract/fetch
 */

import type { RepositoryAddress } from '@hyperfrontend/forge/address'
import { addressesOf } from '@hyperfrontend/forge/hosts'
import { createError } from '@hyperfrontend/immutable-api-utils/built-in-copy/error'

/** What a fetch answered. */
export interface FetchResponse {
  /** The HTTP status. */
  readonly status: number
  /** The body as text. */
  readonly text: string
}

/** Fetches one URL and returns its status and body. */
export type FetchText = (url: string) => Promise<FetchResponse>

/**
 * A fetcher over the global `fetch`, which names the tool to the host it reads.
 *
 * @returns The fetcher
 */
export function createFetch(): FetchText {
  const headers: Record<string, string> = { 'user-agent': 'hyperfrontend-types-extract' }
  return async (url) => {
    const response = await fetch(url, { headers })
    return { status: response.status, text: await response.text() }
  }
}

/**
 * The address of a file's bytes at a commit.
 *
 * @param repository - The repository the file is in
 * @param sha - The commit the bytes are read at
 * @param path - The file's path within the repository
 * @returns The address
 * @throws {Error} When the repository's host serves no file's bytes at an address
 */
export function rawFileUrl(repository: RepositoryAddress, sha: string, path: string): string {
  const url = addressesOf(repository).raw({ revision: { kind: 'commit', id: sha }, path })
  if (url === null) throw createError(`${repository.base}: the host serves no file's bytes at an address`)
  return url
}

/**
 * Reads a file at a commit.
 *
 * @param fetchText - The fetcher
 * @param repository - The repository the file is in
 * @param sha - The commit the file is read at
 * @param path - The file's path within the repository
 * @returns The file's text, or null when the repository has no such file at that commit
 * @throws {Error} When the answer is neither the file nor a 404
 */
export async function readRemoteFile(
  fetchText: FetchText,
  repository: RepositoryAddress,
  sha: string,
  path: string
): Promise<string | null> {
  const url = rawFileUrl(repository, sha, path)
  const response = await fetchText(url)
  if (response.status === 404) return null
  if (response.status !== 200) throw createError(`GET ${url} answered ${response.status}`)
  return response.text
}
