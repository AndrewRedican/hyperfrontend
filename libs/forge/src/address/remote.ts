import type { ParsedRemote } from './types'
import { parseInt } from '@hyperfrontend/immutable-api-utils/built-in-copy/number'
import { freeze } from '@hyperfrontend/immutable-api-utils/built-in-copy/object'
import { createURL } from '@hyperfrontend/immutable-api-utils/built-in-copy/url'

// note: The only user a remote over SSH is read for, in both of its spellings.
const SSH_USER = 'git@'

// note: A port as an address writes it: digits and nothing else.
const PORT = /^[0-9]+$/

/**
 * Trims a remote's path to what names the repository: no surrounding slash, no `.git`.
 *
 * @param path - The text after the host.
 * @returns The trimmed text, empty when nothing is left.
 */
function repositoryPath(path: string): string {
  let trimmed = path.trim()
  while (trimmed.startsWith('/')) {
    trimmed = trimmed.slice(1)
  }
  while (trimmed.endsWith('/')) {
    trimmed = trimmed.slice(0, -1)
  }
  return trimmed.endsWith('.git') ? trimmed.slice(0, -4) : trimmed
}

/**
 * Reads a remote over SSH: `git@host:path`, or `ssh://git@host[:port]/path`.
 *
 * @param url - The trimmed remote.
 * @returns The parts, `null` when the path is empty, or `undefined` when the text is not such a remote.
 */
function parseSshRemote(url: string): ParsedRemote | null | undefined {
  const explicit = url.startsWith('ssh://')
  const afterScheme = explicit ? url.slice(6) : url
  if (!afterScheme.startsWith(SSH_USER)) {
    return undefined
  }
  const rest = afterScheme.slice(SSH_USER.length)
  const separators = [rest.indexOf(':'), rest.indexOf('/')].filter((index) => index !== -1).sort((left, right) => left - right)
  const separator = separators[0]
  if (separator === undefined) {
    return null
  }
  const hostname = rest.slice(0, separator).toLowerCase()
  let tail = rest.slice(separator + 1)
  let port: number | null = null
  const portEnd = tail.indexOf('/')
  // why: only the URL spelling has a port; after the colon of the short spelling, digits are the first segment of the path
  if (explicit && rest[separator] === ':' && portEnd !== -1 && PORT.test(tail.slice(0, portEnd))) {
    port = parseInt(tail.slice(0, portEnd), 10)
    tail = tail.slice(portEnd + 1)
  }
  const path = repositoryPath(tail)
  return hostname === '' || path === '' ? null : freeze({ protocol: 'ssh', hostname, port, path })
}

/**
 * Reads a remote over HTTP, in any of the spellings a manifest uses: `https://`, `http://`, `git+https://`, `git://`.
 *
 * @param url - The trimmed remote.
 * @returns The parts, or `null` when the text is no such remote or names no path.
 */
function parseHttpRemote(url: string): ParsedRemote | null {
  const unprefixed = url.startsWith('git+') ? url.slice(4) : url
  const overGit = unprefixed.startsWith('git://')
  let parsed: URL
  try {
    parsed = createURL(overGit ? `https://${unprefixed.slice(6)}` : unprefixed)
  } catch {
    return null
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    return null
  }
  const path = repositoryPath(parsed.pathname)
  if (path === '') {
    return null
  }
  return freeze({
    protocol: parsed.protocol === 'http:' ? 'http' : 'https',
    hostname: parsed.hostname,
    // why: the port of a `git://` remote is the Git protocol's own and says nothing about the web
    port: overGit || parsed.port === '' ? null : parseInt(parsed.port, 10),
    path,
  })
}

/**
 * Takes a Git remote, or the repository URL of a manifest, apart without knowing which host it names.
 * It reads `https://`, `http://`, `git+https://` and `git://` remotes, and the two spellings of a remote over SSH
 * for the user `git`: `git@host:path` and `ssh://git@host[:port]/path`.
 *
 * @param url - The remote, as Git or a manifest holds it.
 * @returns The parts, or `null` when the text is none of those spellings or names no path.
 *
 * @example A port of an SSH remote is SSH's, and is kept apart from the path
 * ```typescript
 * import { parseRemote } from '@hyperfrontend/forge/address'
 *
 * parseRemote('ssh://git@git.example.com:2222/team/app.git')
 * // => { protocol: 'ssh', hostname: 'git.example.com', port: 2222, path: 'team/app' }
 * ```
 *
 * @example The short spelling has no port, so digits after the colon belong to the path
 * ```typescript
 * import { parseRemote } from '@hyperfrontend/forge/address'
 *
 * parseRemote('git@git.example.com:2222/team/app.git')
 * // => { protocol: 'ssh', hostname: 'git.example.com', port: null, path: '2222/team/app' }
 * ```
 */
export function parseRemote(url: string): ParsedRemote | null {
  const trimmed = url.trim()
  const overSsh = parseSshRemote(trimmed)
  return overSsh === undefined ? parseHttpRemote(trimmed) : overSsh
}

/**
 * Answers the web origin of a remote: its own scheme, hostname and port for an HTTP remote, and `https` on the default port
 * for an SSH remote, whose port is not the web's.
 *
 * @param remote - A remote, taken apart.
 * @returns Scheme and authority, without a trailing slash.
 *
 * @example An HTTP remote keeps its port, and an SSH remote's port is left out
 * ```typescript
 * import { originOf, parseRemote } from '@hyperfrontend/forge/address'
 *
 * const overHttp = parseRemote('http://git.example.com:8080/team/app.git')
 * if (overHttp !== null) originOf(overHttp) // => 'http://git.example.com:8080'
 *
 * const overSsh = parseRemote('ssh://git@git.example.com:2222/team/app.git')
 * if (overSsh !== null) originOf(overSsh) // => 'https://git.example.com'
 * ```
 */
export function originOf(remote: ParsedRemote): string {
  if (remote.protocol === 'ssh') {
    return `https://${remote.hostname}`
  }
  return `${remote.protocol}://${remote.hostname}${remote.port === null ? '' : `:${remote.port}`}`
}

/**
 * Answers the home address a remote stands for when no scheme claims its host: the origin, a slash, the path.
 *
 * @param remote - A remote, taken apart.
 * @returns The address of the repository's home page, as far as anyone can say without knowing the host.
 *
 * @example Answering for a host no scheme claims
 * ```typescript
 * import { baseOf, parseRemote } from '@hyperfrontend/forge/address'
 *
 * const remote = parseRemote('git@git.example.com:team/app.git')
 * if (remote !== null) baseOf(remote) // => 'https://git.example.com/team/app'
 * ```
 */
export function baseOf(remote: ParsedRemote): string {
  return `${originOf(remote)}/${remote.path}`
}
