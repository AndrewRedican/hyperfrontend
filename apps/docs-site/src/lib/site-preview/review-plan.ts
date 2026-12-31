/**
 * Plans a local review of the site: the ports it takes, what each relays, and the environment the site is built or served with.
 *
 * @module lib/site-preview/review-plan
 */
import type { DemoOrigin } from '../demo-origins'
import { createError } from '@hyperfrontend/immutable-api-utils/built-in-copy/error'
import { entries, fromEntries } from '@hyperfrontend/immutable-api-utils/built-in-copy/object'
import { createURL } from '@hyperfrontend/immutable-api-utils/built-in-copy/url'
import { DEMO_ORIGINS } from '../demo-origins'
import { isLoopbackOrigin } from './relay-address'

/** How a review serves the site: the dev server, or a static export built for it. */
export type ReviewMode = 'dev' | 'built'

/** A service the site reads in the browser, as the site declares it. */
export interface ServiceDeclaration {
  /** Short name a reviewer points the relay elsewhere by */
  readonly name: string
  /** Path the relay answers it under, on the site's own port */
  readonly prefix: string
  /** The `NEXT_PUBLIC_*` variable that points the site at it */
  readonly variable: string
  /** The deployed origin, without a trailing slash */
  readonly deployed: string
}

/** A service relay of one review. */
export interface ServiceRelay extends ServiceDeclaration {
  /** The origin the relay reaches: the deployed one, or a service on this machine the reviewer named */
  readonly upstream: string
  /** Whether a request other than a read is passed on, which only an upstream on this machine is sent */
  readonly writable: boolean
}

/** A relay standing a deployed demo on a loopback port, so the reviewed site may frame it. */
export interface DemoRelay {
  /** The demo's manifest slug */
  readonly slug: string
  /** The loopback port */
  readonly port: number
  /** The deployed origin, without a trailing slash */
  readonly upstream: string
}

/** What a review takes and how the site is served in it. */
export interface ReviewPlan {
  /** How the site is served */
  readonly mode: ReviewMode
  /** The port a reviewer opens */
  readonly port: number
  /** Every port the review listens on, the one a reviewer opens first */
  readonly ports: readonly number[]
  /** The service relays */
  readonly services: readonly ServiceRelay[]
  /** The demo relays, none unless the deployed demos were asked for */
  readonly demos: readonly DemoRelay[]
  /** Variables the site is built or served with, over whatever the environment holds */
  readonly siteEnv: Readonly<Record<string, string>>
}

/** What a review is asked to be. */
export interface ReviewRequest {
  /** How the site is served */
  readonly mode: ReviewMode
  /** The port a reviewer opens */
  readonly port: number
  /** Whether the deployed demos are relayed; otherwise the site embeds each demo from the port it is served on locally */
  readonly deployedDemos: boolean
  /** The services the site reads in the browser */
  readonly services: readonly ServiceDeclaration[]
  /** Services to reach on this machine in place of the deployed ones: an origin by service name */
  readonly upstreams?: Readonly<Record<string, string>>
  /** Where each live demo is served from, by slug */
  readonly demoOrigins?: Readonly<Record<string, DemoOrigin>>
  /** A test measurement ID a built review reports to, for checking consent in a browser; never a real property's */
  readonly analyticsTestId?: string
}

/**
 * Measurement a review build never carries: whatever the environment holds for these is replaced by nothing, so no review reports
 * to the production property or verifies against its search console.
 */
export const REVIEW_SILENCED = ['NEXT_PUBLIC_GA_MEASUREMENT_ID', 'NEXT_PUBLIC_GOOGLE_ADS_ID', 'NEXT_PUBLIC_GOOGLE_SITE_VERIFICATION']

/**
 * The only measurement IDs a review is built with: the `G-HFTEST` prefix no real property carries, so a review that measures can only
 * report to a test ID whose collection a harness intercepts.
 */
export const ANALYTICS_TEST_ID = /^G-HFTEST[0-9A-Z]{0,8}$/

/**
 * The origin a review is opened at.
 *
 * @param port - The port a reviewer opens
 * @returns The origin, without a trailing slash
 */
export const reviewOrigin = (port: number): string => `http://localhost:${port}`

/**
 * Plan a review: the dev server's port behind the reviewer's in dev mode, one relay port per live demo after them, and the
 * site's environment pointing every service and demo at what the review serves.
 *
 * @param request - What the review is asked to be
 * @returns Its ports, its relays and the environment the site is built or served with
 * @throws {Error} When an upstream names a service the site does not read, or an origin that is not on this machine
 * @throws {Error} When a test measurement ID is not a `G-HFTEST` one, or is asked of a dev review
 * @example A built review with the deployed demos
 * ```ts
 * planReview({ mode: 'built', port: 3200, deployedDemos: true, services: [] }).ports // [3200, 3202, 3203, 3204]
 * ```
 */
export function planReview(request: ReviewRequest): ReviewPlan {
  const { mode, port, deployedDemos, services, upstreams = {}, demoOrigins = DEMO_ORIGINS, analyticsTestId } = request
  if (analyticsTestId !== undefined) {
    if (mode !== 'built') throw createError('A test measurement ID is built into a static export, so it takes --built.')
    if (!ANALYTICS_TEST_ID.test(analyticsTestId)) {
      throw createError(
        `${analyticsTestId} is not a test measurement ID: a review measures only into G-HFTEST followed by up to eight digits or capitals.`
      )
    }
  }
  for (const [name, origin] of entries(upstreams)) {
    if (!services.some((service) => service.name === name)) {
      throw createError(`No service is named ${name}; the site reads ${services.map((service) => service.name).join(', ')}.`)
    }
    if (!isLoopbackOrigin(origin))
      throw createError(`${origin} is not an http origin on this machine, and only one may stand in for ${name}.`)
  }
  const relays: ServiceRelay[] = services.map((service) => {
    const local = upstreams[service.name]
    return { ...service, upstream: local ?? service.deployed, writable: local !== undefined }
  })
  // why: the dev server's port follows the reviewer's in both modes, so a review's demo ports do not move with its mode
  const demos = entries(demoOrigins).map(([slug, origin], index) => {
    const url = createURL(origin.deployed)
    return {
      slug,
      port: port + 2 + index,
      upstream: url.origin,
      path: url.pathname,
      variable: origin.variable,
      localPort: origin.localPort,
    }
  })
  return {
    mode,
    port,
    ports: [port, ...(mode === 'dev' ? [port + 1] : []), ...(deployedDemos ? demos.map((demo) => demo.port) : [])],
    services: relays,
    demos: deployedDemos ? demos.map(({ slug, port: relayPort, upstream }) => ({ slug, port: relayPort, upstream })) : [],
    siteEnv: {
      NEXT_PUBLIC_SITE_URL: reviewOrigin(port),
      // why: a path in place of an origin makes the browser ask the port the page came from, wherever that port is forwarded to
      ...fromEntries(relays.map((relay) => [relay.variable, relay.prefix])),
      ...fromEntries(demos.map((demo) => [demo.variable, `${reviewOrigin(deployedDemos ? demo.port : demo.localPort)}${demo.path}`])),
      ...fromEntries(REVIEW_SILENCED.map((variable) => [variable, ''])),
      ...(analyticsTestId === undefined ? {} : { NEXT_PUBLIC_GA_MEASUREMENT_ID: analyticsTestId }),
    },
  }
}
