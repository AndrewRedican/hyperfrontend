/**
 * The site's catalogues: pages whose content is a list of other pages, each declared once for its
 * page's metadata and for the Markdown counterpart written from the same list.
 *
 * @module lib/catalogues
 */

import { freeze } from '@hyperfrontend/immutable-api-utils/built-in-copy/object'

/** One catalogue page. */
export interface Catalogue {
  /** Site-relative route without a trailing slash */
  readonly route: string
  /** The page's title */
  readonly title: string
  /** The page's description, for its search result, its link card and its `llms.txt` entry */
  readonly description: string
}

/** Every guide and tutorial, grouped by the problem each solves. */
export const GUIDES_CATALOGUE: Catalogue = freeze({
  route: '/docs/guides',
  title: 'Guides & Tutorials',
  description:
    'Tutorials and how-to guides for the HyperFrontend packages. Every code example is extracted from running source or run against a named version.',
})

/** Every article, newest first. */
export const ARTICLES_CATALOGUE: Catalogue = freeze({
  route: '/articles',
  title: 'Articles',
  description: 'Long-form writing on microfrontend architecture, integration boundaries, and the reasoning behind hyperfrontend.',
})

/** Every published package, from the complete solutions down to the single-purpose utilities. */
export const LIBRARIES_CATALOGUE: Catalogue = freeze({
  route: '/docs/libraries',
  title: 'Libraries',
  description:
    'Every HyperFrontend package: the three complete solutions, the focused libraries for building, messaging and services, and the single-purpose utilities. Each is adopted on its own.',
})

/** Every utility package. */
export const UTILS_CATALOGUE: Catalogue = freeze({
  route: '/docs/libraries/utils',
  title: 'Utility Libraries',
  description:
    'A collection of focused utility libraries providing common functionality across the Hyperfrontend ecosystem. Each package is independently published.',
})
