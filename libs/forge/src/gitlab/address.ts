import type { AddressScheme, RepositoryAddress, WebAddresses } from '../address/types'
import { freeze } from '@hyperfrontend/immutable-api-utils/built-in-copy/object'
import {
  addressesFrom,
  below,
  escapePath,
  lineFragment,
  queryOf,
  readBlobOrTree,
  repositoryOn,
  revisionText,
  segmentsBelow,
  segmentsOf,
} from '../address/parts'

// note: What GitLab reads as the default branch of a project.
const DEFAULT = 'HEAD'

// note: The segment GitLab puts between a project's path and a page of the project.
const PAGE_MARK = '-'

/**
 * Writes the addresses of one project on GitLab, self-managed or not.
 *
 * @param repository - The project the addresses are written for.
 * @returns Its addresses, frozen.
 */
function addresses(repository: RepositoryAddress): WebAddresses {
  const pages = `${repository.base}/${PAGE_MARK}`
  return addressesFrom(repository, {
    clone: () => `${repository.base}.git`,
    commit: (id) => `${pages}/commit/${escapePath(id)}`,
    compare: (from, to) => `${pages}/compare/${revisionText(from, DEFAULT)}...${revisionText(to, DEFAULT)}`,
    file: (target) => `${below(`${pages}/blob/${revisionText(target.revision, DEFAULT)}`, target.path)}${lineFragment(target.lines, '-')}`,
    directory: (target) => below(`${pages}/tree/${revisionText(target.revision, DEFAULT)}`, target.path),
    raw: (target) => below(`${pages}/raw/${revisionText(target.revision, DEFAULT)}`, target.path),
    issue: (id) => `${pages}/issues/${escapePath(id)}`,
    // why: the form takes no label by name and has no fields of its own, so both are dropped
    newIssue: (issue) =>
      `${pages}/issues/new${queryOf([
        ['issue[title]', issue?.title],
        ['issue[description]', issue?.body],
        ['issuable_template', issue?.template],
      ])}`,
    changeRequest: (id) => `${pages}/merge_requests/${escapePath(id)}`,
    read: (address) => {
      const [mark, ...route] = segmentsBelow(repository, address) ?? []
      return mark === PAGE_MARK ? readBlobOrTree(route) : null
    },
  })
}

/**
 * How GitLab names a project and writes the addresses of its pages. Groups nest to any depth, so the whole path of a remote
 * is the project's. A hostname with `gitlab` in it is taken for a self-managed instance.
 */
export const gitlabAddress: AddressScheme = /*#__PURE__*/ freeze({
  kind: 'gitlab',
  numbering: 'separate',
  hostnames: /*#__PURE__*/ freeze(['gitlab.com']),
  claims: (hostname: string) => (hostname === 'gitlab.com' ? 'exact' : hostname.includes('gitlab') ? 'likely' : null),
  repository: (remote, origin) => repositoryOn(gitlabAddress, origin, remote.path),
  repositoryOfPage: (page) => {
    const segments = segmentsOf(page.pathname)
    const markAt = segments.indexOf(PAGE_MARK)
    const project = markAt === -1 ? segments : segments.slice(0, markAt)
    // why: a project is always inside a namespace, so one segment alone is a page of the instance
    return project.length < 2 ? null : repositoryOn(gitlabAddress, page.origin, project.join('/'))
  },
  addresses,
})
