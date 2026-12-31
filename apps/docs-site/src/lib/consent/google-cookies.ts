/**
 * Removes the cookies Google's tags set on this site once the grant that let
 * them exist is gone: withdrawn mid-visit, expired, or never given on this
 * device. Consent Mode stops new writes, but it leaves cookies already written
 * in place until they expire, which for `_ga` is two years.
 */
import type { ConsentChoices } from './consent'

/** A cookie-name suffix Google writes: letters and digits only. */
const ID_SUFFIX = /^[A-Za-z0-9]+$/

/**
 * Judges whether a cookie is one Google Analytics sets: `_ga`, or one `_ga_<container>` per measurement ID.
 *
 * @param name - A cookie name visible to the page.
 * @returns `true` for Google Analytics' own cookies.
 */
function isAnalyticsCookie(name: string): boolean {
  return name === '_ga' || (name.startsWith('_ga_') && ID_SUFFIX.test(name.slice(4)))
}

/**
 * Judges whether a cookie is one Google Ads conversion measurement sets: `_gcl_au`, `_gcl_aw`, `_gcl_gb`, `_gcl_dc` and kin.
 *
 * @param name - A cookie name visible to the page.
 * @returns `true` for Google Ads' own cookies.
 */
function isAdvertisingCookie(name: string): boolean {
  return name.startsWith('_gcl_') && ID_SUFFIX.test(name.slice(5))
}

/** The cookie access the cleaner needs — `document.cookie`-shaped, injectable for tests. */
export interface CookieJar {
  /** Every cookie visible to the page, as `document.cookie` returns them. */
  read(): string
  /** Writes one cookie string, as assigning `document.cookie` does. */
  write(cookie: string): void
}

/**
 * Names of the cookies currently visible to the page.
 *
 * @param jar - Where cookies are read from.
 * @returns Each cookie name once.
 */
function cookieNames(jar: CookieJar): string[] {
  return jar
    .read()
    .split(';')
    .map((pair) => pair.split('=')[0].trim())
    .filter((name) => name !== '')
}

/**
 * Every domain a cookie for this host may have been set on: the host and each
 * parent domain, because Google's tags set theirs on the widest domain the
 * browser allows, and a cookie is removed only by naming the domain it has.
 *
 * @param hostname - The page's host name.
 * @returns The host and its parent domains, widest last; a single-label host gives only itself.
 */
export function cookieDomains(hostname: string): string[] {
  const labels = hostname.split('.')
  const domains: string[] = []
  for (let index = 0; index < labels.length - 1; index += 1) {
    domains.push(labels.slice(index).join('.'))
  }
  return domains.length === 0 ? [hostname] : domains
}

/**
 * Expires every Google cookie a missing grant no longer allows.
 *
 * @param choices - The grants in force; a category that is not granted loses its cookies.
 * @param jar - Where cookies are read and written.
 * @param hostname - The page's host name, for the domains the cookies may sit on.
 * @returns The names of the cookies expired.
 * @example
 * ```ts
 * clearUngrantedGoogleCookies({ analytics: false, advertising: false }, documentCookieJar(), location.hostname)
 * ```
 */
export function clearUngrantedGoogleCookies(choices: ConsentChoices, jar: CookieJar, hostname: string): string[] {
  const doomed = cookieNames(jar).filter(
    (name) => (!choices.analytics && isAnalyticsCookie(name)) || (!choices.advertising && isAdvertisingCookie(name))
  )
  const expiry = 'expires=Thu, 01 Jan 1970 00:00:00 GMT; max-age=0; path=/'
  for (const name of doomed) {
    jar.write(`${name}=; ${expiry}`)
    for (const domain of cookieDomains(hostname)) {
      jar.write(`${name}=; ${expiry}; domain=${domain}`)
    }
  }
  return doomed
}

/**
 * The page's own cookie jar.
 *
 * @returns A {@link CookieJar} over `document.cookie`.
 */
export function documentCookieJar(): CookieJar {
  return {
    read: () => document.cookie,
    write: (cookie) => {
      document.cookie = cookie
    },
  }
}
