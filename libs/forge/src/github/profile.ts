import type { HostProfile } from '../rest/open-host'
import type { PageSize } from '../rest/pages'
import { freeze } from '@hyperfrontend/immutable-api-utils/built-in-copy/object'

// note: The one origin whose API is served from another host.
const PUBLIC_ORIGIN = 'https://github.com'

// note: The API of that origin.
const PUBLIC_API = 'https://api.github.com'

// note: The web origin of a GHE.com account, whose API is served under `api.` of the same name.
const OWN_ORIGIN = /^https:\/\/([a-z0-9-]+\.ghe\.com)$/

// note: An API of GitHub's own on a name of its own, github.com's or a GHE.com account's, whose files go to the same name under `uploads.`.
const OWN_API = /^https:\/\/api\.((?:[a-z0-9-]+\.ghe\.com)|github\.com)$/

// note: The end of the root of a GitHub Enterprise Server's API, below whatever it is mounted at.
const SERVER_API = '/api/v3'

/** The longest page GitHub answers. */
export const PAGE: PageSize = /*#__PURE__*/ freeze({ name: 'per_page', count: 100, fewer: 25 })

/**
 * Answers where GitHub takes files, from the root of its API: never from an address an answer names, so the token goes only where the
 * root says.
 *
 * @param root - The root of the API, without a trailing slash.
 * @returns The root files are uploaded to.
 *
 * @example The three kinds of root
 * ```typescript
 * uploadsOf('https://api.github.com') // => 'https://uploads.github.com'
 * uploadsOf('https://github.example.com/api/v3') // => 'https://github.example.com/api/uploads'
 * uploadsOf('http://127.0.0.1:3000') // => 'http://127.0.0.1:3000'
 * ```
 */
export function uploadsOf(root: string): string {
  const own = OWN_API.exec(root)
  if (own !== null) return `https://uploads.${own[1] as string}`
  return root.endsWith(SERVER_API) ? `${root.slice(0, -SERVER_API.length)}/api/uploads` : root
}

/**
 * Answers where GitHub's API is for a web origin, where nothing names its root.
 *
 * @param origin - The web origin of the server, without a trailing slash.
 * @returns The root of its API.
 *
 * @example The three kinds of server
 * ```typescript
 * rootOf('https://github.com') // => 'https://api.github.com'
 * rootOf('https://acme.ghe.com') // => 'https://api.acme.ghe.com'
 * rootOf('https://github.example.com') // => 'https://github.example.com/api/v3'
 * ```
 */
export function rootOf(origin: string): string {
  if (origin === PUBLIC_ORIGIN) return PUBLIC_API
  const own = OWN_ORIGIN.exec(origin)
  return own === null ? `${origin}${SERVER_API}` : `https://api.${own[1] as string}`
}

/** How GitHub's API is reached and called. */
export const PROFILE: HostProfile = /*#__PURE__*/ freeze({
  kind: 'github',
  name: 'GitHub',
  tokenSource: 'GH_TOKEN or GITHUB_TOKEN holds one for github.com, or for the server GITHUB_SERVER_URL names',
  nested: false,
  // why: GitHub's limit on many calls in a short time may come as a bare 403, with nothing but its words to tell it by
  limitPhrase: /secondary rate limit|abuse detection/i,
  rootOf,
  baseOf: (path: string) => `/repos/${path}`,
  headersOf: (token: string) => ({
    accept: 'application/vnd.github+json',
    authorization: `Bearer ${token}`,
    'x-github-api-version': '2022-11-28',
  }),
  uploadsOf,
})
