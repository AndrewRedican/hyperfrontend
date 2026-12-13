import { parsedUrl } from '../text'

/** What is wrong with a hook's URL: `invalid` for no URL Forge takes at all, `url-not-allowed` for one whose origin the settings do not list. */
export type HookUrlProblem = 'invalid' | 'url-not-allowed'

// note: The longest URL a hook may have, in characters.
const MOST_URL = 2048

/**
 * Judges a hook's URL: an absolute URL of at most 2,048 characters, with no user or password, whose origin is one the settings list as
 * outbound. Those origins are `https:`, or `http:` on a loopback host, so no hook is reached over plain `http:` anywhere else. The API
 * holds a new hook to it, and the worker holds every delivery to it again, since the settings may have changed since the hook was made.
 *
 * @param url - The URL as the request or the hook's record holds it.
 * @param outbound - The origins the settings allow Forge to contact.
 * @returns `null` for a URL Forge may post to, else what is wrong with it.
 *
 * @example A URL of an origin the settings list, and one of another
 * ```typescript
 * hookUrlProblem('https://ci.acme.example/hooks/forge', ['https://ci.acme.example']) // null
 * hookUrlProblem('https://elsewhere.example/hooks', ['https://ci.acme.example']) // 'url-not-allowed'
 * hookUrlProblem('https://user:password@ci.acme.example/', ['https://ci.acme.example']) // 'invalid'
 * ```
 */
export function hookUrlProblem(url: unknown, outbound: readonly string[]): HookUrlProblem | null {
  const parsed = typeof url === 'string' && url.length <= MOST_URL ? parsedUrl(url) : null
  // why: a user or a password in a URL would be a secret kept in the store and in every backup, and `fetch` refuses such a URL anyway
  if (parsed === null || parsed.username !== '' || parsed.password !== '') return 'invalid'
  return outbound.includes(parsed.origin) ? null : 'url-not-allowed'
}
