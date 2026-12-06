import type { RepositoryAddress, WebAddresses } from '../address/types'
import type { DeclaredHosts } from './registry'
import { createURL } from '@hyperfrontend/immutable-api-utils/built-in-copy/url'
import { addressesFrom } from '../address/parts'
import { originOf, parseRemote } from '../address/remote'
import { hostOf, isKnownHost, SCHEMES } from './registry'

/**
 * Answers the repository a remote names: the host is found by its name or among the declared hosts, and its scheme reads the path.
 * The web origin is the declared one where a host has one, else the remote's own.
 *
 * @param remote - A Git remote or the repository URL of a manifest, in any spelling `parseRemote` reads.
 * @param declared - Hosts the caller knows, which a name alone would not reveal.
 * @returns The repository, or `null` when no scheme claims the host or the claimed scheme refuses the path.
 *
 * @example Reading a remote on a host known by its name
 * ```typescript
 * import { repositoryAt } from '@hyperfrontend/forge/hosts'
 *
 * repositoryAt('git@gitlab.com:group/team/app.git')?.base // => 'https://gitlab.com/group/team/app'
 * repositoryAt('git@code.example.com:team/app.git') // => null
 * ```
 *
 * @example A host whose name says nothing is declared, with its origin when that is not `https` on the default port
 * ```typescript
 * import { repositoryAt } from '@hyperfrontend/forge/hosts'
 *
 * const declared = { 'code.example.com': { kind: 'forgejo', origin: 'http://code.example.com:3000' } } as const
 *
 * repositoryAt('git@code.example.com:team/app.git', declared)?.base // => 'http://code.example.com:3000/team/app'
 * ```
 */
export function repositoryAt(remote: string, declared?: DeclaredHosts): RepositoryAddress | null {
  const parsed = parseRemote(remote)
  if (parsed === null) {
    return null
  }
  const kind = hostOf(parsed.hostname, declared)
  if (kind === null) {
    return null
  }
  return SCHEMES[kind].repository(parsed, declared?.[parsed.hostname]?.origin ?? originOf(parsed))
}

/**
 * Answers the repository a page belongs to, from the address of any of its pages: a commit, a comparison, a file, an issue.
 *
 * @param address - The address of a page, over `http` or `https`.
 * @param declared - Hosts the caller knows, which a name alone would not reveal.
 * @returns The repository, or `null` when the text is no such address, no scheme claims its host, or its path is not a repository's.
 *
 * @example Finding the repository a changelog links to
 * ```typescript
 * import { repositoryOfPage } from '@hyperfrontend/forge/hosts'
 *
 * repositoryOfPage('https://gitlab.com/group/team/app/-/compare/v1.0.0...v1.1.0')?.base
 * // => 'https://gitlab.com/group/team/app'
 * ```
 */
export function repositoryOfPage(address: string, declared?: DeclaredHosts): RepositoryAddress | null {
  let page: URL
  try {
    page = createURL(address)
  } catch {
    return null
  }
  if (page.protocol !== 'http:' && page.protocol !== 'https:') {
    return null
  }
  const kind = hostOf(page.hostname, declared)
  return kind === null ? null : SCHEMES[kind].repositoryOfPage(page)
}

/**
 * Answers the addresses of a repository, written by the scheme of its host's kind.
 * For a kind that is in no scheme, `custom` among them, every member answers `null`.
 *
 * @param repository - A repository, as `repositoryAt` or `repositoryOfPage` answered it.
 * @returns The addresses of the repository, frozen.
 *
 * @example Writing a file's and a change request's address without naming the host
 * ```typescript
 * import { addressesOf, repositoryAt } from '@hyperfrontend/forge/hosts'
 *
 * const repository = repositoryAt('https://github.com/acme/app.git')
 * if (repository !== null) {
 *   const addresses = addressesOf(repository)
 *   addresses.file({ revision: { kind: 'tag', name: 'v1.2.0' }, path: 'LICENSE.md' })
 *   // => 'https://github.com/acme/app/blob/v1.2.0/LICENSE.md'
 *   addresses.changeRequest('42') // => 'https://github.com/acme/app/pull/42'
 * }
 * ```
 */
export function addressesOf(repository: RepositoryAddress): WebAddresses {
  return isKnownHost(repository.host.kind) ? SCHEMES[repository.host.kind].addresses(repository) : addressesFrom(repository, {})
}
