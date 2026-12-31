/**
 * Google tag plumbing, gated end to end by the consent store.
 *
 * The site runs Consent Mode v2 in **basic** form: until the visitor grants
 * an optional category, no Google library loads and no analytics or
 * advertising request leaves the page — not even cookieless pings. Granting
 * analytics configures GA4; granting advertising configures the Ads tag
 * (when an Ads ID exists); withdrawing pushes a denied consent update, turns
 * the GA4 tag off for the rest of the page's life and removes the cookies
 * Google set. Everything is a no-op while the measurement ID is empty, which
 * is the permanent state of development, review, and test builds, and on
 * any origin but the site's canonical one, so a production export served
 * somewhere else measures nothing. The measurement ID is a public constant
 * here, overridable by environment; development and review builds set it to
 * `''`.
 */
import type { StoredConsent } from './consent/consent'
import { createURL } from '@hyperfrontend/immutable-api-utils/built-in-copy/url'
import { measuredPageLocation, measuredReferrer } from './analytics-url'
import { consentStore } from './consent/consent'
import { googleConsentSignals } from './consent/google-consent'
import { clearUngrantedGoogleCookies, documentCookieJar } from './consent/google-cookies'
import { SITE_URL } from './site'

/**
 * The production GA4 property's measurement ID (`G-…`), or `''` while the site
 * has none. It is public, as every page that loads the tag shows it, so it
 * lives here beside the site's other public addresses rather than in a
 * deployment secret.
 */
export const DEPLOYED_GA_MEASUREMENT_ID = 'G-21WSBXF5M7'

/**
 * GA4 measurement ID (`G-…`) the site reports to: `NEXT_PUBLIC_GA_MEASUREMENT_ID`
 * when the build sets it, {@link DEPLOYED_GA_MEASUREMENT_ID} otherwise. An empty
 * value turns measurement off, which is how local development and review
 * builds stay silent. When it is empty, no analytics script renders and every
 * helper in this module is a no-op. Where it is set, {@link measurementAvailable}
 * still lets it run only on the canonical origin.
 *
 * The env var must be read with dot access: Next only inlines `NEXT_PUBLIC_*`
 * values into client bundles for the `process.env.X` spelling — bracket access
 * compiles to `undefined` in the browser. `??`, not `||`, so an explicit `''`
 * silences the default instead of falling back to it.
 */
export const GA_MEASUREMENT_ID = process.env.NEXT_PUBLIC_GA_MEASUREMENT_ID ?? DEPLOYED_GA_MEASUREMENT_ID

/**
 * Google Ads account ID (`AW-…`) used for conversion tracking. Optional —
 * conversion reporting is disabled when unset.
 *
 * Read with dot access for the same client-bundle inlining reason as
 * {@link GA_MEASUREMENT_ID}.
 */
export const GOOGLE_ADS_ID = process.env.NEXT_PUBLIC_GOOGLE_ADS_ID

/**
 * How long the GA4 property keeps event-level and user-level data, in months.
 * This is what /privacy tells visitors, so the property's Data retention
 * setting (Admin → Data collection and modification → Data retention) must
 * hold the same value; Google offers 2 or 14 on a standard property.
 */
export const GA_DATA_RETENTION_MONTHS = 2

/**
 * Whether the advertising category has anything behind it. Without an Ads ID
 * there is nothing to grant, so the consent experience does not ask for it.
 */
export const ADVERTISING_AVAILABLE = GOOGLE_ADS_ID !== undefined && GOOGLE_ADS_ID !== ''

declare global {
  /** Browser window augmented with the Google tag globals gtag.js relies on. */
  interface Window {
    /** Google tag command queue; created by the analytics bootstrap script or the first queued command. */
    dataLayer?: unknown[]
    /** Google tag command function; forwards its arguments onto the data layer. */
    gtag?: (...args: unknown[]) => void
    /** gtag.js's documented per-ID off switch: while `true`, the tag for that ID sets no cookie and sends nothing. */
    [disable: `ga-disable-${string}`]: boolean | undefined
  }
}

/**
 * Judges whether measurement may run in this page at all: a measurement ID was
 * built in, the code runs in a browser, and the page is served from the
 * site's canonical origin. Build-time gating keeps the ID out of every build
 * but production's; the origin check keeps a production export that is served
 * anywhere else (a local copy, a provider's preview address) from reporting
 * into the production property.
 *
 * @returns `true` only where measurement and its consent experience belong.
 */
export function measurementAvailable(): boolean {
  if (!GA_MEASUREMENT_ID || typeof window === 'undefined') {
    return false
  }
  try {
    return window.location.origin === createURL(SITE_URL).origin
  } catch {
    return false
  }
}

/**
 * Queue a Google tag command, installing the standard `gtag` stub first when
 * the bootstrap script has not run yet so early commands are still delivered
 * once gtag.js loads.
 *
 * @param args - Positional gtag command arguments (command, target, params)
 */
function callGtag(...args: unknown[]): void {
  window.dataLayer = window.dataLayer ?? []
  if (!window.gtag) {
    window.gtag = function gtag(): void {
      // why: gtag.js only replays queue entries shaped like an arguments object, so the raw arguments object is pushed instead of an array
      // lint-disable-next-line prefer-rest-params
      window.dataLayer?.push(arguments)
    }
  }
  window.gtag(...args)
}

/** Tags configured this page life — each Google tag gets exactly one `config` no matter how often consent changes. */
const configured = { ga: false, ads: false }

/** The page context every hit carries, in GA4's parameter names. */
interface PageContext {
  /** The page's address, reduced by {@link measuredPageLocation}. */
  page_location: string
  /** The previous address, reduced by {@link measuredReferrer}. */
  page_referrer: string
  /** The document's title. */
  page_title: string
}

/**
 * Sets the page context every later hit carries — address, referrer, title —
 * reduced to what {@link measuredPageLocation} allows. gtag.js otherwise reads
 * `document.location` for every hit, query string included.
 *
 * @param referrer - The previous address, already measured or raw.
 * @param advertising - Whether the advertising grant is in force.
 * @returns The reduced context, as pushed to gtag.
 */
function setPageContext(referrer: string, advertising: boolean): PageContext {
  const context: PageContext = {
    page_location: measuredPageLocation(window.location.href, { advertising }),
    page_referrer: measuredReferrer(referrer),
    page_title: document.title,
  }
  // why: a value given to `config` would outrank every later `set`, so the context is only ever set, never configured, and each navigation's `set` replaces the last
  callGtag('set', context)
  return context
}

/**
 * Applies a consent decision to the Google layer. Safe to call repeatedly:
 *
 * - removes the cookies of every category the decision does not grant, and
 *   with no decision (never made, or lapsed) the cookies of both;
 * - pushes the Consent Mode v2 update;
 * - switches the GA4 tag off while analytics is not granted, so a tag still
 *   loaded after a withdrawal sends nothing, not even its own automatic events;
 * - configures whichever granted tags are not configured yet.
 *
 * A no-op where {@link measurementAvailable} is `false`.
 *
 * @param decision - The stored decision to apply, usually `consentStore.getDecision()`.
 */
export function applyConsentToGoogleTags(decision: StoredConsent | null): void {
  if (!measurementAvailable() || !GA_MEASUREMENT_ID) {
    return
  }
  const choices = decision ?? { analytics: false, advertising: false }
  window[`ga-disable-${GA_MEASUREMENT_ID}`] = !choices.analytics
  if (decision !== null) {
    callGtag('consent', 'update', googleConsentSignals(decision))
  }
  clearUngrantedGoogleCookies(choices, documentCookieJar(), window.location.hostname)
  if (decision === null) {
    return
  }
  if (decision.analytics && !configured.ga) {
    configured.ga = true
    setPageContext(document.referrer, decision.advertising)
    // why: page views ride the route tracker, not gtag's own history hooks — send_page_view stays off so App Router navigations count exactly once.
    callGtag('config', GA_MEASUREMENT_ID, { send_page_view: false })
  }
  if (decision.advertising && ADVERTISING_AVAILABLE && !configured.ads) {
    configured.ads = true
    callGtag('config', GOOGLE_ADS_ID)
  }
}

/**
 * Judges whether the Google tag library should be on the page at all — basic
 * consent mode loads it only after some optional category is granted.
 *
 * @param decision - The stored decision, or `null` before any choice.
 * @returns `true` once an optional grant justifies loading gtag.js.
 */
export function shouldLoadGoogleTag(decision: StoredConsent | null): boolean {
  if (!measurementAvailable() || decision === null) {
    return false
  }
  return decision.analytics || (decision.advertising && ADVERTISING_AVAILABLE)
}

/**
 * Send a GA4 event. A no-op outside the browser, when analytics is not
 * configured, or until the visitor grants the analytics category — callers
 * never need to gate on environment or consent themselves. The event goes to
 * the GA4 tag alone, never to a configured Ads tag: advertising receives only
 * what is deliberately sent to it.
 *
 * @param name - GA4 event name (e.g., 'page_view', 'demo_open')
 * @param params - Event parameters forwarded to gtag
 */
export function trackEvent(name: string, params?: Record<string, unknown>): void {
  if (!measurementAvailable() || !consentStore.isGranted('analytics')) {
    return
  }
  callGtag('event', name, { ...params, send_to: GA_MEASUREMENT_ID })
}

/**
 * Reports the page on screen: sets the reduced page context, then sends one
 * `page_view` carrying it. Sends nothing without the analytics grant.
 *
 * @param referrer - Where the visitor came from: `document.referrer` for the first page, the last measured address after a client-side navigation.
 * @returns The measured address, for the next page's referrer, or `null` when nothing was sent.
 */
export function trackPageView(referrer: string): string | null {
  if (!measurementAvailable() || !consentStore.isGranted('analytics')) {
    return null
  }
  const context = setPageContext(referrer, consentStore.isGranted('advertising'))
  callGtag('event', 'page_view', { ...context, send_to: GA_MEASUREMENT_ID })
  return context.page_location
}
