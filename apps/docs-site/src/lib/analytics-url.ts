/**
 * What a page's address may tell Google Analytics.
 *
 * The site carries reader-typed text in query strings (the guides index and
 * the demos catalogue keep their search in `?q=`), and fragments name only
 * headings. So a measured address
 * is the origin and path, plus the campaign parameters the site's owner wrote
 * into a link: those are the reason campaign measurement exists, and no visitor
 * types them. A short `?ref=<id>` mark stands in for them where a full set of
 * `utm_*` tags would be unwieldy (a slide, a QR code, a chat message). Click
 * identifiers that join a visit to an advertising account are kept only under
 * the advertising grant.
 */
import { createSet } from '@hyperfrontend/immutable-api-utils/built-in-copy/set'
import { createURL, createURLSearchParams } from '@hyperfrontend/immutable-api-utils/built-in-copy/url'

/** Campaign parameters an advertiser writes into a link, kept under the analytics grant. */
const CAMPAIGN_PARAMETERS = createSet(['utm_source', 'utm_medium', 'utm_campaign', 'utm_term', 'utm_content', 'utm_id'])

/** Google Ads click identifiers, kept only under the advertising grant. */
const AD_CLICK_PARAMETERS = createSet(['gclid', 'gbraid', 'wbraid'])

/** The longest campaign value kept: tags name campaigns, they do not carry text. */
export const CAMPAIGN_VALUE_MAX = 100

/** The short referral mark: lower-case letters, digits and hyphens, starting with a letter or digit. */
const REF_MARK = /^[a-z0-9][a-z0-9-]{0,39}$/

/**
 * Judges whether a campaign value may be measured. A value with `@` is refused
 * because some mailing tools write the recipient's address into a tag, and a
 * value past {@link CAMPAIGN_VALUE_MAX} because no campaign name is that long.
 *
 * @param value - A `utm_*` value as the link carries it.
 * @returns `true` when the value names a campaign and nothing more.
 */
function isCampaignValue(value: string): boolean {
  return value !== '' && value.length <= CAMPAIGN_VALUE_MAX && !value.includes('@')
}

/** The grants that decide which parameters survive. */
export interface MeasuredAddressGrants {
  /** Whether the visitor granted advertising measurement. */
  advertising: boolean
}

/**
 * The address of the page on screen as Google Analytics may receive it.
 *
 * @param href - The page's full address, usually `window.location.href`.
 * @param grants - The visitor's advertising grant.
 * @returns Origin and path with only the allowed parameters, or `''` when `href` is not an absolute URL.
 * @example
 * ```ts
 * measuredPageLocation('https://www.hyperfrontend.dev/docs/guides/?q=retry&utm_source=x#top', { advertising: false })
 * // 'https://www.hyperfrontend.dev/docs/guides/?utm_source=x'
 * measuredPageLocation('https://www.hyperfrontend.dev/?ref=launch-post', { advertising: false })
 * // 'https://www.hyperfrontend.dev/?utm_source=ref&utm_medium=link&utm_campaign=launch-post'
 * ```
 */
export function measuredPageLocation(href: string, grants: MeasuredAddressGrants): string {
  const url = parseAbsolute(href)
  if (url === null) {
    return ''
  }
  const kept = createURLSearchParams()
  for (const [name, value] of url.searchParams) {
    if ((CAMPAIGN_PARAMETERS.has(name) && isCampaignValue(value)) || (grants.advertising && AD_CLICK_PARAMETERS.has(name))) {
      kept.append(name, value)
    }
  }
  // why: Google Analytics reads only utm_* tags, so a ref mark is measured as the campaign it names; a link's own tags win
  const ref = url.searchParams.get('ref')
  if (ref !== null && REF_MARK.test(ref) && !kept.has('utm_source')) {
    kept.set('utm_source', 'ref')
    kept.set('utm_medium', 'link')
    kept.set('utm_campaign', ref)
  }
  const query = kept.toString()
  return `${url.origin}${url.pathname}${query === '' ? '' : `?${query}`}`
}

/**
 * The address a visitor came from as Google Analytics may receive it: origin
 * and path only, because another site's query string is that site's business.
 *
 * @param referrer - The previous address, usually `document.referrer` or the last measured page.
 * @returns Origin and path, or `''` when there is no usable referrer.
 * @example
 * ```ts
 * measuredReferrer('https://www.google.com/search?q=hyperfrontend') // 'https://www.google.com/search'
 * ```
 */
export function measuredReferrer(referrer: string): string {
  const url = parseAbsolute(referrer)
  return url === null ? '' : `${url.origin}${url.pathname}`
}

/**
 * Parses an absolute http(s) URL.
 *
 * @param value - The candidate address.
 * @returns The URL, or `null` when it is empty, relative, malformed or not http(s).
 */
function parseAbsolute(value: string): URL | null {
  if (value === '') {
    return null
  }
  try {
    const url = createURL(value)
    return url.protocol === 'http:' || url.protocol === 'https:' ? url : null
  } catch {
    return null
  }
}
