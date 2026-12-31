import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { beforeEach, describe, expect, it, vi } from 'vitest'

/**
 * Loads the taxonomy with an analytics grant in place, so events reach the queue.
 *
 * @returns The fresh taxonomy module.
 */
async function loadGrantedTaxonomy() {
  vi.stubEnv('NEXT_PUBLIC_SITE_URL', window.location.origin)
  vi.stubEnv('NEXT_PUBLIC_GA_MEASUREMENT_ID', 'G-TEST')
  const { consentStore } = await import('@/lib/consent/consent')
  consentStore.decide({ analytics: true, advertising: false })
  return import('@/lib/analytics-events')
}

/**
 * The queued GA events as [name, params] pairs; every one is addressed to the GA4 tag.
 *
 * @returns Every queued event command without its leading keyword.
 */
function queuedEvents(): unknown[][] {
  return (window.dataLayer ?? [])
    .map((entry) => Array.from(entry as ArrayLike<unknown>))
    .filter((call) => call[0] === 'event')
    .map((call) => call.slice(1))
}

beforeEach(() => {
  vi.resetModules()
  vi.unstubAllEnvs()
  window.localStorage.clear()
  delete window.dataLayer
  delete window.gtag
})

describe('demo opens', () => {
  it('reports one open per demo and mode per page life', async () => {
    const { trackDemoOpen } = await loadGrantedTaxonomy()
    trackDemoOpen('heartbeat', 'embedded')
    trackDemoOpen('heartbeat', 'embedded')
    expect(queuedEvents()).toEqual([['demo_open', { demo_slug: 'heartbeat', demo_mode: 'embedded', send_to: 'G-TEST' }]])
  })

  it('reports each presentation mode separately', async () => {
    const { trackDemoOpen } = await loadGrantedTaxonomy()
    trackDemoOpen('heartbeat', 'embedded')
    trackDemoOpen('heartbeat', 'dialog')
    expect(queuedEvents()).toHaveLength(2)
  })

  it('the dedupe reset allows a fresh report', async () => {
    const { trackDemoOpen, resetCampaignDedupe } = await loadGrantedTaxonomy()
    trackDemoOpen('clock', 'embedded')
    resetCampaignDedupe()
    trackDemoOpen('clock', 'embedded')
    expect(queuedEvents()).toHaveLength(2)
  })
})

describe('outbound and cta events', () => {
  it('maps each helper to its centrally defined event', async () => {
    const { trackDocsCta, trackNpmVisit, trackProductCta, trackRepoVisit, trackSearchOpen, trackShare } = await loadGrantedTaxonomy()
    trackDocsCta('hero-get-started')
    trackRepoVisit('footer')
    trackNpmVisit('@hyperfrontend/features')
    trackProductCta('forge', 'live-service')
    trackSearchOpen()
    trackShare('copy-link', '/docs/')
    expect(queuedEvents()).toEqual([
      ['docs_cta', { cta: 'hero-get-started', send_to: 'G-TEST' }],
      ['repo_visit', { link_location: 'footer', send_to: 'G-TEST' }],
      ['npm_visit', { package_name: '@hyperfrontend/features', send_to: 'G-TEST' }],
      ['product_cta', { product: 'forge', destination: 'live-service', send_to: 'G-TEST' }],
      ['search_open', { send_to: 'G-TEST' }],
      ['share', { share_platform: 'copy-link', page_path: '/docs/', send_to: 'G-TEST' }],
    ])
  })

  it('sends nothing without the analytics grant', async () => {
    vi.stubEnv('NEXT_PUBLIC_SITE_URL', window.location.origin)
    vi.stubEnv('NEXT_PUBLIC_GA_MEASUREMENT_ID', 'G-TEST')
    const { trackRepoVisit } = await import('@/lib/analytics-events')
    trackRepoVisit('header')
    expect(window.dataLayer).toBeUndefined()
  })
})

describe('the taxonomy list', () => {
  it('names exactly the events the helpers send, so the operator report asks for every one', async () => {
    const { MEASURED_EVENT_NAMES } = await import('@/lib/analytics-events')
    const source = readFileSync(join(__dirname, 'analytics-events.ts'), 'utf8')
    const sent = [...source.matchAll(/trackEvent\('([a-z_]+)'/g)].map((match) => match[1])
    expect([...sent].sort()).toEqual([...MEASURED_EVENT_NAMES].sort())
  })
})
