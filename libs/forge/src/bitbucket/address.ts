import type { AddressScheme, RepositoryAddress, WebAddresses } from '../address/types'
import { freeze } from '@hyperfrontend/immutable-api-utils/built-in-copy/object'
import { addressesFrom, below, escapePath, ownerAndName, repositoryOn, revisionText } from '../address/parts'

// note: What Bitbucket reads as the default branch of a repository.
const DEFAULT = 'HEAD'

/**
 * Writes the addresses of one repository on Bitbucket: the four this package has a reader for.
 *
 * @param repository - The repository the addresses are written for.
 * @returns Its addresses, frozen; every other member answers `null`.
 */
function addresses(repository: RepositoryAddress): WebAddresses {
  const { base } = repository
  return addressesFrom(repository, {
    clone: () => `${base}.git`,
    commit: (id) => `${base}/commits/${escapePath(id)}`,
    // how: Bitbucket names the newer side first, and puts two dots between the sides
    compare: (from, to) => `${base}/compare/${revisionText(to, DEFAULT)}..${revisionText(from, DEFAULT)}`,
    file: (target) => below(`${base}/src/${revisionText(target.revision, DEFAULT)}`, target.path),
  })
}

/**
 * How Bitbucket names a repository and writes the addresses of its pages.
 * A hostname with `bitbucket` in it is taken for a self-managed instance.
 */
export const bitbucketAddress: AddressScheme = /*#__PURE__*/ freeze({
  kind: 'bitbucket',
  numbering: 'separate',
  hostnames: /*#__PURE__*/ freeze(['bitbucket.org']),
  claims: (hostname: string) => (hostname === 'bitbucket.org' ? 'exact' : hostname.includes('bitbucket') ? 'likely' : null),
  repository: (remote, origin) => repositoryOn(bitbucketAddress, origin, remote.path),
  repositoryOfPage: (page) => ownerAndName(bitbucketAddress, page.origin, page.pathname),
  addresses,
})
