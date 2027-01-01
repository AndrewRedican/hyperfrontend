import type { ImageFacts } from './image-facts'
import { describe, expect, it } from 'vitest'
import { auditPages, readHead } from './page-metadata-audit'

/** The images the fixture site serves, by path. */
const IMAGES: Record<string, ImageFacts> = {
  '/opengraph-image.png': { format: 'png', width: 1200, height: 630 },
  '/twitter-image.png': { format: 'png', width: 1200, height: 600 },
  '/cards/own.png': { format: 'png', width: 1200, height: 630 },
  '/articles/a/hero.webp': { format: 'webp', width: 1536, height: 1024 },
}

const CONTEXT = {
  siteUrl: 'https://www.hyperfrontend.dev',
  defaultTitle: 'HyperFrontend - Micro-Frontend Architecture',
  defaultImage: '/opengraph-image.png',
  readImage: (path: string): ImageFacts | null => IMAGES[path] ?? null,
}
const DESCRIPTION = 'Get a micro-frontend feature running in under five minutes, from installing the SDK to a host page.'

/**
 * A rendered page's head that meets the standard, with fields replaced or removed as a case needs.
 *
 * @param route - The address the head names as the page's own
 * @param overrides - Fields to replace; an undefined value removes the field
 * @returns The page's HTML
 */
function page(route: string, overrides: Record<string, string | undefined> = {}): string {
  const url = `${CONTEXT.siteUrl}${route}`
  const fields: Record<string, string | undefined> = {
    title: 'Quick Start | HyperFrontend',
    canonical: url,
    description: DESCRIPTION,
    'og:title': 'Quick Start',
    'og:description': DESCRIPTION,
    'og:url': url,
    'og:site_name': 'HyperFrontend',
    'og:locale': 'en_US',
    'og:type': 'website',
    'og:image': `${CONTEXT.siteUrl}/cards/own.png`,
    'og:image:width': '1200',
    'og:image:height': '630',
    'og:image:alt': 'HyperFrontend &amp; friends',
    'twitter:card': 'summary_large_image',
    'twitter:title': 'Quick Start',
    'twitter:description': DESCRIPTION,
    'twitter:image': `${CONTEXT.siteUrl}/twitter-image.png`,
    'twitter:image:alt': 'HyperFrontend',
    ...overrides,
  }
  const tags = Object.entries(fields)
    .filter(([key, value]) => value !== undefined && key !== 'title' && key !== 'canonical')
    .map(([key, value]) =>
      key.includes(':') ? `<meta property="${key}" content="${value}"/>` : `<meta name="${key}" content="${value}"/>`
    )
  const title = fields['title'] === undefined ? '' : `<title>${fields['title']}</title>`
  const canonical = fields['canonical'] === undefined ? '' : `<link rel="canonical" href="${fields['canonical']}"/>`
  return `<!DOCTYPE html><html><head>${title}${canonical}${tags.join('')}</head><body><meta name="description" content="body"/></body></html>`
}

describe('readHead', () => {
  it('reads the title, the canonical address and the first value of each field, unescaped', () => {
    const head = readHead(page('/docs/quick-start/', { title: 'Tom &amp; Jerry' }), '/docs/quick-start/')
    expect({
      title: head.title,
      canonical: head.canonical,
      alt: head.meta.get('og:image:alt'),
      description: head.meta.get('description'),
    }).toEqual({
      title: 'Tom & Jerry',
      canonical: 'https://www.hyperfrontend.dev/docs/quick-start/',
      alt: 'HyperFrontend & friends',
      description: DESCRIPTION,
    })
  })
})

describe('auditPages', () => {
  it('passes a page that describes itself in full', () => {
    expect(auditPages([readHead(page('/docs/quick-start/'), '/docs/quick-start/')], CONTEXT)).toEqual([])
  })

  it("reports a page that shares another's address, a cut description and an incomplete card", () => {
    const html = page('/docs/guides/x/', {
      canonical: 'https://www.hyperfrontend.dev/',
      'og:url': 'https://www.hyperfrontend.dev/',
      description: `${'word '.repeat(20)}and a…`,
      'og:locale': undefined,
      'twitter:card': 'summary',
    })
    expect(auditPages([readHead(html, '/docs/guides/x/')], CONTEXT)[0]?.problems).toEqual([
      "canonical is https://www.hyperfrontend.dev/, not the page's own address",
      "its card links to https://www.hyperfrontend.dev/, not the page's own address",
      'description: cut short with an ellipsis',
      'its card lacks og:locale',
      'its Open Graph description differs from its description',
      'its Twitter description differs from its description',
      'twitter:card is summary, not summary_large_image',
    ])
  })

  it('lets a page name a self-canonical page as canonical, and leaves it out of the comparison with others', () => {
    const shared = `${CONTEXT.siteUrl}/docs/libraries/x/channel/`
    const pages = [
      readHead(page('/docs/libraries/x/channel/'), '/docs/libraries/x/channel/'),
      readHead(page('/docs/libraries/x/browser/channel/', { canonical: shared, 'og:url': shared }), '/docs/libraries/x/browser/channel/'),
    ]
    expect(auditPages(pages, CONTEXT)).toEqual([])
  })

  it('reports a view whose card links to its own address, and a canonical page that does not name itself', () => {
    const shared = `${CONTEXT.siteUrl}/docs/libraries/x/channel/`
    const view = `${CONTEXT.siteUrl}/docs/libraries/x/browser/channel/`
    const other = `${DESCRIPTION} More.`
    const pages = [
      readHead(page('/docs/libraries/x/channel/', { title: 'Channel' }), '/docs/libraries/x/channel/'),
      readHead(page('/docs/libraries/x/browser/channel/', { canonical: shared }), '/docs/libraries/x/browser/channel/'),
      readHead(
        page('/docs/libraries/x/node/channel/', {
          title: 'Node',
          canonical: view,
          'og:url': view,
          description: other,
          'og:description': other,
          'twitter:description': other,
        }),
        '/docs/libraries/x/node/channel/'
      ),
    ]
    expect(auditPages(pages, CONTEXT)).toEqual([
      { page: '/docs/libraries/x/browser/channel/', problems: [`its card links to ${view}, not its canonical page ${shared}`] },
      {
        page: '/docs/libraries/x/node/channel/',
        problems: [`canonical is ${view}, not the page's own address`, `its card links to ${view}, not the page's own address`],
      },
    ])
  })

  it('reports a missing title, description and canonical address', () => {
    const html = page('/docs/x/', {
      title: undefined,
      canonical: undefined,
      description: undefined,
      'og:description': undefined,
      'twitter:description': undefined,
    })
    expect(auditPages([readHead(html, '/docs/x/')], CONTEXT)[0]?.problems).toEqual([
      'no <title>',
      'no canonical address',
      'description: no description',
      'its card lacks og:description, twitter:description',
    ])
  })

  it('reports the title and description two indexed pages share, and no other page', () => {
    const shared = { 'og:url': undefined, canonical: undefined }
    const other = `${DESCRIPTION} More.`
    const pages = [
      readHead(page('/a/', shared), '/a/'),
      readHead(page('/b/', shared), '/b/'),
      readHead(
        page('/c/', { ...shared, title: 'Other', description: other, 'og:description': other, 'twitter:description': other }),
        '/c/'
      ),
    ]
    const missing = ['no canonical address', 'its card lacks og:url']
    expect(auditPages(pages, CONTEXT)).toEqual([
      { page: '/a/', problems: [...missing, 'same title as /b/', 'same description as /b/'] },
      { page: '/b/', problems: [...missing, 'same title as /a/', 'same description as /a/'] },
      { page: '/c/', problems: missing },
    ])
  })

  it("lets the home page's card carry the tagline, and holds a noindex page only to its own address and title", () => {
    const home = readHead(
      page('/', { title: CONTEXT.defaultTitle, 'og:description': 'Compose your apps.', 'twitter:description': 'Compose your apps.' }),
      '/'
    )
    const hidden = readHead(
      page('/docs/result/', { robots: 'noindex, follow', description: 'Short.', title: CONTEXT.defaultTitle }),
      '/docs/result/'
    )
    expect(auditPages([home, hidden], CONTEXT)).toEqual([
      { page: '/docs/result/', problems: ["the site's default title: the page sets none of its own"] },
    ])
  })

  it('holds the not-found page to no address of its own and no index', () => {
    const borrowed = readHead(page('/_not-found/', { title: CONTEXT.defaultTitle, 'og:url': `${CONTEXT.siteUrl}/` }), null)
    expect(auditPages([borrowed], CONTEXT)).toEqual([
      {
        page: 'not found',
        problems: [
          "the site's default title: the page sets none of its own",
          'the not-found page is indexable',
          'names a canonical address (https://www.hyperfrontend.dev/_not-found/), though it answers at every unknown one',
          'its card links to https://www.hyperfrontend.dev/, though it answers at every unknown address',
        ],
      },
    ])
  })

  it('passes a not-found page with its own title and no address', () => {
    const own = readHead(
      page('/x/', { title: 'Page not found | HyperFrontend', robots: 'noindex', canonical: undefined, 'og:url': undefined }),
      null
    )
    expect(auditPages([own], CONTEXT)).toEqual([])
  })

  it('reports a card image hosted elsewhere', () => {
    const html = page('/docs/quick-start/', { 'og:image': 'https://cdn.example.com/card.png' })
    expect(auditPages([readHead(html, '/docs/quick-start/')], CONTEXT)).toEqual([
      { page: '/docs/quick-start/', problems: ['its og:image https://cdn.example.com/card.png is not served by the site'] },
    ])
  })

  it('reports a card image the site does not serve', () => {
    const html = page('/docs/quick-start/', { 'twitter:image': `${CONTEXT.siteUrl}/missing.png?v=2` })
    expect(auditPages([readHead(html, '/docs/quick-start/')], CONTEXT)).toEqual([
      { page: '/docs/quick-start/', problems: ['its twitter:image /missing.png is not an image the site serves'] },
    ])
  })

  it('reports a card image in a format not every link preview reads', () => {
    const html = page('/articles/a/', { 'og:image': `${CONTEXT.siteUrl}/articles/a/hero.webp` })
    expect(auditPages([readHead(html, '/articles/a/')], CONTEXT)).toEqual([
      { page: '/articles/a/', problems: ['its og:image is webp, which not every link preview reads: use PNG or JPEG'] },
    ])
  })

  it('reports a card that states a size other than its image has', () => {
    const html = page('/docs/quick-start/', { 'og:image:height': '600' })
    expect(auditPages([readHead(html, '/docs/quick-start/')], CONTEXT)).toEqual([
      { page: '/docs/quick-start/', problems: ['its card states its image as 1200x600, but the file is 1200x630'] },
    ])
  })

  it.each(['/articles/a/', '/docs/libraries/utils/data/', '/solutions/forge/', '/docs/core-concepts/security/', '/demos/clock/'])(
    "reports %s when it is shared with the site's own card",
    (route) => {
      const html = page(route, { 'og:image': `${CONTEXT.siteUrl}/opengraph-image.png` })
      expect(auditPages([readHead(html, route)], CONTEXT)).toEqual([
        {
          page: route,
          problems: ["its card is the site's own: an article, a package page or a solution's page is shared with a nearer one"],
        },
      ])
    }
  )

  it("passes an article with a card of its own, and a catalogue with the site's", () => {
    const other = `${DESCRIPTION} Every utility, listed.`
    const catalogue = page('/docs/libraries/utils/', {
      title: 'Utils',
      description: other,
      'og:description': other,
      'twitter:description': other,
      'og:image': `${CONTEXT.siteUrl}/opengraph-image.png`,
    })
    const pages = [readHead(page('/articles/a/'), '/articles/a/'), readHead(catalogue, '/docs/libraries/utils/')]
    expect(auditPages(pages, CONTEXT)).toEqual([])
  })
})
