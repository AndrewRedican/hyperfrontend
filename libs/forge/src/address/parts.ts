/* lint-disable workspace/lib-require-jsdoc-example */
import type { HostDescription, LineRange, ReadAddress, RepositoryAddress, Revision, WebAddresses } from './types'
import { freeze } from '@hyperfrontend/immutable-api-utils/built-in-copy/object'
import { createURL } from '@hyperfrontend/immutable-api-utils/built-in-copy/url'

/** What names a provider's hosts: the two members of a scheme a repository's host is described from. */
export interface SchemeIdentity {
  /** The key the scheme is registered under. */
  readonly kind: string
  /** How the provider counts issues and change requests. */
  readonly numbering: HostDescription['numbering']
}

/** The members of a repository's addresses somebody can write: any of them but the repository itself. */
export type AddressFormatters = Partial<Omit<WebAddresses, 'repository'>>

/** One pair of a query: a key, and the value it has or `undefined` when the caller gave none. */
export type QueryPair = readonly [key: string, value: string | undefined]

// note: A comma as `encodeURIComponent` writes it.
const COMMA = /%2C/g

// note: The two characters `encodeURI` leaves alone that end a path where they stand.
const PATH_ENDERS = /[#?]/g

/**
 * Writes a name, an id or a path into the path of an address: slashes stay, and a character an address cannot hold is percent-encoded.
 *
 * @param text - The text, as a repository holds it.
 * @returns The text as an address holds it.
 */
export function escapePath(text: string): string {
  try {
    return encodeURI(text).replace(PATH_ENDERS, (character) => (character === '#' ? '%23' : '%3F'))
  } catch {
    // why: a lone surrogate has no encoding, and an address is still owed to whoever asked
    return text
  }
}

/**
 * Writes a query from the pairs that have a value, in the order given.
 *
 * @param pairs - Every key the address may carry, with its value.
 * @returns The query with its leading `?`, or the empty text when no pair has a value.
 */
export function queryOf(pairs: readonly QueryPair[]): string {
  // how: a comma stays a comma, the way a form's address lists several values of one key
  const written = pairs.flatMap(([key, value]) => (value === undefined ? [] : [`${key}=${encodeURIComponent(value).replace(COMMA, ',')}`]))
  return written.length === 0 ? '' : `?${written.join('&')}`
}

/**
 * Writes the fragment that points an address at lines of a file.
 *
 * @param lines - The lines, or `undefined` for none.
 * @param rangeMark - What a host writes between the first and the last line.
 * @returns The fragment with its leading `#`, or the empty text.
 */
export function lineFragment(lines: LineRange | undefined, rangeMark: string): string {
  if (lines === undefined) {
    return ''
  }
  return `#L${lines.from}${lines.to === null ? '' : `${rangeMark}${lines.to}`}`
}

/**
 * Writes a revision the way most hosts do: a name or an id, and one word for the default branch.
 *
 * @param revision - The point in history.
 * @param defaultWord - What the host reads as its default branch.
 * @returns The text, ready for the path of an address.
 */
export function revisionText(revision: Revision, defaultWord: string): string {
  if (revision.kind === 'default') {
    return defaultWord
  }
  return escapePath(revision.kind === 'commit' ? revision.id : revision.name)
}

/**
 * Appends a path below an address, with nothing appended for the repository's root.
 *
 * @param address - The address the path hangs from.
 * @param path - Repository-relative, forward slashes.
 * @returns The joined address.
 */
export function below(address: string, path: string): string {
  return path === '' ? address : `${address}/${escapePath(path)}`
}

/**
 * Describes one repository of a scheme at an origin.
 *
 * @param scheme - The scheme the host belongs to.
 * @param origin - Scheme and authority, without a trailing slash.
 * @param path - Everything below the origin that names the repository.
 * @returns The repository's address, frozen.
 */
export function repositoryOn(scheme: SchemeIdentity, origin: string, path: string): RepositoryAddress {
  return freeze({
    host: freeze({ kind: scheme.kind, origin, numbering: scheme.numbering }),
    path,
    base: `${origin}/${path}`,
  })
}

/**
 * Splits the path of a page into its segments.
 *
 * @param pathname - The path, as a parsed address holds it.
 * @returns Every segment that is not empty.
 */
export function segmentsOf(pathname: string): string[] {
  return pathname.split('/').filter((segment) => segment !== '')
}

/**
 * Reads the repository of a host whose repositories are always two segments deep.
 *
 * @param scheme - The scheme the host belongs to.
 * @param origin - Scheme and authority, without a trailing slash.
 * @param pathname - The path of a page or of a remote.
 * @returns The repository, or `null` when the path is shorter than a repository's.
 */
export function ownerAndName(scheme: SchemeIdentity, origin: string, pathname: string): RepositoryAddress | null {
  const [owner, name] = segmentsOf(pathname)
  if (owner === undefined || name === undefined) {
    return null
  }
  return repositoryOn(scheme, origin, `${owner}/${name.endsWith('.git') ? name.slice(0, -4) : name}`)
}

/**
 * Reads the segments an address has below a repository's home page.
 *
 * @param repository - The repository the address should belong to.
 * @param address - Any text.
 * @returns The segments, percent-decoded, or `null` when the text is no address of this repository.
 */
export function segmentsBelow(repository: RepositoryAddress, address: string): string[] | null {
  try {
    const page = createURL(address)
    const prefix = `/${repository.path}/`
    if (page.origin !== repository.host.origin || !page.pathname.startsWith(prefix)) {
      return null
    }
    return segmentsOf(page.pathname.slice(prefix.length)).map((segment) => decodeURIComponent(segment))
  } catch {
    // why: text that is no address, or one with a broken escape, names nothing
    return null
  }
}

/**
 * Answers `null`, for every member of a repository's addresses a host or a caller has no formatter for.
 *
 * @returns Always `null`.
 */
function noAddress(): null {
  return null
}

/**
 * Completes the addresses of a repository: every member without a formatter answers `null`.
 *
 * @param repository - The repository the addresses are written for.
 * @param formatters - The members somebody can write.
 * @returns The addresses, frozen.
 */
export function addressesFrom(repository: RepositoryAddress, formatters: AddressFormatters): WebAddresses {
  return freeze({
    repository,
    clone: formatters.clone ?? noAddress,
    commit: formatters.commit ?? noAddress,
    compare: formatters.compare ?? noAddress,
    file: formatters.file ?? noAddress,
    directory: formatters.directory ?? noAddress,
    raw: formatters.raw ?? noAddress,
    issue: formatters.issue ?? noAddress,
    newIssue: formatters.newIssue ?? noAddress,
    changeRequest: formatters.changeRequest ?? noAddress,
    read: formatters.read ?? noAddress,
  })
}

/**
 * Reads the route most hosts share: `blob`, a revision of one segment and a path for a file; `tree`, a revision and a path for a directory.
 *
 * @param segments - The segments of an address below the place the route starts, or `null` for an address that is not the repository's.
 * @returns What the address names, or `null` when it is neither route or a file's route without a path.
 */
export function readBlobOrTree(segments: readonly string[] | null): ReadAddress | null {
  const [route, revision, ...rest] = segments ?? []
  if ((route !== 'blob' && route !== 'tree') || revision === undefined || (route === 'blob' && rest.length === 0)) {
    return null
  }
  return freeze({ kind: route === 'blob' ? 'file' : 'directory', path: rest.join('/') })
}
