/**
 * Writes a link to one of the site's own pages the way the site serves it.
 *
 * @module lib/canonical-href
 */

/** Hosts that mean this site in an absolute link: the one it is served from, and the bare domain that redirects to it. */
const SELF_HOSTS = ['www.hyperfrontend.dev', 'hyperfrontend.dev']

/** A path whose last segment carries an extension names a file, not a page. */
const FILE_PATH = /\.[a-z0-9]+$/i

/**
 * The site-relative part of a link that points at this site, or null for a link that points elsewhere or nowhere.
 *
 * @param href - The link as written
 * @returns The path with its query and fragment, starting with `/`, or null
 */
function sitePart(href: string): string | null {
  if (href.startsWith('/') && !href.startsWith('//')) return href
  for (const host of SELF_HOSTS) {
    for (const scheme of ['https://', 'http://']) {
      const origin = `${scheme}${host}`
      if (href === origin) return '/'
      if (href.startsWith(`${origin}/`) || href.startsWith(`${origin}?`) || href.startsWith(`${origin}#`)) {
        const rest = href.slice(origin.length)
        return rest.startsWith('/') ? rest : `/${rest}`
      }
    }
  }
  return null
}

/** A site-relative link taken apart. */
interface SiteLink {
  /** The path, starting with `/` */
  pathname: string
  /** The query and fragment, as written, or an empty string */
  suffix: string
}

/**
 * Take apart a link that points at this site.
 *
 * @param href - The link as written
 * @returns Its path and the query and fragment after it, or null for a link that points elsewhere or nowhere
 */
function siteLink(href: string): SiteLink | null {
  const part = sitePart(href)
  if (part === null) return null
  const cut = part.search(/[?#]/)
  return cut === -1 ? { pathname: part, suffix: '' } : { pathname: part.slice(0, cut), suffix: part.slice(cut) }
}

/**
 * Write a link to one of the site's own pages in the form the site serves and names canonical:
 * site-relative, with the trailing slash every page route carries, its query and fragment kept.
 *
 * Every page answers at its trailing-slash address and names that address canonical. The static
 * host also answers the address without the slash, with the same page, so a link written without
 * it works for a reader but hands a crawler a second address for the page, which it must fold
 * back through the canonical link. An absolute link to the site is made site-relative, because
 * the bare domain answers with a redirect and a preview build is served from another origin.
 * A link to a file (an extension on its last segment), to another site, or to an anchor on the
 * same page is returned as written.
 *
 * @param href - The link as written
 * @returns The link the site should render
 * @example
 * ```typescript
 * canonicalHref('/docs/libraries/features#install') // '/docs/libraries/features/#install'
 * canonicalHref('https://hyperfrontend.dev/docs/guides?type=tutorial') // '/docs/guides/?type=tutorial'
 * canonicalHref('/llms.txt') // '/llms.txt'
 * canonicalHref('https://github.com/x') // 'https://github.com/x'
 * ```
 */
export function canonicalHref(href: string): string {
  const link = siteLink(href)
  if (link === null) return href
  const { pathname, suffix } = link
  return pathname.endsWith('/') || FILE_PATH.test(pathname) ? `${pathname}${suffix}` : `${pathname}/${suffix}`
}

/**
 * The route of the page a link points at on this site, in its trailing-slash form, or null when
 * the link points at a file, at another site, or only at an anchor on the same page.
 *
 * @param href - The link as written
 * @returns The page route, such as `/docs/guides/`, or null
 * @example
 * ```typescript
 * linkedPageRoute('/docs/guides?type=tutorial') // '/docs/guides/'
 * linkedPageRoute('/docs/quick-start.md') // null
 * ```
 */
export function linkedPageRoute(href: string): string | null {
  const pathname = siteLink(href)?.pathname
  if (pathname === undefined || FILE_PATH.test(pathname)) return null
  return pathname.endsWith('/') ? pathname : `${pathname}/`
}
