import type { AddressScheme, NamedRevision, CommitRevision, RepositoryAddress, Revision, WebAddresses } from '../address/types'
import { freeze } from '@hyperfrontend/immutable-api-utils/built-in-copy/object'
import { addressesFrom, repositoryOn } from '../address/parts'

// note: Every repository is addressed on this one origin, whichever of the service's hostnames a remote names.
const ORIGIN = 'https://dev.azure.com'

// note: The suffix of the hostnames the service gave each organisation before it had one origin.
const ORGANISATION_SUFFIX = '.visualstudio.com'

// note: The letters Azure DevOps writes before a version to say what kind it is.
const VERSION_PREFIX: Readonly<Record<(NamedRevision | CommitRevision)['kind'], string>> = /*#__PURE__*/ freeze({
  branch: 'GB',
  tag: 'GT',
  commit: 'GC',
})

/**
 * Reads the organisation, project and repository a path names, in the three forms the service has:
 * `v3/<organisation>/<project>/<repository>` over SSH, `<organisation>/<project>/_git/<repository>` on the one origin,
 * and `<project>/_git/<repository>` on an organisation's own hostname.
 *
 * @param hostname - The hostname of a remote or of a page, in lower case.
 * @param path - Everything after the host, without a leading slash.
 * @returns The path of the repository on the one origin, or `null` when the path names none.
 */
function repositoryPath(hostname: string, path: string): string | null {
  const parts = path.split('/')
  const marker = parts.indexOf('_git')
  const name = parts[marker + 1]
  if (hostname.endsWith(ORGANISATION_SUFFIX)) {
    const project = parts.slice(0, marker).join('/')
    return marker >= 1 && name && project ? `${hostname.slice(0, -ORGANISATION_SUFFIX.length)}/${project}/_git/${name}` : null
  }
  if ((hostname !== 'dev.azure.com' && !hostname.endsWith('.azure.com')) || parts.length < 4) {
    return null
  }
  if (parts[0] === 'v3' && parts[1] && parts[2] && parts[3]) {
    return `${parts[1]}/${parts[2]}/_git/${parts[3]}`
  }
  const organisation = parts.slice(0, marker - 1).join('/')
  const project = parts[marker - 1]
  return marker >= 2 && name && organisation && project ? `${organisation}/${project}/_git/${name}` : null
}

/**
 * Describes the repository a hostname and a path name.
 *
 * @param hostname - The hostname of a remote or of a page.
 * @param path - Everything after the host, without a leading slash.
 * @returns The repository on the one origin, or `null`.
 */
function repositoryAt(hostname: string, path: string): RepositoryAddress | null {
  const found = repositoryPath(hostname, path)
  return found === null ? null : repositoryOn(azureDevOpsAddress, ORIGIN, found)
}

/**
 * Writes one side of a comparison: the letters of its kind, then its name or id.
 *
 * @param revision - The point in history.
 * @returns The version, or `null` for the default branch, which has no letters.
 */
function version(revision: Revision): string | null {
  if (revision.kind === 'default') {
    return null
  }
  return `${VERSION_PREFIX[revision.kind]}${encodeURIComponent(revision.kind === 'commit' ? revision.id : revision.name)}`
}

/**
 * Writes the addresses of one repository on Azure DevOps: the two this package has a reader for.
 *
 * @param repository - The repository the addresses are written for.
 * @returns Its addresses, frozen; every other member answers `null`.
 */
function addresses(repository: RepositoryAddress): WebAddresses {
  return addressesFrom(repository, {
    clone: () => repository.base,
    compare: (from, to) => {
      const older = version(from)
      const newer = version(to)
      return older === null || newer === null ? null : `${repository.base}/compare?version=${newer}&compareVersion=${older}`
    },
  })
}

/**
 * How Azure DevOps names a repository and writes the addresses of its pages. Every repository is addressed on `dev.azure.com`,
 * whichever hostname a remote names it by.
 */
export const azureDevOpsAddress: AddressScheme = /*#__PURE__*/ freeze({
  kind: 'azure-devops',
  numbering: 'separate',
  hostnames: /*#__PURE__*/ freeze(['dev.azure.com', 'visualstudio.com']),
  claims: (hostname: string) =>
    hostname === 'dev.azure.com' || hostname === 'visualstudio.com'
      ? 'exact'
      : hostname.endsWith(ORGANISATION_SUFFIX) || hostname.endsWith('.azure.com')
        ? 'likely'
        : null,
  repository: (remote) => repositoryAt(remote.hostname, remote.path),
  repositoryOfPage: (page) => repositoryAt(page.hostname, page.pathname.slice(1)),
  addresses,
})
