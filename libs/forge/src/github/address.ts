import type { AddressScheme, RepositoryAddress, WebAddresses } from '../address/types'
import { entries, freeze } from '@hyperfrontend/immutable-api-utils/built-in-copy/object'
import {
  addressesFrom,
  below,
  escapePath,
  lineFragment,
  ownerAndName,
  queryOf,
  readBlobOrTree,
  repositoryOn,
  revisionText,
  segmentsBelow,
} from '../address/parts'

// note: What GitHub reads as the default branch of a repository.
const DEFAULT = 'HEAD'

// note: The one origin whose files are served from another host.
const PUBLIC_ORIGIN = 'https://github.com'

// note: The host that serves the bytes of a file of a repository on `github.com`.
const RAW_HOSTNAME = 'raw.githubusercontent.com'

/**
 * Writes the addresses of one repository on GitHub or on a GitHub Enterprise Server.
 *
 * @param repository - The repository the addresses are written for.
 * @returns Its addresses, frozen.
 */
function addresses(repository: RepositoryAddress): WebAddresses {
  const { base, path, host } = repository
  const rawBase = host.origin === PUBLIC_ORIGIN ? `https://${RAW_HOSTNAME}/${path}` : `${base}/raw`
  return addressesFrom(repository, {
    clone: () => `${base}.git`,
    commit: (id) => `${base}/commit/${escapePath(id)}`,
    compare: (from, to) => `${base}/compare/${revisionText(from, DEFAULT)}...${revisionText(to, DEFAULT)}`,
    file: (target) => `${below(`${base}/blob/${revisionText(target.revision, DEFAULT)}`, target.path)}${lineFragment(target.lines, '-L')}`,
    directory: (target) => below(`${base}/tree/${revisionText(target.revision, DEFAULT)}`, target.path),
    raw: (target) => below(`${rawBase}/${revisionText(target.revision, DEFAULT)}`, target.path),
    issue: (id) => `${base}/issues/${escapePath(id)}`,
    newIssue: (issue) =>
      issue === undefined
        ? `${base}/issues/new/choose`
        : `${base}/issues/new${queryOf([
            ['title', issue.title],
            ['body', issue.body],
            ['labels', issue.labels?.join(',')],
            ['template', issue.template],
            ...entries(issue.fields ?? {}).map(([id, value]) => [encodeURIComponent(id), value] as const),
          ])}`,
    changeRequest: (id) => `${base}/pull/${escapePath(id)}`,
    read: (address) => readBlobOrTree(segmentsBelow(repository, address)),
  })
}

/**
 * How GitHub names a repository and writes the addresses of its pages.
 * A hostname with `github` in it is taken for a GitHub Enterprise Server.
 */
export const githubAddress: AddressScheme = /*#__PURE__*/ freeze({
  kind: 'github',
  numbering: 'shared',
  hostnames: /*#__PURE__*/ freeze(['github.com']),
  claims: (hostname: string) => (hostname === 'github.com' ? 'exact' : hostname.includes('github') ? 'likely' : null),
  repository: (remote, origin) => repositoryOn(githubAddress, origin, remote.path),
  repositoryOfPage: (page) => ownerAndName(githubAddress, page.hostname === RAW_HOSTNAME ? PUBLIC_ORIGIN : page.origin, page.pathname),
  addresses,
})
