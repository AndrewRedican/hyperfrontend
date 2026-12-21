import type { Frame, Page } from './html'
import { describe, expect, it } from '@hyperfrontend/testing'
import { escapeHtml, htmlResponse, layout } from './html'

const FRAME: Frame = {
  site: { name: 'Acme <Code>', links: [{ label: 'Imprint & terms', href: 'https://acme.example/imprint?a=1&b=2' }] },
  origin: 'https://code.acme.example',
  sheet: '/-/assets/00000000000000aa/forge.css',
  script: '/-/assets/00000000000000bb/forge.js',
  icon: '/-/assets/00000000000000cc/icon.svg',
  mark: '<svg id="the-mark"/>',
}

const PAGE: Page = { title: 'Profile', body: '<p>x</p>', look: 'auto', caller: null, here: '/acme/widgets?page=2' }

const SOMEONE = { issuer: 'https://one.test', subject: 'person-1' }

describe('escapeHtml', () => {
  it('escapes the five characters an element or an attribute cannot hold', () => {
    expect(escapeHtml(`<a href="x">'&'</a>`)).toBe('&lt;a href=&quot;x&quot;&gt;&#39;&amp;&#39;&lt;/a&gt;')
  })

  it('leaves every other character as it is', () => {
    expect(escapeHtml('plain text / with % and #')).toBe('plain text / with % and #')
  })
})

describe('layout', () => {
  it("writes the page's title before the site's name, both escaped", () => {
    expect(layout(FRAME, { ...PAGE, title: 'a <b> title' })).toContain('<title>a &lt;b&gt; title · Acme &lt;Code&gt;</title>')
  })

  it("writes the site's name alone as the title of a page without one", () => {
    expect(layout(FRAME, { ...PAGE, title: '' })).toContain('<title>Acme &lt;Code&gt;</title>')
  })

  it('writes the description a page has, escaped', () => {
    expect(layout(FRAME, { ...PAGE, description: 'Widgets & "more"' })).toContain(
      '<meta name="description" content="Widgets &amp; &quot;more&quot;">'
    )
  })

  it('writes no description for a page without one', () => {
    expect(layout(FRAME, PAGE)).not.toContain('name="description"')
  })

  it("writes a page's canonical address from the instance's origin, escaped", () => {
    expect(layout(FRAME, { ...PAGE, canonical: "/acme/it's&co" })).toContain(
      '<link rel="canonical" href="https://code.acme.example/acme/it&#39;s&amp;co">'
    )
  })

  it('tells no search engine to stay away from a page with a canonical address', () => {
    expect(layout(FRAME, { ...PAGE, canonical: '/acme/widgets' })).not.toContain('noindex')
  })

  it('tells a search engine to stay away from a page without a canonical address', () => {
    expect(layout(FRAME, PAGE)).toContain('<meta name="robots" content="noindex">')
  })

  it('writes no canonical address for a page without one', () => {
    expect(layout(FRAME, PAGE)).not.toContain('rel="canonical"')
  })

  it("links the instance's icon, stylesheet and script by the addresses of its frame", () => {
    expect(layout(FRAME, PAGE)).toContain(
      '<link rel="icon" type="image/svg+xml" href="/-/assets/00000000000000cc/icon.svg"><link rel="stylesheet" href="/-/assets/00000000000000aa/forge.css"><script src="/-/assets/00000000000000bb/forge.js" defer></script></head>'
    )
  })

  it("draws the frame's mark as the way home, named for the instance", () => {
    expect(layout(FRAME, PAGE)).toContain('<a class="mark" href="/" aria-label="Acme &lt;Code&gt;"><svg id="the-mark"/></a>')
  })

  it("writes the instance's name where a page about no repository has no trail", () => {
    expect(layout(FRAME, PAGE)).toContain('<div class="trail"><a href="/">Acme &lt;Code&gt;</a></div>')
  })

  it('writes the trail of a page as its heading, the last step as the page itself', () => {
    expect(
      layout(FRAME, {
        ...PAGE,
        trail: [
          { label: 'acme', href: '/acme' },
          { label: 'widgets', href: '/acme/widgets' },
        ],
      })
    ).toContain(
      '<h1 class="trail"><a href="/acme">acme</a><span class="sep">/</span><a href="/acme/widgets" aria-current="page">widgets</a></h1>'
    )
  })

  it('escapes the label and the address of a step of the trail', () => {
    expect(layout(FRAME, { ...PAGE, trail: [{ label: '<acme>', href: '/a"b' }] })).toContain(
      '<h1 class="trail"><a href="/a&quot;b" aria-current="page">&lt;acme&gt;</a></h1>'
    )
  })

  it('offers nobody the sign-in, which returns to the page', () => {
    expect(layout(FRAME, PAGE)).toContain('<a class="tool" href="/-/auth/sign-in?return_to=%2Facme%2Fwidgets%3Fpage%3D2">Sign in</a>')
  })

  it.each([
    ['another origin', '//elsewhere.example/'],
    ['no path', 'https://elsewhere.example/'],
    ['a backslash', '/\\elsewhere.example'],
    ['more than a link carries', `/${'a'.repeat(2048)}`],
  ])('offers the sign-in without a return from a page whose address holds %s', (_name, here) => {
    expect(layout(FRAME, { ...PAGE, here })).toContain('<a class="tool" href="/-/auth/sign-in">Sign in</a>')
  })

  it.each([
    ['the list of the providers', '/-/auth/sign-in?return_to=%2F'],
    ['the list of the providers without a return', '/-/auth/sign-in'],
    ['a provider', '/-/auth/one/callback?code=x&state=y'],
  ])('offers nobody the sign-in on a page of the sign-in itself: %s', (_name, here) => {
    expect(layout(FRAME, { ...PAGE, here })).not.toContain('>Sign in</a>')
  })

  it('ends the tools of a page of the sign-in with the switch of the scheme', () => {
    expect(layout(FRAME, { ...PAGE, here: '/-/auth/sign-in?return_to=%2F' })).toContain('<use href="#i-moon"/></svg></a></div></header>')
  })

  it('offers nobody the sign-in from a page whose address holds the path of the sign-in after its start', () => {
    expect(layout(FRAME, { ...PAGE, here: '/acme/-/auth/sign-in' })).toContain(
      '<a class="tool" href="/-/auth/sign-in?return_to=%2Facme%2F-%2Fauth%2Fsign-in">Sign in</a>'
    )
  })

  it('offers a person their profile on a page of the sign-in, as on every page', () => {
    expect(layout(FRAME, { ...PAGE, caller: SOMEONE, here: '/-/auth/sign-in' })).toContain('<a class="tool account" href="/-/profile"')
  })

  it('offers a person their profile behind their touchmark', () => {
    expect(layout(FRAME, { ...PAGE, caller: SOMEONE })).toContain(
      '<a class="tool account" href="/-/profile" aria-label="Your profile" title="Your profile"><svg class="tm'
    )
  })

  it('offers a person no sign-in', () => {
    expect(layout(FRAME, { ...PAGE, caller: SOMEONE })).not.toContain('Sign in')
  })

  it.each([
    ['auto', 'light', 'Appearance: automatic. Switch to light.'],
    ['light', 'dark', 'Appearance: light. Switch to dark.'],
    ['dark', 'auto', 'Appearance: dark. Switch to automatic.'],
  ] as const)('leads from the %s scheme to the %s one, and back to the page', (look, next, label) => {
    expect(layout(FRAME, { ...PAGE, look })).toContain(
      `<a class="tool look" rel="nofollow" href="/-/prefer?look=${next}&amp;back=%2Facme%2Fwidgets%3Fpage%3D2" aria-label="${label}"`
    )
  })

  it.each(['auto', 'light', 'dark'] as const)('marks the document as shown in the %s scheme', (look) => {
    expect(layout(FRAME, { ...PAGE, look })).toContain(`<html lang="en" data-look="${look}">`)
  })

  it.each(['read', 'inspect', 'trace'] as const)('marks the body of a page written in the %s stance', (stance) => {
    expect(layout(FRAME, { ...PAGE, stance })).toContain(`<main id="main" data-stance="${stance}"><p>x</p></main>`)
  })

  it('marks no stance on a page that has none', () => {
    expect(layout(FRAME, PAGE)).toContain('<main id="main"><p>x</p></main>')
  })

  it("writes the site's name, its links and the way to the About page in the foot", () => {
    expect(layout(FRAME, PAGE)).toContain(
      '<footer class="foot"><span>Acme &lt;Code&gt;</span><a href="https://acme.example/imprint?a=1&amp;b=2">Imprint &amp; terms</a><a class="about" href="/-/about">About</a></footer>'
    )
  })

  it('writes the foot of an instance without links', () => {
    expect(layout({ ...FRAME, site: { name: 'Acme' } }, PAGE)).toContain(
      '<footer class="foot"><span>Acme</span><a class="about" href="/-/about">About</a></footer>'
    )
  })
})

describe('htmlResponse', () => {
  it('answers a page with the headers of every page', () => {
    expect(htmlResponse(200, '', 'public').headers).toEqual({
      'Content-Type': 'text/html; charset=utf-8',
      'Content-Security-Policy':
        "default-src 'none'; style-src 'self'; script-src 'self'; img-src 'self'; connect-src 'self'; form-action 'self'; frame-ancestors 'none'; base-uri 'none'",
      'X-Content-Type-Options': 'nosniff',
      'Referrer-Policy': 'same-origin',
      'Cache-Control': 'no-cache',
    })
  })

  it('keeps a page that is not for everyone out of shared caches', () => {
    expect(htmlResponse(200, '', 'private').headers['Cache-Control']).toBe('private, no-cache')
  })

  it('lets a page add a header and replace one of every page', () => {
    expect(htmlResponse(200, '', 'private', { 'Cache-Control': 'no-store', 'X-Robots-Tag': 'noindex' }).headers).toMatchObject({
      'Cache-Control': 'no-store',
      'X-Robots-Tag': 'noindex',
    })
  })

  it('answers the status and the document it was given', () => {
    const { status, body } = htmlResponse(404, '<p>gone</p>', 'private')
    expect([status, `${body as Buffer}`]).toEqual([404, '<p>gone</p>'])
  })
})
