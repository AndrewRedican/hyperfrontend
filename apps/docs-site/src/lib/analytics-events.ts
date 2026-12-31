/**
 * The site's measurement taxonomy — every event that may ever reach Google
 * Analytics besides the route tracker's `page_view` is defined here, and only
 * here. The set is deliberately small: one event per meaningful action, not
 * one per click.
 *
 * | Event         | Parameters                          | Answers                                   |
 * | ------------- | ----------------------------------- | ----------------------------------------- |
 * | `demo_open`   | `demo_slug`, `demo_mode`            | which live demos visitors actually run    |
 * | `product_cta` | `product`, `destination`            | where a product page sends its readers    |
 * | `docs_cta`    | `cta`                               | whether the primary call to action works  |
 * | `repo_visit`  | `link_location`                     | who leaves for the source, and from where |
 * | `npm_visit`   | `package_name`                      | which packages readers go to install      |
 * | `search_open` | none                                | how often readers reach for search        |
 * | `share`       | `share_platform`, `page_path`       | which pages readers pass on               |
 *
 * Product interest needs no event of its own: a product page's views are its
 * `page_view`s. Parameters carry only fixed public identifiers (slugs,
 * product and package names, link locations, site paths) — never user-entered
 * content such as a search query, feedback text, or personal data. Delivery
 * rides {@link trackEvent}, so nothing leaves the page without a configured
 * measurement ID and granted analytics consent, and the hostee demo apps ship
 * no analytics at all — the host is the single reporter, so embedded, dialog,
 * and popup sessions cannot double-count.
 */
import type { ProductEvidenceKind, ProductId } from './products'
import { createSet } from '@hyperfrontend/immutable-api-utils/built-in-copy/set'
import { trackEvent } from './analytics'

/** How a demo session was presented when it opened. */
export type DemoOpenMode = 'embedded' | 'dialog' | 'popup'

/** Where an outbound repository link was activated. */
export type RepoLinkLocation = 'header' | 'hero' | 'value-proposition' | 'footer'

/** The primary documentation calls to action the site currently renders. */
export type DocsCta = 'hero-get-started' | 'value-prop-get-started'

/**
 * Every event name in the taxonomy, `page_view` aside. The operator report
 * asks Google Analytics for exactly these, so an event added here is reported
 * without a second list to keep in step.
 */
export const MEASURED_EVENT_NAMES = ['demo_open', 'product_cta', 'docs_cta', 'repo_visit', 'npm_visit', 'search_open', 'share'] as const

/** One event name of the taxonomy. */
export type MeasuredEventName = (typeof MEASURED_EVENT_NAMES)[number]

/**
 * Where a product page's call to action leads: a kind of evidence from the
 * product model, or the getting-started path.
 */
export type ProductCtaDestination = ProductEvidenceKind | 'get-started'

/** One demo-open report per (slug, mode) per page life — carousel remounts and reconnects stay one open. */
const reportedDemoOpens = createSet<string>()

/**
 * Reports a live demo becoming active in a presentation mode.
 *
 * @param slug - The demo's manifest slug.
 * @param mode - How the session is presented.
 */
export function trackDemoOpen(slug: string, mode: DemoOpenMode): void {
  const key = `${slug}:${mode}`
  if (reportedDemoOpens.has(key)) {
    return
  }
  reportedDemoOpens.add(key)
  trackEvent('demo_open', { demo_slug: slug, demo_mode: mode })
}

/**
 * Reports the primary documentation call to action being followed.
 *
 * @param cta - Which call to action was activated.
 */
export function trackDocsCta(cta: DocsCta): void {
  trackEvent('docs_cta', { cta })
}

/**
 * Reports a product page's call to action being followed.
 *
 * @param product - The product whose page holds the call to action.
 * @param destination - What kind of destination it leads to.
 */
export function trackProductCta(product: ProductId, destination: ProductCtaDestination): void {
  trackEvent('product_cta', { product, destination })
}

/**
 * Reports an outbound visit to the GitHub repository.
 *
 * @param location - Where on the page the link was activated.
 */
export function trackRepoVisit(location: RepoLinkLocation): void {
  trackEvent('repo_visit', { link_location: location })
}

/**
 * Reports an outbound visit to a package on npm.
 *
 * @param packageName - The public npm package name the link targets.
 */
export function trackNpmVisit(packageName: string): void {
  trackEvent('npm_visit', { package_name: packageName })
}

/** Share destinations the share menu offers. */
export type SharePlatform = 'native' | 'linkedin' | 'x' | 'whatsapp' | 'copy-link'

/**
 * Reports the site search dialog being opened.
 */
export function trackSearchOpen(): void {
  trackEvent('search_open')
}

/**
 * Reports a page being shared. The query the user typed into search is never
 * reported; the shared route is a fixed public identifier.
 *
 * @param platform - The share destination that was activated.
 * @param path - Site-relative route of the shared page.
 */
export function trackShare(platform: SharePlatform, path: string): void {
  trackEvent('share', { share_platform: platform, page_path: path })
}

/**
 * Clears the per-page dedupe state. Test seam only.
 */
export function resetCampaignDedupe(): void {
  reportedDemoOpens.clear()
}
