/**
 * Names the page feedback is about the way the feedback service and analytics both name it: its canonical path.
 *
 * @module lib/feedback/feedback-surface
 */

import { freeze } from '@hyperfrontend/immutable-api-utils/built-in-copy/object'

/**
 * The sections of the site the feedback service takes feedback about. A path
 * outside them is refused by the service, so no control is offered there.
 *
 * The service declares them in `apps/feedback/service.config.ts`; the
 * contract spec holds this copy to that declaration, so adding a section
 * there without adding it here fails the docs-site tests.
 */
export const FEEDBACK_SECTIONS: readonly string[] = freeze(['/', '/architecture', '/articles', '/demos', '/docs', '/solutions'])

/** The longest surface the service takes, in characters. */
const LONGEST_SURFACE = 256

// note: One segment of a surface as the service reads it: a letter or a digit, then up to 63 of letters, digits, `.`, `_` and `-`.
const SEGMENT = /^[a-z0-9][a-z0-9._-]{0,63}$/

/**
 * Tells whether a section holds a surface: the home page holds itself alone,
 * any other section itself and every path below it.
 *
 * @param section - A section, such as `/docs`
 * @param surface - A well-formed path to look for in it
 * @returns `true` when the section holds it
 */
function holds(section: string, surface: string): boolean {
  return section === '/' ? surface === '/' : surface === section || surface.startsWith(`${section}/`)
}

/**
 * The surface a page's feedback names: its path without the trailing slash,
 * query or fragment, and `/` for the home page. A demo's surface therefore
 * ends in its manifest slug and a product page's in its `ProductId`, which
 * are the identifiers analytics reports the same pages by.
 *
 * Nothing about the visitor goes into it: a campaign tag or a `ref` mark
 * lives in the query, which is dropped.
 *
 * @param pathname - The page's path, as `location.pathname` or `usePathname()` gives it
 * @returns The surface, or `null` for a path the service would refuse, where no control is offered
 *
 * @example
 * ```typescript
 * feedbackSurface('/docs/libraries/server/')      // '/docs/libraries/server'
 * feedbackSurface('/demos/koi-pond/?utm_source=x') // '/demos/koi-pond'
 * feedbackSurface('/')                             // '/'
 * feedbackSurface('/privacy/')                     // null: outside every section
 * ```
 */
export function feedbackSurface(pathname: string): string | null {
  const path = pathname.split(/[?#]/)[0] ?? ''
  const surface = path.length > 1 && path.endsWith('/') ? path.slice(0, -1) : path
  if (surface.length > LONGEST_SURFACE) return null
  const segments = surface.split('/')
  const wellFormed =
    surface === '/' || (segments[0] === '' && segments.length <= 13 && segments.slice(1).every((segment) => SEGMENT.test(segment)))
  return wellFormed && FEEDBACK_SECTIONS.some((section) => holds(section, surface)) ? surface : null
}
