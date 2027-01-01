/**
 * The links a published library's README opens and closes with: one line to the package's pages
 * on the documentation site, and one to the plain-text copies of them.
 *
 * Text rather than badges. A link drawn as an image is a picture of a link: it is lost when the
 * image is blocked or slow behind a registry's proxy, a screen reader hears its alt text and not
 * its destination, and the README already opens on a row of badges that report something. These
 * lines report nothing; they are directions, so they are written as words.
 *
 * @module readme/links
 */

/** The documentation site's origin. */
export const DOCS_ORIGIN = 'https://www.hyperfrontend.dev'

/** What decides a library's links. */
export interface LibraryLinksOptions {
  /** The library's path under `libs/`, which is its slug on the site: `nexus`, `utils/list` */
  readonly docsSlug: string
  /** The package's registry name */
  readonly packageName: string
  /** Whether the library has an `ARCHITECTURE.md`, which the site publishes as its architecture page */
  readonly architecture: boolean
}

/**
 * The address of a library's documentation page.
 *
 * @param docsSlug - The library's path under `libs/`
 * @returns The page's absolute URL, with its trailing slash
 *
 * @example
 * ```ts
 * libraryDocsUrl('utils/list') // 'https://www.hyperfrontend.dev/docs/libraries/utils/list/'
 * ```
 */
export function libraryDocsUrl(docsSlug: string): string {
  return `${DOCS_ORIGIN}/docs/libraries/${docsSlug}/`
}

/**
 * The line under a library README's description that leads to its pages on the site.
 *
 * Documentation, API reference and guides for every library; the guides link addresses the
 * guides index filtered to the package, so it stays valid before any guide is written and picks
 * up guides written later without a release. Architecture only for a library that has the
 * document, so the line never leads to a page that is not there.
 *
 * @param options - See {@link LibraryLinksOptions}.
 * @param options.docsSlug - The library's path under `libs/`, which is its slug on the site
 * @param options.packageName - The package's registry name
 * @param options.architecture - Whether the library has an `ARCHITECTURE.md`
 * @returns The line, without a line break
 *
 * @example
 * ```ts
 * libraryLinksLine({ docsSlug: 'nexus', packageName: '@hyperfrontend/nexus', architecture: true })
 * // '👉 [**Documentation**](https://www.hyperfrontend.dev/docs/libraries/nexus/) · [**API reference**](…#api-reference) · [**Guides**](…) · [**Architecture**](…/architecture/)'
 * ```
 */
export function libraryLinksLine({ docsSlug, packageName, architecture }: LibraryLinksOptions): string {
  const docs = libraryDocsUrl(docsSlug)
  const links = [
    `[**Documentation**](${docs})`,
    `[**API reference**](${docs}#api-reference)`,
    `[**Guides**](${DOCS_ORIGIN}/docs/guides/?package=${encodeURIComponent(packageName)})`,
  ]
  if (architecture) links.push(`[**Architecture**](${docs}architecture/)`)
  return `👉 ${links.join(' · ')}`
}

/**
 * The sentence in a library README's `Part of hyperfrontend` section that names the plain-text
 * copies of its documentation: the page as Markdown, and the site's `llms.txt` index.
 *
 * Written for a person to read, since a tool reads it the same way; it states where the files
 * are and asks nothing of whoever reads it.
 *
 * @param docsSlug - The library's path under `libs/`
 * @returns The sentence
 *
 * @example
 * ```ts
 * libraryPlainTextLine('nexus')
 * // 'The documentation is also published as plain [Markdown](https://www.hyperfrontend.dev/docs/libraries/nexus.md), indexed with the rest of the site in [llms.txt](https://www.hyperfrontend.dev/llms.txt).'
 * ```
 */
export function libraryPlainTextLine(docsSlug: string): string {
  return `The documentation is also published as plain [Markdown](${DOCS_ORIGIN}/docs/libraries/${docsSlug}.md), indexed with the rest of the site in [llms.txt](${DOCS_ORIGIN}/llms.txt).`
}
