import type { Route, ServiceResponse, StepContext } from '@hyperfrontend/server'
import type { ForgeSite } from '../settings'
import type { StaticParts } from './static'
import type { ForgeTheme } from './theme'
import { createHash } from 'node:crypto'
import { isFrozen } from '@hyperfrontend/immutable-api-utils/built-in-copy/object'
import { describe, expect, it } from '@hyperfrontend/testing'
import { useTempDir } from '@hyperfrontend/testing/fs'
import { SETTINGS, startForge } from '../__test-utils__/service'
import { icon, iconDocument } from './icons'
import { SCRIPT } from './script'
import { sheetOf } from './sheet'
import { DEFAULT_ROBOTS, MARK_MOST_BYTES, marksProblems, staticParts } from './static'
import { DEFAULT_THEME } from './theme'

const SITE: ForgeSite = { name: 'Spec Forge' }
const ORIGIN = 'https://forge.test'

// note: A theme that differs from Forge's own in one tone.
const OTHER: ForgeTheme = { ...DEFAULT_THEME, accent: { light: '#2563eb', dark: '#60a5fa' } }

// note: A mark and an icon as an instance brings them.
const MARK = '<svg viewBox="0 0 16 16"><path d="M2 2h12v12H2z" fill="currentColor"/></svg>'
const ICON = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16"><path d="M2 2h12v12H2z" fill="#2563eb"/></svg>'

// note: What an instance that brings no theme and no marks serves.
const OWN = staticParts(SITE, ORIGIN, {})

/**
 * Writes the line that refuses a mark.
 *
 * @param name - `mark` or `icon`.
 * @returns What `marksProblems` says of a member that cannot be served.
 */
function refused(name: string): string {
  return `"marks.${name}" must be an SVG of at most 16,384 bytes, from "<svg" to "</svg>", without a script element.`
}

/**
 * Reads the digest an asset is addressed under.
 *
 * @param address - The address a page links.
 * @returns The segment between `/-/assets/` and the asset's name.
 */
function digestOf(address: string): string {
  return address.split('/')[3] as string
}

/**
 * Asks the route of the assets as the router would, with the two segments of an address.
 *
 * @param parts - What an instance serves.
 * @param digest - The segment after `/-/assets/`.
 * @param name - The segment after that.
 * @returns What the route answers.
 */
function ask(parts: StaticParts, digest: string, name: string): ServiceResponse {
  return (parts.routes['static.asset'] as Route).handler({ params: { digest, name } } as never, {} as StepContext) as ServiceResponse
}

/**
 * Asks for an asset by the address a page links it at.
 *
 * @param parts - What an instance serves.
 * @param address - One of the addresses of its frame.
 * @returns What the route answers.
 */
function linked(parts: StaticParts, address: string): ServiceResponse {
  return ask(parts, digestOf(address), address.split('/')[4] as string)
}

/**
 * Asks the route of the text for crawlers.
 *
 * @param site - The instance's site settings.
 * @returns What the route answers.
 */
function robots(site: ForgeSite): ServiceResponse {
  return (staticParts(site, ORIGIN, {}).routes['static.robots'] as Route).handler({} as never, {} as StepContext) as ServiceResponse
}

/**
 * Tells whether the default text for crawlers keeps them from an address, reading `*` in a rule as any characters.
 *
 * @param address - A path of an instance.
 * @returns `true` when a rule of the text disallows it.
 */
function keptOut(address: string): boolean {
  return DEFAULT_ROBOTS.split(/\r?\n/)
    .filter((line) => line.startsWith('Disallow: '))
    .some((line) => {
      let at = 0
      return line
        .slice('Disallow: '.length)
        .split('*')
        .every((piece, index) => {
          const found = index === 0 ? (address.startsWith(piece) ? 0 : -1) : address.indexOf(piece, at)
          at = found + piece.length
          return found !== -1
        })
    })
}

describe('the frame of the pages', () => {
  it('carries the site and the origin it was given', () => {
    expect({ site: OWN.frame.site, origin: OWN.frame.origin }).toEqual({ site: SITE, origin: ORIGIN })
  })

  it('links the stylesheet, the script and the icon each under 16 hexadecimal digits and its name', () => {
    expect({ sheet: OWN.frame.sheet, script: OWN.frame.script, icon: OWN.frame.icon }).toEqual({
      sheet: expect.stringMatching(/^\/-\/assets\/[0-9a-f]{16}\/forge\.css$/),
      script: expect.stringMatching(/^\/-\/assets\/[0-9a-f]{16}\/forge\.js$/),
      icon: expect.stringMatching(/^\/-\/assets\/[0-9a-f]{16}\/icon\.svg$/),
    })
  })

  it('addresses an asset under the start of the SHA-256 of its bytes', () => {
    expect(digestOf(OWN.frame.script)).toBe(createHash('sha256').update(SCRIPT).digest('hex').slice(0, 16))
  })

  it('keeps the address of the stylesheet while the theme is the same', () => {
    expect(staticParts(SITE, ORIGIN, { theme: { ...OTHER } }).frame.sheet).toBe(staticParts(SITE, ORIGIN, { theme: OTHER }).frame.sheet)
  })

  it('addresses the stylesheet of an instance that brings no theme as that of one that brings Forge’s own', () => {
    expect(staticParts(SITE, ORIGIN, { theme: DEFAULT_THEME }).frame.sheet).toBe(OWN.frame.sheet)
  })

  it('changes the address of the stylesheet when the theme changes', () => {
    expect(staticParts(SITE, ORIGIN, { theme: OTHER }).frame.sheet).not.toBe(OWN.frame.sheet)
  })

  it('changes the address of the stylesheet when one tone changes on one scheme alone', () => {
    expect(staticParts(SITE, ORIGIN, { theme: { ...OTHER, accent: { ...OTHER.accent, dark: '#60a5fb' } } }).frame.sheet).not.toBe(
      staticParts(SITE, ORIGIN, { theme: OTHER }).frame.sheet
    )
  })

  it('keeps the addresses of the script and the icon when the theme changes', () => {
    const { frame } = staticParts(SITE, ORIGIN, { theme: OTHER })
    expect({ script: frame.script, icon: frame.icon }).toEqual({ script: OWN.frame.script, icon: OWN.frame.icon })
  })

  it('changes the address of the icon, and of nothing else, when an instance brings its own', () => {
    const { frame } = staticParts(SITE, ORIGIN, { marks: { icon: ICON } })
    expect({
      sheet: frame.sheet === OWN.frame.sheet,
      script: frame.script === OWN.frame.script,
      icon: frame.icon === OWN.frame.icon,
    }).toEqual({
      sheet: true,
      script: true,
      icon: false,
    })
  })

  it('keeps every address whatever the site and the origin are, since each is of the bytes alone', () => {
    const { frame } = staticParts({ name: 'Another Forge', robots: 'User-agent: *\nAllow: /\n' }, 'https://another.test', {})
    expect({ sheet: frame.sheet, script: frame.script, icon: frame.icon }).toEqual({
      sheet: OWN.frame.sheet,
      script: OWN.frame.script,
      icon: OWN.frame.icon,
    })
  })

  it('writes Forge’s own glyph as the mark of an instance that brings none', () => {
    expect(OWN.frame.mark).toBe(icon('mark'))
  })

  it('writes the mark an instance brings as it was given', () => {
    expect(staticParts(SITE, ORIGIN, { marks: { mark: MARK } }).frame.mark).toBe(MARK)
  })

  it('writes Forge’s own glyph as the mark of an instance that brings an icon alone', () => {
    expect(staticParts(SITE, ORIGIN, { marks: { icon: ICON } }).frame.mark).toBe(icon('mark'))
  })

  it('cannot be changed by whoever reads it', () => {
    expect([OWN, OWN.frame, OWN.routes].filter((part) => !isFrozen(part))).toEqual([])
  })
})

describe('the route of the assets', () => {
  it('answers GET at a digest and a name below the space of the instance', () => {
    const { method, pattern } = OWN.routes['static.asset'] as Route
    expect({ method, pattern }).toEqual({ method: 'GET', pattern: '/-/assets/:digest/:name' })
  })

  it('serves the stylesheet of Forge’s own theme to an instance that brings none', () => {
    expect(linked(OWN, OWN.frame.sheet).body?.toString()).toBe(sheetOf(DEFAULT_THEME))
  })

  it('serves the stylesheet written from the theme an instance brings', () => {
    const parts = staticParts(SITE, ORIGIN, { theme: OTHER })
    expect(linked(parts, parts.frame.sheet).body?.toString()).toBe(sheetOf(OTHER))
  })

  it('serves the script', () => {
    expect(linked(OWN, OWN.frame.script).body?.toString()).toBe(SCRIPT)
  })

  it('serves Forge’s own glyph as a document to an instance that brings no icon', () => {
    expect(linked(OWN, OWN.frame.icon).body?.toString()).toBe(iconDocument('mark'))
  })

  it('serves the icon an instance brings as it was given', () => {
    const parts = staticParts(SITE, ORIGIN, { marks: { icon: ICON } })
    expect(linked(parts, parts.frame.icon).body?.toString()).toBe(ICON)
  })

  it('serves the bytes its address is the digest of', () => {
    expect(
      createHash('sha256')
        .update(linked(OWN, OWN.frame.sheet).body as Buffer)
        .digest('hex')
        .slice(0, 16)
    ).toBe(digestOf(OWN.frame.sheet))
  })

  it.each([
    ['the stylesheet as CSS', OWN.frame.sheet, 'text/css; charset=utf-8'],
    ['the script as JavaScript', OWN.frame.script, 'text/javascript; charset=utf-8'],
    ['the icon as an SVG picture', OWN.frame.icon, 'image/svg+xml'],
  ])('serves %s', (_what, address, type) => {
    expect(linked(OWN, address).headers['Content-Type']).toBe(type)
  })

  it.each([
    ['the stylesheet', OWN.frame.sheet],
    ['the script', OWN.frame.script],
    ['the icon', OWN.frame.icon],
  ])('lets any cache keep %s for good, since its address never answers anything else', (_what, address) => {
    expect(linked(OWN, address).headers['Cache-Control']).toBe('public, max-age=31536000, immutable')
  })

  it('answers 200 with a type nothing may guess at and a policy under which an icon opened by itself runs nothing', () => {
    expect(linked(OWN, OWN.frame.icon)).toEqual({
      status: 200,
      headers: {
        'Content-Type': 'image/svg+xml',
        'Cache-Control': 'public, max-age=31536000, immutable',
        'X-Content-Type-Options': 'nosniff',
        'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'",
      },
      body: expect.any(Buffer),
    })
  })

  it.each([
    ['a digest of zeros', '0'.repeat(16), 'forge.css'],
    ['the digest of another asset', digestOf(OWN.frame.script), 'forge.css'],
    ['the digest of the stylesheet of another theme', digestOf(staticParts(SITE, ORIGIN, { theme: OTHER }).frame.sheet), 'forge.css'],
    ['the whole SHA-256 in place of its start', createHash('sha256').update(sheetOf(DEFAULT_THEME)).digest('hex'), 'forge.css'],
    ['its digest in capitals', digestOf(OWN.frame.sheet).toUpperCase(), 'forge.css'],
    ['an empty digest', '', 'forge.css'],
    ['a digest every object has a member of', '__proto__', 'forge.css'],
  ])('answers 404 for the stylesheet under %s', (_what, digest, name) => {
    expect(() => ask(OWN, digest, name)).toThrow(expect.objectContaining({ status: 404, code: 'not-found' }))
  })

  it.each([
    ['a name it serves nothing under', 'theme.css'],
    ['the name of another asset', 'forge.js'],
    ['its name in capitals', 'FORGE.CSS'],
    ['its name with a segment before it', '../forge.css'],
    ['an empty name', ''],
  ])('answers 404 under the digest of the stylesheet for %s', (_what, name) => {
    expect(() => ask(OWN, digestOf(OWN.frame.sheet), name)).toThrow(expect.objectContaining({ status: 404, code: 'not-found' }))
  })

  it('answers 404 for the icon of another instance', () => {
    expect(() => linked(OWN, staticParts(SITE, ORIGIN, { marks: { icon: ICON } }).frame.icon)).toThrow(
      expect.objectContaining({ status: 404, code: 'not-found' })
    )
  })
})

describe('the text for crawlers', () => {
  it('is answered by GET /robots.txt', () => {
    const { method, pattern } = OWN.routes['static.robots'] as Route
    expect({ method, pattern }).toEqual({ method: 'GET', pattern: '/robots.txt' })
  })

  it('is the default when the site brings none', () => {
    expect(robots(SITE).body?.toString()).toBe(DEFAULT_ROBOTS)
  })

  it('is the site’s own in place of the default', () => {
    expect(robots({ ...SITE, robots: 'User-agent: *\nAllow: /\n' }).body?.toString()).toBe('User-agent: *\nAllow: /\n')
  })

  it('is the site’s own even when that is empty, which keeps a crawler from nothing', () => {
    expect(robots({ ...SITE, robots: '' }).body?.toString()).toBe('')
  })

  it('is served as plain text any cache may keep for a day', () => {
    expect(robots(SITE)).toEqual({
      status: 200,
      headers: { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'public, max-age=86400' },
      body: expect.any(Buffer),
    })
  })

  it('speaks to every crawler by default', () => {
    expect(DEFAULT_ROBOTS.split(/\r?\n/)[0]).toBe('User-agent: *')
  })

  it('ends with a line end by default', () => {
    expect(DEFAULT_ROBOTS.endsWith('\n')).toBe(true)
  })

  it.each([
    ['the space of the instance', '/-/profile'],
    ['the assets', OWN.frame.sheet],
    ['the bytes of a file', '/acme/widgets/raw/main/logo.png'],
    ['the preview of a file', '/acme/widgets/peek/main/src/parse.ts'],
    ['a directory unfolded in place', '/acme/widgets/fold/main/src'],
    ['a commit and its diff', `/acme/widgets/commit/${'a'.repeat(40)}`],
    ['the list of commits', '/acme/widgets/commits/main'],
    ['the list of changes', '/acme/widgets/changes/main'],
    ['a comparison', '/acme/widgets/compare/main...feature'],
    ['what a Git client first asks', '/acme/widgets/info/refs'],
    ['a fetch', '/acme/widgets/git-upload-pack'],
    ['a push', '/acme/widgets/git-receive-pack'],
  ])('keeps a crawler out of %s by default', (_what, address) => {
    expect(keptOut(address)).toBe(true)
  })

  it.each([
    ['the home page', '/'],
    ['a namespace', '/acme'],
    ['a repository', '/acme/widgets'],
    ['a directory', '/acme/widgets/tree/main/src'],
    ['a file', '/acme/widgets/blob/main/README.md'],
    ['a file named as a route that is kept from it', '/acme/widgets/blob/main/raw'],
    ['the branches', '/acme/widgets/branches'],
    ['the tags', '/acme/widgets/tags'],
  ])('lets a crawler read %s by default', (_what, address) => {
    expect(keptOut(address)).toBe(false)
  })
})

describe('marksProblems', () => {
  it.each([
    ['no mark', {}],
    ['a mark', { mark: MARK }],
    ['an icon', { icon: ICON }],
    ['both', { mark: MARK, icon: ICON }],
    ['a member that is left undefined', { mark: undefined }],
    ['an SVG that a line end follows', { icon: `${ICON}\n` }],
    ['an SVG of exactly the most bytes', { mark: `<svg>${'a'.repeat(MARK_MOST_BYTES - 11)}</svg>` }],
    ['an SVG that only names a script in a word', { mark: '<svg><desc>a manuscript</desc></svg>' }],
  ])('takes marks of %s', (_what, marks) => {
    expect(marksProblems(marks)).toEqual([])
  })

  it.each([
    ['a text', MARK],
    ['nothing', undefined],
    ['null', null],
    ['a function', () => MARK],
  ])('refuses %s whole', (_what, marks) => {
    expect(marksProblems(marks)).toEqual(['"marks" must be an object.'])
  })

  it.each([
    ['the address of a picture', '/logo.png'],
    ['another element', '<img src="/logo.png">'],
    ['the bytes of a PNG', Buffer.from([0x89, 0x50, 0x4e, 0x47]).toString('latin1')],
    ['an SVG after an XML declaration', `<?xml version="1.0"?>${ICON}`],
    ['an SVG after a space', ` ${ICON}`],
    ['an SVG that is never closed', '<svg viewBox="0 0 16 16">'],
    ['an SVG with markup after it', `${ICON}<p>more</p>`],
    ['an SVG with a script element', '<svg><script>alert(1)</script></svg>'],
    ['an SVG with a script element in capitals', '<svg><SCRIPT href="/x.js"/></svg>'],
    ['an SVG one byte over the bound', `<svg>${'a'.repeat(MARK_MOST_BYTES - 10)}</svg>`],
    ['an SVG within the bound in characters and over it in bytes', `<svg>${'é'.repeat(MARK_MOST_BYTES / 2)}</svg>`],
    ['a number', 7],
    ['null', null],
    ['a list of SVGs', [ICON]],
    ['an empty text', ''],
  ])('refuses %s as a mark and as an icon, naming each', (_what, value) => {
    expect(marksProblems({ mark: value, icon: value })).toEqual([refused('mark'), refused('icon')])
  })

  it('refuses a member that is no mark of an instance, naming it', () => {
    expect(marksProblems({ logo: MARK })).toEqual(['"marks.logo" is not a mark of an instance.'])
  })

  it('names every member that is wrong, in the order they were given', () => {
    expect(marksProblems({ icon: '/favicon.ico', favicon: ICON, mark: MARK })).toEqual([
      refused('icon'),
      '"marks.favicon" is not a mark of an instance.',
    ])
  })

  it('bounds a mark at 16,384 bytes', () => {
    expect(MARK_MOST_BYTES).toBe(16384)
  })
})

describe('an instance', () => {
  const temp = useTempDir()

  it('serves the stylesheet at the address its pages link, for any cache to keep for good', async () => {
    const forge = await startForge({ dataDir: temp.path })
    const address = /\/-\/assets\/[0-9a-f]{16}\/forge\.css/.exec((await forge.send('GET', '/')).body)?.[0] as string
    const answer = await forge.send('GET', address)
    await forge.stop()
    expect({ status: answer.status, cache: answer.headers.get('cache-control'), body: answer.body }).toEqual({
      status: 200,
      cache: 'public, max-age=31536000, immutable',
      body: sheetOf(DEFAULT_THEME),
    })
  })

  it('serves the stylesheet of the theme it was given at the address its pages link', async () => {
    const forge = await startForge({ dataDir: temp.path, options: { theme: OTHER } })
    const address = /\/-\/assets\/[0-9a-f]{16}\/forge\.css/.exec((await forge.send('GET', '/')).body)?.[0] as string
    const answer = await forge.send('GET', address)
    await forge.stop()
    expect(answer.body).toBe(sheetOf(OTHER))
  })

  it('writes the mark it was given into its pages and serves the icon it was given', async () => {
    const forge = await startForge({ dataDir: temp.path, options: { marks: { mark: MARK, icon: ICON } } })
    const page = (await forge.send('GET', '/')).body
    const answer = await forge.send('GET', /\/-\/assets\/[0-9a-f]{16}\/icon\.svg/.exec(page)?.[0] as string)
    await forge.stop()
    expect({ marked: page.includes(MARK), type: answer.headers.get('content-type'), icon: answer.body }).toEqual({
      marked: true,
      type: 'image/svg+xml',
      icon: ICON,
    })
  })

  it.each([
    ['a digest that is not its own', `/-/assets/${'0'.repeat(16)}/forge.css`],
    ['a name it serves nothing under', `/-/assets/${digestOf(OWN.frame.sheet)}/theme.css`],
  ])('answers 404 for an asset under %s', async (_what, address) => {
    const forge = await startForge({ dataDir: temp.path })
    const answer = await forge.send('GET', address)
    await forge.stop()
    expect(answer.status).toBe(404)
  })

  it('tells crawlers the default when its settings say nothing', async () => {
    const forge = await startForge({ dataDir: temp.path })
    const answer = await forge.send('GET', '/robots.txt')
    await forge.stop()
    expect({ status: answer.status, type: answer.headers.get('content-type'), body: answer.body }).toEqual({
      status: 200,
      type: 'text/plain; charset=utf-8',
      body: DEFAULT_ROBOTS,
    })
  })

  it('tells crawlers the text of its settings in place of the default', async () => {
    const forge = await startForge({
      dataDir: temp.path,
      settings: { ...SETTINGS, site: { name: 'Spec Forge', robots: 'User-agent: *\nAllow: /\n' } },
    })
    const answer = await forge.send('GET', '/robots.txt')
    await forge.stop()
    expect(answer.body).toBe('User-agent: *\nAllow: /\n')
  })
})
