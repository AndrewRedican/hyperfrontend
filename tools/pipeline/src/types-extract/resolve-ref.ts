/**
 * Resolves a tag, branch or commit of a repository to the commit it names, so every file is read
 * at one immutable revision. The remote is asked with Git, which needs no host's interface.
 *
 * @module types-extract/resolve-ref
 */

import type { RepositoryAddress } from '@hyperfrontend/forge/address'
import { addressesOf } from '@hyperfrontend/forge/hosts'
import { createError } from '@hyperfrontend/immutable-api-utils/built-in-copy/error'
import { createMap } from '@hyperfrontend/immutable-api-utils/built-in-copy/map'

/** Lists the refs of a remote that match the names given, as `git ls-remote` prints them. */
export type ListRemote = (remote: string, refs: readonly string[]) => string

/**
 * Whether a ref is already a full commit sha.
 *
 * @param ref - The tag, branch or commit as configured
 * @returns True for forty hexadecimal digits
 */
export function isCommitSha(ref: string): boolean {
  return /^[0-9a-f]{40}$/.test(ref)
}

/**
 * Resolves a ref to a commit: a sha as is, a tag (an annotated tag followed to its commit), or a
 * branch head.
 *
 * @param listRemote - Lists the refs of a remote
 * @param repository - The repository whose remote is asked
 * @param ref - The tag, branch or commit
 * @returns The commit sha
 * @throws {Error} When neither a tag nor a branch has the name, or the host gives no address to clone from
 */
export function resolveRef(listRemote: ListRemote, repository: RepositoryAddress, ref: string): string {
  if (isCommitSha(ref)) return ref
  const remote = addressesOf(repository).clone()
  if (remote === null) throw createError(`${repository.path}: the host gives no address to clone from`)
  const tag = `refs/tags/${ref}`
  const peeled = `${tag}^{}`
  const head = `refs/heads/${ref}`
  const listed = createMap<string, string>(
    listRemote(remote, [tag, peeled, head])
      .split(/\r?\n/)
      .flatMap((line) => {
        const [sha, name] = line.split('\t')
        return sha === undefined || name === undefined ? [] : [[name, sha] as const]
      })
  )
  const found = listed.get(peeled) ?? listed.get(tag) ?? listed.get(head)
  if (found === undefined) throw createError(`${repository.path}: ${ref} is neither a tag nor a branch`)
  return found
}
