/* lint-disable workspace/lib-require-jsdoc-example */
import type { Capability } from '../capability'
import type { HostEnvironment, HostFetch } from '../host-environment'
import type { HostRest } from './transport'
import { createURL } from '@hyperfrontend/immutable-api-utils/built-in-copy/url'
import { absent, present } from '../capability'
import { hostRest } from './transport'

/** What differs between hosts before a call is made. */
export interface HostProfile {
  /** The key of the host's address scheme. */
  readonly kind: string
  /** The host's name, for a person. */
  readonly name: string
  /** Where a token comes from, as the end of a sentence. */
  readonly tokenSource: string
  /** Whether a repository's path may have more than two segments. */
  readonly nested: boolean
  /** What the host's explanation of a wait reads like where nothing else tells it from a refusal, or null. */
  readonly limitPhrase: RegExp | null
  /** The root of the API of an instance at a web origin. */
  rootOf(origin: string): string
  /** The path of a repository's routes below the root. */
  baseOf(path: string): string
  /** The headers of every call. */
  headersOf(token: string): Readonly<Record<string, string>>
  /** The root files are uploaded to, from the API's root without a trailing slash; the API's root itself where absent. */
  uploadsOf?(root: string): string
}

// note: What every host allows in a segment of a repository's path.
const SEGMENT = /^[A-Za-z0-9._-]+$/

// note: What a token is made of: visible ASCII, which a header can carry.
const TOKEN = /^[\x21-\x7e]+$/

// note: The loopback addresses, as a parsed URL writes them.
const LOOPBACK = /^(?:localhost|127\.[0-9]{1,3}\.[0-9]{1,3}\.[0-9]{1,3}|\[::1\])$/

/**
 * Tells whether a path names a repository. A segment of dots alone would walk out of the repository's routes.
 *
 * @param path - The path below the host's origin.
 * @param nested - Whether more than two segments are allowed.
 * @returns Whether calls may be made below it.
 */
function isRepositoryPath(path: string, nested: boolean): boolean {
  const segments = path.split('/')
  return (
    segments.length >= 2 &&
    (nested || segments.length === 2) &&
    segments.every((segment) => SEGMENT.test(segment) && segment !== '.' && segment !== '..')
  )
}

/**
 * Reads the root of an API.
 *
 * @param text - The address, as given or derived.
 * @returns The root without a trailing slash, or null where it is no plain web address.
 */
function readRoot(text: string): URL | null {
  try {
    const root = createURL(text)
    const plain = root.username === '' && root.password === '' && root.search === '' && root.hash === ''
    return plain && (root.protocol === 'https:' || root.protocol === 'http:') ? root : null
  } catch {
    return null
  }
}

/**
 * Answers where an instance is mounted: what its API's root has before the path every instance of the host has it at.
 *
 * @param root - The root of the API, as it was given.
 * @param usual - The root of an instance that has its origin for itself.
 * @returns The path, with its leading slash, or the empty text where there is none or the API has an origin of its own.
 */
function mountOf(root: URL, usual: URL | null): string {
  const given = root.pathname.endsWith('/') ? root.pathname.slice(0, -1) : root.pathname
  return usual !== null && root.origin === usual.origin && given.endsWith(usual.pathname) ? given.slice(0, -usual.pathname.length) : ''
}

/**
 * Opens the API of one repository, or says why it cannot be: nothing is asked of the host to find out.
 *
 * @param environment - The repository, the token, the API's root and how a request is sent.
 * @param profile - What the host does its own way.
 * @param capability - What the calls are opened for, in words, for the reason there are none.
 * @returns The calls of the repository's API, or the reason there are none.
 */
export function openHost(environment: HostEnvironment, profile: HostProfile, capability: string): Capability<HostRest> {
  const { repository, token } = environment
  const { name } = profile
  if (repository === null) {
    return absent(`No repository was given, so ${name} has no ${capability} to answer for.`)
  }
  if (repository.host.kind !== profile.kind) {
    return absent(`${repository.base} is not a repository on ${name}.`)
  }
  if (token === null || token === '') {
    return absent(`There is no token for ${repository.host.origin}: ${profile.tokenSource}.`)
  }
  if (!TOKEN.test(token)) {
    return absent(`The token for ${repository.host.origin} holds a character no header can carry.`)
  }
  const usual = profile.rootOf(repository.host.origin)
  const root = readRoot(environment.apiRoot ?? usual)
  if (root === null) {
    return absent(`The API root given for ${repository.host.origin} is not a plain web address.`)
  }
  const mount = mountOf(root, readRoot(usual))
  // why: an HTTPS remote holds the mount and an SSH one does not, and a group may have the mount's name, so cutting it off could name another repository
  if (mount !== '' && `/${repository.path}/`.startsWith(`${mount}/`)) {
    return absent(
      `${repository.base} holds the path its instance is mounted at: give the repository's path as it is below ${root.origin}${mount}.`
    )
  }
  if (!isRepositoryPath(repository.path, profile.nested)) {
    return absent(`${repository.base} does not name a repository the way ${name} does.`)
  }
  if (root.protocol === 'http:' && !LOOPBACK.test(root.hostname)) {
    return absent(`The API at ${root.origin} is plain HTTP, which would show the token to everyone on the way.`)
  }
  const fetch: HostFetch = environment.fetch ?? ((address, init) => globalThis.fetch(address, init))
  const href = root.href.endsWith('/') ? root.href.slice(0, -1) : root.href
  return present(
    hostRest({
      host: name,
      root: href,
      uploads: profile.uploadsOf?.(href) ?? href,
      base: profile.baseOf(repository.path),
      token,
      limitPhrase: profile.limitPhrase,
      headers: profile.headersOf(token),
      fetch,
    })
  )
}
