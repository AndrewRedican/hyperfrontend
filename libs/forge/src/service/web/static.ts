import type { Route } from '@hyperfrontend/server'
import type { ForgeSite } from '../settings'
import type { Frame } from './html'
import type { ForgeTheme } from './theme'
import { createHash } from 'node:crypto'
import { createTextEncoder } from '@hyperfrontend/immutable-api-utils/built-in-copy/encoding'
import { createMap } from '@hyperfrontend/immutable-api-utils/built-in-copy/map'
import { freeze, keys } from '@hyperfrontend/immutable-api-utils/built-in-copy/object'
import { httpError, route } from '@hyperfrontend/server'
import { icon, iconDocument } from './icons'
import { SCRIPT } from './script'
import { sheetOf } from './sheet'
import { DEFAULT_THEME } from './theme'

/** The marks of an instance: what stands for whoever runs it. Each is an SVG of at most 16,384 bytes that the consumer vouches for. */
export type ForgeMarks = {
  /** The mark at the root of the line at the top: an `svg` element written into every page as it is given. Where it says `currentColor` it takes the colour of the text, so one mark serves both schemes. */
  readonly mark?: string
  /** The icon a browser shows for the instance: an SVG document, served as a file of its own. */
  readonly icon?: string
}

/** What an instance's look is made from. */
export interface LookOptions {
  /** The theme, or nothing for Forge's own. */
  readonly theme?: ForgeTheme
  /** The marks, or nothing for a plain glyph. */
  readonly marks?: ForgeMarks
}

/** The frame of an instance's pages and the routes of what the frame links. */
export interface StaticParts {
  /** What every page has in common. */
  readonly frame: Frame
  /** `/robots.txt` and the assets. */
  readonly routes: Readonly<Record<string, Route>>
}

/** One asset as it is served. */
interface Asset {
  /** Its media type. */
  readonly type: string
  /** Its bytes. */
  readonly body: Buffer
}

/** What crawlers are told when the settings give no text of their own: the instance's own space, and every route whose answers are bytes, fragments, diffs or Git's. */
export const DEFAULT_ROBOTS = /*#__PURE__*/ [
  'User-agent: *',
  'Disallow: /-/',
  'Disallow: /*/*/raw/',
  'Disallow: /*/*/peek/',
  'Disallow: /*/*/fold/',
  'Disallow: /*/*/commit/',
  'Disallow: /*/*/commits/',
  'Disallow: /*/*/changes/',
  'Disallow: /*/*/compare/',
  'Disallow: /*/*/info/',
  'Disallow: /*/*/git-upload-pack',
  'Disallow: /*/*/git-receive-pack',
  '',
].join('\n')

/** The most bytes of one of an instance's marks. */
export const MARK_MOST_BYTES = 16384

/**
 * Checks the marks as a consumer gave them: no member but the two, each an SVG within its bound that holds no script element.
 *
 * @param marks - The option as given.
 * @returns The lines of what is wrong; none for marks that can be served.
 *
 * @example A mark that is a picture's address
 * ```typescript
 * marksProblems({ mark: '/logo.png' })
 * // => ['"marks.mark" must be an SVG of at most 16,384 bytes, from "<svg" to "</svg>", without a script element.']
 * ```
 */
export function marksProblems(marks: unknown): string[] {
  if (typeof marks !== 'object' || marks === null) return ['"marks" must be an object.']
  const given = marks as Readonly<Record<string, unknown>>
  const isSvg = (value: unknown): boolean =>
    typeof value === 'string' &&
    createTextEncoder().encode(value).length <= MARK_MOST_BYTES &&
    value.startsWith('<svg') &&
    value.trimEnd().endsWith('</svg>') &&
    !value.toLowerCase().includes('<script')
  return keys(given).flatMap((name) =>
    name !== 'mark' && name !== 'icon'
      ? [`"marks.${name}" is not a mark of an instance.`]
      : given[name] === undefined || isSvg(given[name])
        ? []
        : [`"marks.${name}" must be an SVG of at most 16,384 bytes, from "<svg" to "</svg>", without a script element.`]
  )
}

/**
 * Builds what every page of an instance links and the routes that serve it: the stylesheet written from the theme, the script, and the
 * icon, each at `/-/assets/<digest>/<name>`, where the digest is of the bytes, so an address never changes what it answers and any cache
 * may keep it for good; and `/robots.txt`, the settings' text or the default, kept for a day.
 *
 * @param site - The instance's site settings.
 * @param origin - The instance's origin.
 * @param look - The consumer's theme and marks.
 * @returns The frame of the pages and the routes.
 *
 * @example An instance with a theme of its own
 * ```typescript
 * const { frame, routes } = staticParts(settings.site, origin, { theme: { ...DEFAULT_THEME, accent: { light: '#2563eb', dark: '#60a5fa' } } })
 * router({ ...routes })
 * ```
 */
export function staticParts(site: ForgeSite, origin: string, look: LookOptions): StaticParts {
  const assets = createMap<string, Asset>()
  const serve = (name: string, type: string, text: string): string => {
    const body = Buffer.from(text)
    const key = `${createHash('sha256').update(body).digest('hex').slice(0, 16)}/${name}`
    assets.set(key, freeze({ type, body }))
    return `/-/assets/${key}`
  }
  const robots = Buffer.from(site.robots ?? DEFAULT_ROBOTS)
  return freeze({
    frame: freeze({
      site,
      origin,
      sheet: serve('forge.css', 'text/css; charset=utf-8', sheetOf(look.theme ?? DEFAULT_THEME)),
      script: serve('forge.js', 'text/javascript; charset=utf-8', SCRIPT),
      icon: serve('icon.svg', 'image/svg+xml', look.marks?.icon ?? iconDocument('mark')),
      mark: look.marks?.mark ?? icon('mark'),
    }),
    routes: freeze({
      'static.robots': route('GET', '/robots.txt', () => ({
        status: 200,
        headers: { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'public, max-age=86400' },
        body: robots,
      })),
      'static.asset': route('GET', '/-/assets/:digest/:name', (request) => {
        const asset = assets.get(`${request.params.digest}/${request.params.name}`)
        if (asset === undefined) throw httpError(404, 'not-found')
        return {
          status: 200,
          headers: {
            'Content-Type': asset.type,
            'Cache-Control': 'public, max-age=31536000, immutable',
            'X-Content-Type-Options': 'nosniff',
            // why: an SVG opened as a document of its own may run what it holds, and an instance's icon is to be a picture and nothing else
            'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'",
          },
          body: asset.body,
        }
      }),
    }),
  })
}
