import type { AddressScheme, RepositoryAddress, Revision, WebAddresses } from '../address/types'
import { freeze } from '@hyperfrontend/immutable-api-utils/built-in-copy/object'
import { addressesFrom, below, escapePath, lineFragment, ownerAndName, queryOf, revisionText } from '../address/parts'

// note: The words a hostname of a self-managed instance tends to carry: Forgejo's own, its ancestor's, and the largest instance's.
const NAMING_HABIT: readonly string[] = /*#__PURE__*/ freeze(['forgejo', 'gitea', 'codeberg'])

/**
 * Writes a revision the way Forgejo routes one: its kind, then its name or id.
 *
 * @param revision - The point in history.
 * @returns The two segments, or `null` for the default branch, which has no route of its own.
 */
function routed(revision: Revision): string | null {
  return revision.kind === 'default' ? null : `${revision.kind}/${revisionText(revision, '')}`
}

/**
 * Writes an address below a route that starts with a revision.
 *
 * @param route - The address the revision hangs from.
 * @param revision - The point in history.
 * @param path - Repository-relative, forward slashes.
 * @returns The address, or `null` for the default branch.
 */
function at(route: string, revision: Revision, path: string): string | null {
  const revisionRoute = routed(revision)
  return revisionRoute === null ? null : below(`${route}/${revisionRoute}`, path)
}

/**
 * Writes the addresses of one repository on a Forgejo instance.
 *
 * @param repository - The repository the addresses are written for.
 * @returns Its addresses, frozen.
 */
function addresses(repository: RepositoryAddress): WebAddresses {
  const { base } = repository
  return addressesFrom(repository, {
    clone: () => `${base}.git`,
    commit: (id) => `${base}/commit/${escapePath(id)}`,
    // why: a comparison names each side without its kind, and the default branch has no name to write
    compare: (from, to) =>
      from.kind === 'default' || to.kind === 'default' ? null : `${base}/compare/${revisionText(from, '')}...${revisionText(to, '')}`,
    file: (target) => {
      const page = at(`${base}/src`, target.revision, target.path)
      return page === null ? null : `${page}${lineFragment(target.lines, '-L')}`
    },
    // how: a directory and a file share one route
    directory: (target) => at(`${base}/src`, target.revision, target.path),
    raw: (target) => at(`${base}/raw`, target.revision, target.path),
    issue: (id) => `${base}/issues/${escapePath(id)}`,
    // why: the form takes labels by their ids, which no caller holds, so labels and fields are dropped
    newIssue: (issue) =>
      `${base}/issues/new${queryOf([
        ['title', issue?.title],
        ['body', issue?.body],
        ['template', issue?.template],
      ])}`,
    changeRequest: (id) => `${base}/pulls/${escapePath(id)}`,
  })
}

/**
 * How Forgejo names a repository and writes the addresses of its pages; Codeberg is an instance of it.
 * An address of a file and one of a directory share a route, so neither can be read back.
 */
export const forgejoAddress: AddressScheme = /*#__PURE__*/ freeze({
  kind: 'forgejo',
  numbering: 'shared',
  hostnames: /*#__PURE__*/ freeze(['codeberg.org']),
  claims: (hostname: string) =>
    hostname === 'codeberg.org' ? 'exact' : NAMING_HABIT.some((word) => hostname.includes(word)) ? 'likely' : null,
  repository: (remote, origin) => ownerAndName(forgejoAddress, origin, remote.path),
  repositoryOfPage: (page) => ownerAndName(forgejoAddress, page.origin, page.pathname),
  addresses,
})
