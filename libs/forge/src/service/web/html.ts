/* lint-disable workspace/lib-require-jsdoc-example */
import type { ServiceResponse } from '@hyperfrontend/server'
import type { ForgeSite } from '../settings'
import type { Look, Stance } from './prefs'
import { freeze } from '@hyperfrontend/immutable-api-utils/built-in-copy/object'
import { icon, ICON_SPRITE } from './icons'
import { isLocalAddress, LOOKS, preferAddress } from './prefs'
import { touchmark } from './touchmark'

/** Whether a page may be kept by a shared cache: a page of a public repository to nobody, or anything else. */
export type PageAudience = 'public' | 'private'

/** What every page of an instance has in common, made once when it starts. */
export interface Frame {
  /** The instance's site settings. */
  readonly site: ForgeSite
  /** The instance's origin, which a canonical address starts with. */
  readonly origin: string
  /** The address of the stylesheet. */
  readonly sheet: string
  /** The address of the script. */
  readonly script: string
  /** The address of the icon a browser shows for the instance. */
  readonly icon: string
  /** The mark at the root of the line at the top, an SVG element. */
  readonly mark: string
}

/** One step of the trail in the line at the top. */
export interface Crumb {
  /** What it reads. */
  readonly label: string
  /** Where it leads, a path of the instance. */
  readonly href: string
}

/** Whose page it is, which is all a touchmark is drawn from. */
export interface PageCaller {
  /** The provider's issuer. */
  readonly issuer: string
  /** The person's subject at it. */
  readonly subject: string
}

/** A page as the layout is handed it. */
export interface Page {
  /** The page's own title, before the site's name; the empty text for the home page. */
  readonly title: string
  /** The page's HTML, every text in it already escaped. */
  readonly body: string
  /** The scheme the reader chose. */
  readonly look: Look
  /** The stance the page is written in, for a page that has one. */
  readonly stance?: Stance
  /** The trail to the page, which is its heading; none for a page about no repository. */
  readonly trail?: readonly Crumb[]
  /** The signed-in person, or `null` for nobody. */
  readonly caller: PageCaller | null
  /** The page's own path and query, which a switch and the sign-in return to. */
  readonly here: string
  /** A sentence for a search engine's listing; left out when there is none. */
  readonly description?: string
  /** The page's canonical path, for a page a search engine may index; without one the page says `noindex`. */
  readonly canonical?: string
}

// note: The policy of every page: styles, one script, images and requests from the instance alone, forms posting to it alone, nothing inline.
const PAGE_POLICY =
  "default-src 'none'; style-src 'self'; script-src 'self'; img-src 'self'; connect-src 'self'; form-action 'self'; frame-ancestors 'none'; base-uri 'none'"

const ESCAPES: Readonly<Record<string, string>> = /*#__PURE__*/ freeze({
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&quot;',
  "'": '&#39;',
})

const LOOK_NAMES: Readonly<Record<Look, string>> = /*#__PURE__*/ freeze({ auto: 'automatic', light: 'light', dark: 'dark' })

/**
 * Escapes a text for HTML, in an element or an attribute: `&`, `<`, `>`, `"` and `'`.
 *
 * @param text - Any text.
 * @returns The text, safe to interpolate.
 */
export function escapeHtml(text: string): string {
  return text.replace(/[&<>"']/g, (character) => ESCAPES[character] as string)
}

/**
 * Writes the switch of the scheme: one link that leads to the next of automatic, light and dark, and says which one is shown. It holds
 * the three icons, of which the stylesheet shows the one of the scheme the document is in.
 *
 * @param page - The page, for the scheme it is in and where it returns to.
 * @returns The link.
 */
function lookSwitch(page: Page): string {
  const next = LOOKS[(LOOKS.indexOf(page.look) + 1) % LOOKS.length] as Look
  return `<a class="tool look" rel="nofollow" href="${escapeHtml(preferAddress('look', next, page.here))}" aria-label="Appearance: ${LOOK_NAMES[page.look]}. Switch to ${LOOK_NAMES[next]}." title="Appearance: ${LOOK_NAMES[page.look]}">${icon('auto')}${icon('sun')}${icon('moon')}</a>`
}

/**
 * Writes the head of a page: its title, what a search engine is told, and the instance's icon, stylesheet and script.
 *
 * @param frame - What every page of the instance has in common.
 * @param page - What this one document says: its title, its body and who reads it.
 * @returns The `head` element.
 */
function headOf(frame: Frame, page: Page): string {
  const name = escapeHtml(frame.site.name)
  return [
    '<head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="color-scheme" content="light dark">',
    `<title>${page.title === '' ? name : `${escapeHtml(page.title)} · ${name}`}</title>`,
    page.description === undefined ? '' : `<meta name="description" content="${escapeHtml(page.description)}">`,
    page.canonical === undefined
      ? '<meta name="robots" content="noindex">'
      : `<link rel="canonical" href="${escapeHtml(`${frame.origin}${page.canonical}`)}">`,
    `<link rel="icon" type="image/svg+xml" href="${frame.icon}"><link rel="stylesheet" href="${frame.sheet}"><script src="${frame.script}" defer></script></head>`,
  ].join('')
}

/**
 * Writes a page in the one layout: a line at the top that holds the instance's mark, the trail to the page, the switch of the scheme and
 * the account; the page; and a foot with the instance's name and links on one side and the way to the About page on the other. No name
 * of the library's own is in it.
 *
 * @param frame - What every page of the instance has in common.
 * @param page - What this one document says: its title, its body and who reads it.
 * @returns The document's HTML.
 */
export function layout(frame: Frame, page: Page): string {
  const name = escapeHtml(frame.site.name)
  const steps = (page.trail ?? []).map(
    (crumb, index, all) =>
      `<a href="${escapeHtml(crumb.href)}"${index === all.length - 1 ? ' aria-current="page"' : ''}>${escapeHtml(crumb.label)}</a>`
  )
  const trail =
    steps.length === 0
      ? `<div class="trail"><a href="/">${name}</a></div>`
      : `<h1 class="trail">${steps.join('<span class="sep">/</span>')}</h1>`
  // why: a page of the sign-in itself offers no link to it, which would lead back to that page once the person has signed in
  const account =
    page.caller !== null
      ? `<a class="tool account" href="/-/profile" aria-label="Your profile" title="Your profile">${touchmark(page.caller.issuer, page.caller.subject)}</a>`
      : page.here.startsWith('/-/auth/')
        ? ''
        : `<a class="tool" href="/-/auth/sign-in${isLocalAddress(page.here) ? `?return_to=${escapeHtml(encodeURIComponent(page.here))}` : ''}">Sign in</a>`
  const links = (frame.site.links ?? []).map((link) => `<a href="${escapeHtml(link.href)}">${escapeHtml(link.label)}</a>`).join('')
  return [
    '<!doctype html>',
    `<html lang="en" data-look="${page.look}">`,
    headOf(frame, page),
    `<body>${ICON_SPRITE}<a class="skip" href="#main">Skip to the content</a><header class="top"><a class="mark" href="/" aria-label="${name}">${frame.mark}</a>${trail}<div class="tools">${lookSwitch(page)}${account}</div></header>`,
    `<main id="main"${page.stance === undefined ? '' : ` data-stance="${page.stance}"`}>${page.body}</main>`,
    `<footer class="foot"><span>${name}</span>${links}<a class="about" href="/-/about">About</a></footer></body></html>`,
  ].join('\n')
}

/**
 * Answers a page with the headers every page carries.
 *
 * @param status - The HTTP status.
 * @param html - The document the layout wrote.
 * @param audience - `public` for a page of a public repository to nobody, `private` otherwise.
 * @param extra - Headers the page adds, such as `Cache-Control: no-store` for a token shown once.
 * @returns The page's response, with the headers of every page.
 */
export function htmlResponse(
  status: number,
  html: string,
  audience: PageAudience,
  extra: Readonly<Record<string, string>> = {}
): ServiceResponse {
  return {
    status,
    headers: {
      'Content-Type': 'text/html; charset=utf-8',
      'Content-Security-Policy': PAGE_POLICY,
      'X-Content-Type-Options': 'nosniff',
      'Referrer-Policy': 'same-origin',
      'Cache-Control': audience === 'public' ? 'no-cache' : 'private, no-cache',
      ...extra,
    },
    body: Buffer.from(html),
  }
}
