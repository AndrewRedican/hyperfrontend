import type { CustomRepository, WebAddresses } from './types'
import { freeze } from '@hyperfrontend/immutable-api-utils/built-in-copy/object'
import { addressesFrom } from './parts'

/**
 * Writes the addresses of a repository on a host nobody knows, from the formatters a caller has.
 * A member without a formatter answers `null`. The repository's host has the kind `custom`, the origin and the path
 * are read from the home address, and the numbering is `none` unless given.
 *
 * @param repository - The home address of the repository, and how its host counts issues and change requests.
 * @param formatters - The addresses the caller knows how to write.
 * @returns The addresses of the repository, frozen.
 *
 * @example Writing the two addresses a changelog links, for a host of one's own
 * ```typescript
 * import { customAddresses } from '@hyperfrontend/forge/address'
 *
 * const base = 'https://code.example.com/team/app'
 * const addresses = customAddresses(
 *   { base },
 *   {
 *     commit: (id) => `${base}/changes/${id}`,
 *     compare: (from, to) => (from.kind === 'commit' && to.kind === 'commit' ? `${base}/diff/${from.id}/${to.id}` : null),
 *   }
 * )
 *
 * addresses.commit('4f2a9c1') // => 'https://code.example.com/team/app/changes/4f2a9c1'
 * addresses.issue('12') // => null
 * addresses.repository.host // => { kind: 'custom', origin: 'https://code.example.com', numbering: 'none' }
 * ```
 */
export function customAddresses(repository: CustomRepository, formatters: Partial<Omit<WebAddresses, 'repository'>>): WebAddresses {
  const schemeEnd = repository.base.indexOf('://')
  const pathStart = schemeEnd === -1 ? -1 : repository.base.indexOf('/', schemeEnd + 3)
  // why: a home address with no path below its origin, or text that is no address, still gets every formatter it came with
  const origin = pathStart === -1 ? repository.base : repository.base.slice(0, pathStart)
  const path = pathStart === -1 ? '' : repository.base.slice(pathStart + 1)
  return addressesFrom(
    freeze({
      host: freeze({ kind: 'custom', origin, numbering: repository.numbering ?? 'none' }),
      path: path.endsWith('/') ? path.slice(0, -1) : path,
      base: repository.base,
    }),
    formatters
  )
}
