import type { AddressScheme, RepositoryAddress, WebAddresses } from '../address/types'
import { freeze } from '@hyperfrontend/immutable-api-utils/built-in-copy/object'
import { addressesFrom, below, escapePath, lineFragment, ownerAndName, readBlobOrTree, revisionText, segmentsBelow } from '../address/parts'

// note: What a Forge instance reads as the default branch of a repository.
const DEFAULT = 'HEAD'

/**
 * Writes the addresses of one repository on a Forge instance.
 *
 * @param repository - The repository the addresses are written for.
 * @returns Its addresses, frozen; an instance has no issues and no change requests, so those members answer `null`.
 */
function addresses(repository: RepositoryAddress): WebAddresses {
  const { base } = repository
  return addressesFrom(repository, {
    clone: () => `${base}.git`,
    commit: (id) => `${base}/commit/${escapePath(id)}`,
    compare: (from, to) => `${base}/compare/${revisionText(from, DEFAULT)}...${revisionText(to, DEFAULT)}`,
    file: (target) => `${below(`${base}/blob/${revisionText(target.revision, DEFAULT)}`, target.path)}${lineFragment(target.lines, '-L')}`,
    directory: (target) => below(`${base}/tree/${revisionText(target.revision, DEFAULT)}`, target.path),
    raw: (target) => below(`${base}/raw/${revisionText(target.revision, DEFAULT)}`, target.path),
    read: (address) => readBlobOrTree(segmentsBelow(repository, address)),
  })
}

/**
 * How a Forge instance names a repository and writes the addresses of its pages.
 * An instance has no hostname of its own, so the scheme claims none: a caller declares the hostname of the instance it uses.
 */
export const forgeAddress: AddressScheme = /*#__PURE__*/ freeze({
  kind: 'forge',
  numbering: 'none',
  hostnames: /*#__PURE__*/ freeze([]),
  claims: () => null,
  repository: (remote, origin) => ownerAndName(forgeAddress, origin, remote.path),
  repositoryOfPage: (page) => ownerAndName(forgeAddress, page.origin, page.pathname),
  addresses,
})
