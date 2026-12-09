/* lint-disable workspace/lib-require-jsdoc-example */
import type { ServiceResponse } from '@hyperfrontend/server'
import type { ForgeSite } from '../settings'
import { freeze } from '@hyperfrontend/immutable-api-utils/built-in-copy/object'

/** Whether a page may be kept by a shared cache: a page of a public repository to nobody, or anything else. */
export type PageAudience = 'public' | 'private'

/** A page as the layout is handed it. */
export interface Page {
  /** The page's own title, before the site's name. */
  readonly title: string
  /** The page's HTML, every text in it already escaped. */
  readonly body: string
  /** Whether a person is signed in, which decides the header's link. */
  readonly signedIn: boolean
}

// note: The policy of every page: no script anywhere, styles and images from the instance alone, forms posting to it alone.
const PAGE_POLICY = "default-src 'none'; style-src 'self'; img-src 'self'; form-action 'self'; frame-ancestors 'none'; base-uri 'none'"

const ESCAPES: Readonly<Record<string, string>> = freeze({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })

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
 * Writes a page in the one layout: the site's name in the title and the header, the sign-in or profile link, the page, and a footer of the
 * site's links. The library writes no name of its own.
 *
 * @param site - The instance's site settings.
 * @param page - The page's title, body and whether a person is signed in.
 * @returns The document's HTML.
 */
export function layout(site: ForgeSite, page: Page): string {
  const name = escapeHtml(site.name)
  const account = page.signedIn ? '<a href="/-/profile">Profile</a>' : '<a href="/-/auth/sign-in">Sign in</a>'
  const links = (site.links ?? []).map((link) => `<a href="${escapeHtml(link.href)}">${escapeHtml(link.label)}</a>`).join(' ')
  return [
    '<!doctype html>',
    '<html lang="en">',
    `<head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${escapeHtml(page.title)} · ${name}</title><link rel="stylesheet" href="/-/forge.css"></head>`,
    `<body><header class="site"><a class="site-name" href="/">${name}</a><nav>${account}</nav></header>`,
    `<main>${page.body}</main>`,
    `<footer class="site">${links}</footer></body></html>`,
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
