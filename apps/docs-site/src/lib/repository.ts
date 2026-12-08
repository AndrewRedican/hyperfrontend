import type { LineRange, NewIssue, RepositoryAddress, Revision, WebAddresses } from '@hyperfrontend/forge/address'
import { addressesOf, repositoryAt } from '@hyperfrontend/forge/hosts'
import { createError } from '@hyperfrontend/immutable-api-utils/built-in-copy/error'
import { REPO_URL } from './site'

/** The branch the site links files and directories on. */
export const MAIN: Revision = { kind: 'branch', name: 'main' }

/**
 * The repository a home page names, which the site cannot do without.
 *
 * @param home - The address of the repository's home page
 * @returns The repository the address is the home of
 * @throws {Error} When no known host claims the address
 */
export function repositoryOf(home: string): RepositoryAddress {
  const repository = repositoryAt(home)
  if (repository === null) throw createError(`no known host claims ${home}`)
  return repository
}

/** Every address of the repository the site documents, written by its host's scheme. */
export const ADDRESSES: WebAddresses = addressesOf(repositoryOf(REPO_URL))

/**
 * An address the host is known to write.
 *
 * @param address - What the address model answered
 * @param what - What was asked, for the error
 * @returns The address
 * @throws {Error} When the host writes no such address
 */
export function written(address: string | null, what: string): string {
  if (address === null) throw createError(`the repository's host writes no address of ${what}`)
  return address
}

/**
 * The page of a file on the main branch, or at a commit.
 *
 * @param path - Repository-relative, forward slashes
 * @param lines - The lines to point at, if any
 * @param revision - Where the file is read, the main branch unless given
 * @returns The address
 */
export function filePage(path: string, lines?: LineRange, revision: Revision = MAIN): string {
  return written(ADDRESSES.file({ revision, path, lines }), `the file ${path}`)
}

/**
 * The page of a file at a commit, pointing at a line when one is known.
 *
 * @param sha - The commit
 * @param path - Repository-relative, forward slashes
 * @param line - The line, or null
 * @returns The address
 */
export function sourcePage(sha: string, path: string, line: number | null): string {
  return filePage(path, line === null ? undefined : { from: line, to: null }, { kind: 'commit', id: sha })
}

/**
 * The page that lists a directory on the main branch.
 *
 * @param path - Repository-relative, forward slashes
 * @returns The address
 */
export function directoryPage(path: string): string {
  return written(ADDRESSES.directory({ revision: MAIN, path }), `the directory ${path}`)
}

/**
 * The page of one commit.
 *
 * @param sha - The commit the page shows
 * @returns The address of its page on the repository's host
 */
export function commitPage(sha: string): string {
  return written(ADDRESSES.commit(sha), `the commit ${sha}`)
}

/**
 * The address Git clones a contributor's fork of the repository from.
 *
 * @param owner - Who owns the fork, as the host names them
 * @returns The address
 */
export function forkClone(owner: string): string {
  const { host, path } = ADDRESSES.repository
  const forked = `${owner}/${path.slice(path.lastIndexOf('/') + 1)}`
  return written(addressesOf({ host, path: forked, base: `${host.origin}/${forked}` }).clone(), `a fork owned by ${owner}`)
}

/**
 * The form that opens a new issue, filled in with what the host's form can take.
 *
 * @param issue - What the form starts with; none opens the chooser
 * @returns The address
 */
export function newIssuePage(issue?: NewIssue): string {
  return written(ADDRESSES.newIssue(issue), 'a new issue')
}
