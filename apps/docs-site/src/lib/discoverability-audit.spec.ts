import type { DiscoverabilityContext, RenderedPage } from './discoverability-audit'
import { describe, expect, it } from 'vitest'
import { auditDiscoverability, readRenderedPage } from './discoverability-audit'

const SITE = 'https://www.hyperfrontend.dev'

/**
 * A page as the audit reads it, indexed, self-canonical and well formed unless told otherwise.
 *
 * @param route - Where the page answers, with its trailing slash
 * @param overrides - What differs from a well-formed page
 * @returns The page as the audit would read it
 */
function page(route: string, overrides: Partial<RenderedPage> = {}): RenderedPage {
  return {
    route,
    noindex: false,
    canonical: `${SITE}${route}`,
    links: [],
    ids: new Set(),
    h1: 1,
    jsonLd: [],
    markdownAlternates: [],
    ...overrides,
  }
}

/**
 * The site-wide facts for a sitemap of the given routes.
 *
 * @param routes - The routes the sitemap lists
 * @param files - The files the site serves
 * @returns The site-wide facts the audit compares each page with
 */
function context(routes: string[], files: string[] = []): DiscoverabilityContext {
  return { siteUrl: SITE, sitemap: routes.map((route) => `${SITE}${route}`), fileExists: (path) => files.includes(path) }
}

/** A home page linking a docs page, which links back: a site with nothing wrong. */
const SOUND = [page('/', { links: ['/docs/'] }), page('/docs/', { links: ['/', '/docs/#install'], ids: new Set(['install']) })]

describe('readRenderedPage', () => {
  it('reads links, ids, headings, structured data and Markdown alternates, skipping scripts', () => {
    const html = [
      '<html><head><link rel="canonical" href="https://www.hyperfrontend.dev/docs/"/>',
      '<link rel="alternate" type="text/markdown" href="https://www.hyperfrontend.dev/docs.md" title="Docs as Markdown"/></head>',
      '<body><h1 id="docs">Docs</h1><a class="x" href="/docs/guides/?a=1&amp;b=2">Guides</a>',
      '<script>"<a href=\\"/hidden\\">"</script><script type="application/ld+json">{"@type":"BreadcrumbList"}</script></body></html>',
    ].join('')
    expect(readRenderedPage(html, '/docs/')).toEqual({
      route: '/docs/',
      noindex: false,
      canonical: `${SITE}/docs/`,
      links: ['/docs/guides/?a=1&b=2'],
      ids: new Set(['docs']),
      h1: 1,
      jsonLd: [{ parsed: { '@type': 'BreadcrumbList' } }],
      markdownAlternates: [`${SITE}/docs.md`],
    })
  })

  it('reads a tag a script block splits as the text a browser renders', () => {
    const html = '<head></head><h<script></script>1>Docs</h1><script><h1>quoted</h1></script><a href="/docs/">Docs</a>'
    const { links, h1 } = readRenderedPage(html, '/docs/guides/')
    expect({ links, h1 }).toEqual({ links: ['/docs/'], h1: 0 })
  })
})

describe('auditDiscoverability', () => {
  it('finds nothing wrong with a sound site', () => {
    expect(auditDiscoverability(SOUND, context(['/', '/docs/']))).toEqual([])
  })

  it.each([
    ['a page that does not exist', '/docs/nope/', 'links to /docs/nope/, which is not a page'],
    ['a page without its trailing slash', '/docs', 'links to /docs rather than /docs/, the address the page names canonical'],
    [
      'the bare domain',
      'https://hyperfrontend.dev/docs/',
      `links to https://hyperfrontend.dev/docs/, an address that redirects to ${SITE}`,
    ],
    ['an element another page lacks', '/docs/#missing', 'links to /docs/#missing, but /docs/ renders no element #missing'],
    ['an element the page lacks', '#missing', 'links to #missing, which the page does not render'],
    ['a file the site does not serve', '/gone.md', 'links to /gone.md, a file the site does not serve'],
  ])('reports a link to %s', (_case, href, problem) => {
    const pages = [page('/', { links: ['/docs/', href] }), SOUND[1] as RenderedPage]
    expect(auditDiscoverability(pages, context(['/', '/docs/']))).toEqual([{ page: '/', problems: [problem] }])
  })

  it('accepts links to served files, framework assets, other sites and absolute canonical addresses', () => {
    const pages = [
      page('/', { links: ['/docs/', '/llms.txt', '/_next/static/a.js', 'https://github.com/x', `${SITE}/docs/`] }),
      SOUND[1] as RenderedPage,
    ]
    expect(auditDiscoverability(pages, context(['/', '/docs/'], ['/llms.txt']))).toEqual([])
  })

  it('accepts a fragment on a page that reads its fragment as state', () => {
    const pages = [page('/', { links: ['/docs/', '/demos/#koi-pond'] }), SOUND[1] as RenderedPage, page('/demos/')]
    expect(auditDiscoverability(pages, { ...context(['/', '/docs/', '/demos/']), stateFragmentPages: new Set(['/demos/']) })).toEqual([])
  })

  it('accepts structured data naming the page that carries it, whatever it asks of search engines', () => {
    const jsonLd = [{ parsed: { '@type': 'BreadcrumbList', itemListElement: [{ item: `${SITE}/docs/hidden/` }] } }]
    expect(auditDiscoverability([...SOUND, page('/docs/hidden/', { noindex: true, jsonLd })], context(['/', '/docs/']))).toEqual([])
  })

  it('reports an indexed self-canonical page the sitemap leaves out', () => {
    expect(auditDiscoverability([...SOUND, page('/extra/')], context(['/', '/docs/']))).toEqual([
      { page: '/extra/', problems: ['names itself canonical but the sitemap leaves it out'] },
    ])
  })

  it('leaves a page out of the sitemap check when it names another page canonical', () => {
    expect(auditDiscoverability([...SOUND, page('/docs/view/', { canonical: `${SITE}/docs/` })], context(['/', '/docs/']))).toEqual([])
  })

  it.each([
    ['no page renders there', [...SOUND], '/docs/gone/', 'the sitemap lists it, but no page renders there'],
    [
      'it asks to be left out',
      [...SOUND, page('/docs/hidden/', { noindex: true })],
      '/docs/hidden/',
      'the sitemap lists it, but it asks to be left out of search results',
    ],
    [
      'it names another page canonical',
      [...SOUND, page('/docs/view/', { canonical: `${SITE}/docs/` })],
      '/docs/view/',
      `the sitemap lists it, but it names ${SITE}/docs/ canonical`,
    ],
  ])('reports a listed page when %s', (_case, pages, route, problem) => {
    const findings = auditDiscoverability(pages, context(['/', '/docs/', route]))
    expect(findings.find((finding) => finding.page === route)?.problems[0]).toBe(problem)
  })

  it('reports a listed page the page above it does not link to', () => {
    const pages = [...SOUND, page('/docs/guides/'), page('/docs/guides/a/', { links: ['/docs/guides/'] })]
    expect(auditDiscoverability(pages, context(['/', '/docs/', '/docs/guides/', '/docs/guides/a/']))).toEqual([
      { page: '/docs/guides/', problems: ['/docs/, the page above it, renders no link to it'] },
      { page: '/docs/guides/a/', problems: ['/docs/guides/, the page above it, renders no link to it'] },
    ])
  })

  it('reports an indexed page without exactly one <h1>', () => {
    expect(auditDiscoverability([SOUND[0] as RenderedPage, { ...(SOUND[1] as RenderedPage), h1: 2 }], context(['/', '/docs/']))).toEqual([
      { page: '/docs/', problems: ['renders 2 <h1> elements rather than one'] },
    ])
  })

  it('reports structured data that does not parse or names a page that is not one', () => {
    const jsonLd = [
      { invalid: '{"@type":' },
      { parsed: { '@type': 'BreadcrumbList', itemListElement: [{ item: `${SITE}/docs/` }, { item: `${SITE}/docs/nx/` }] } },
    ]
    expect(auditDiscoverability([{ ...(SOUND[0] as RenderedPage), jsonLd }, SOUND[1] as RenderedPage], context(['/', '/docs/']))).toEqual([
      {
        page: '/',
        problems: ['carries JSON-LD that does not parse: {"@type":', `its JSON-LD names ${SITE}/docs/nx/, which is not a page`],
      },
    ])
  })

  it('reports a Markdown alternate the site does not serve', () => {
    const pages = [{ ...(SOUND[0] as RenderedPage), markdownAlternates: [`${SITE}/index.md`] }, SOUND[1] as RenderedPage]
    expect(auditDiscoverability(pages, context(['/', '/docs/']))).toEqual([
      { page: '/', problems: [`advertises ${SITE}/index.md as its Markdown, a file the site does not serve`] },
    ])
  })
})
