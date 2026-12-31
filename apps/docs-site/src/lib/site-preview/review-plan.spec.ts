import type { DemoOrigin } from '../demo-origins'
import type { ReviewRequest } from './review-plan'
import { describe, expect, it } from 'vitest'
import { DEMO_ORIGINS } from '../demo-origins'
import { planReview, REVIEW_SILENCED } from './review-plan'

const SERVICES = [
  { name: 'runs', prefix: '/__runs', variable: 'NEXT_PUBLIC_RUN_STATE_ORIGIN', deployed: 'https://runs.hyperfrontend.dev' },
  { name: 'stats', prefix: '/__stats', variable: 'NEXT_PUBLIC_STATISTICS_ORIGIN', deployed: 'https://stats.hyperfrontend.dev' },
]

const DEMOS: Record<string, DemoOrigin> = {
  clock: {
    variable: 'NEXT_PUBLIC_CLOCK_FEATURE_URL',
    deployed: 'https://clock.example/',
    localPort: 4280,
    project: 'apps/demos/clock/project.json',
  },
  pond: {
    variable: 'NEXT_PUBLIC_POND_FEATURE_URL',
    deployed: 'https://pond.example/app/',
    localPort: 4282,
    project: 'apps/demos/pond/project.json',
  },
}

/**
 * Plan a review over the fixture services and demos.
 *
 * @param request - What differs from a dev review on 3200 without the deployed demos
 * @returns The plan over the fixture services and demos
 */
const plan = (request: Partial<ReviewRequest> = {}): ReturnType<typeof planReview> =>
  planReview({ mode: 'dev', port: 3200, deployedDemos: false, services: SERVICES, demoOrigins: DEMOS, ...request })

describe('planReview', () => {
  it('takes the dev server port behind the reviewer’s in dev mode', () => {
    expect(plan().ports).toEqual([3200, 3201])
  })

  it('takes one port per deployed demo after the dev server’s, in either mode', () => {
    expect([plan({ deployedDemos: true }).ports, plan({ mode: 'built', deployedDemos: true }).ports]).toEqual([
      [3200, 3201, 3202, 3203],
      [3200, 3202, 3203],
    ])
  })

  it('relays each deployed demo from its origin', () => {
    expect(plan({ deployedDemos: true }).demos).toEqual([
      { slug: 'clock', port: 3202, upstream: 'https://clock.example' },
      { slug: 'pond', port: 3203, upstream: 'https://pond.example' },
    ])
  })

  it('points the site at the relays, the review’s own origin and no measurement', () => {
    expect(plan({ port: 3300, deployedDemos: true }).siteEnv).toEqual({
      NEXT_PUBLIC_SITE_URL: 'http://localhost:3300',
      NEXT_PUBLIC_RUN_STATE_ORIGIN: '/__runs',
      NEXT_PUBLIC_STATISTICS_ORIGIN: '/__stats',
      NEXT_PUBLIC_CLOCK_FEATURE_URL: 'http://localhost:3302/',
      NEXT_PUBLIC_POND_FEATURE_URL: 'http://localhost:3303/app/',
      NEXT_PUBLIC_GA_MEASUREMENT_ID: '',
      NEXT_PUBLIC_GOOGLE_ADS_ID: '',
      NEXT_PUBLIC_GOOGLE_SITE_VERIFICATION: '',
    })
  })

  it('embeds each demo from its local port when the deployed demos are not relayed', () => {
    expect(plan().siteEnv).toMatchObject({
      NEXT_PUBLIC_CLOCK_FEATURE_URL: 'http://localhost:4280/',
      NEXT_PUBLIC_POND_FEATURE_URL: 'http://localhost:4282/app/',
    })
  })

  it('relays a deployed service for reads alone', () => {
    expect(plan().services[0]).toMatchObject({ upstream: 'https://runs.hyperfrontend.dev', writable: false })
  })

  it('relays a service on this machine in its place, writes included', () => {
    expect(plan({ upstreams: { stats: 'http://127.0.0.1:4310' } }).services[1]).toMatchObject({
      upstream: 'http://127.0.0.1:4310',
      writable: true,
    })
  })

  it('refuses an upstream off this machine', () => {
    expect(() => plan({ upstreams: { stats: 'https://stats.example' } })).toThrow('is not an http origin on this machine')
  })

  it('refuses an upstream for a service the site does not read', () => {
    expect(() => plan({ upstreams: { feedback: 'http://127.0.0.1:4310' } })).toThrow('No service is named feedback')
  })

  it('silences every measurement variable the site reads', () => {
    expect(REVIEW_SILENCED).toEqual(['NEXT_PUBLIC_GA_MEASUREMENT_ID', 'NEXT_PUBLIC_GOOGLE_ADS_ID', 'NEXT_PUBLIC_GOOGLE_SITE_VERIFICATION'])
  })

  it('builds a test measurement ID into a built review, Ads and verification still silenced', () => {
    expect(plan({ mode: 'built', analyticsTestId: 'G-HFTEST0000' }).siteEnv).toMatchObject({
      NEXT_PUBLIC_GA_MEASUREMENT_ID: 'G-HFTEST0000',
      NEXT_PUBLIC_GOOGLE_ADS_ID: '',
      NEXT_PUBLIC_GOOGLE_SITE_VERIFICATION: '',
    })
  })

  it('takes the bare test prefix as a test measurement ID', () => {
    expect(plan({ mode: 'built', analyticsTestId: 'G-HFTEST' }).siteEnv['NEXT_PUBLIC_GA_MEASUREMENT_ID']).toBe('G-HFTEST')
  })

  it.each(['G-ABC123XYZ9', 'G-HFTEST000000000', 'G-HFTESTabc', 'AW-HFTEST0000', ' G-HFTEST0000'])(
    'refuses %j as a test measurement ID',
    (id) => {
      expect(() => plan({ mode: 'built', analyticsTestId: id })).toThrow('is not a test measurement ID')
    }
  )

  it('refuses a test measurement ID for a dev review', () => {
    expect(() => plan({ analyticsTestId: 'G-HFTEST0000' })).toThrow('takes --built')
  })

  it('relays every live demo the site declares by default', () => {
    expect(planReview({ mode: 'built', port: 3200, deployedDemos: true, services: [] }).demos.map((demo) => demo.slug)).toEqual(
      Object.keys(DEMO_ORIGINS)
    )
  })
})
