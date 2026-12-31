import { createURL } from '@hyperfrontend/immutable-api-utils/built-in-copy/url'
import { LIBRARIES } from './content'
import { directoryPage, filePage } from './repository'

/** Where a document is written: the workspace root, or a library's own folder. */
export type DocumentOrigin = 'root' | 'library'

/** A markdown link taken apart. */
interface MarkdownLinkResult {
  /** The text content of the link */
  linkText: string
  /** The URL the link points to */
  url: string
  /** Text remaining after the link */
  remainder: string
}

/** What a link's URL becomes on the site. */
interface TransformLinkResult {
  /** The transformed URL, or null to remove the link */
  url: string | null
  /** Whether to keep the link text when URL is removed */
  keepAsText: boolean
}

/** A link URL split into the part mapping rules match on and its fragment. */
interface AnchorSplitResult {
  /** The URL without its trailing `#fragment` */
  path: string
  /** The trailing `#fragment`, or an empty string when the link carries none */
  anchor: string
}

/** Workspace-relative directory holding the published articles, which render at `/articles/<slug>`. */
const ARTICLES_CONTENT_DIR = 'apps/docs-site/content/articles/'

/**
 * The page slug of the core or supporting library a `libs/<folder>/` path belongs to.
 *
 * Utilities sit one folder deeper, under `libs/utils/`, and plugins outside `libs/`, so neither is
 * ever named by a `libs/<folder>/ARCHITECTURE.md` link.
 *
 * @param folder - The folder under `libs/`
 * @returns The library's page slug, or undefined when no core or supporting library lives there
 */
function librarySlugOfFolder(folder: string): string | undefined {
  return LIBRARIES.find(
    (library) => (library.category === 'core' || library.category === 'supporting') && library.readmePath.split('/')[1] === folder
  )?.slug
}

/**
 * Checks if a line contains a URL pointing to the docs site (www.hyperfrontend.dev).
 * Uses proper URL parsing to validate the host instead of substring matching.
 *
 * @param line - Text line to check for docs URLs
 * @returns True if the line contains a valid docs site URL
 */
function containsDocsUrl(line: string): boolean {
  const urlPattern = /https?:\/\/[^\s)>\]"']+/g
  const urls = line.match(urlPattern) ?? []

  for (const url of urls) {
    try {
      const parsed = createURL(url)
      if (parsed.host === 'www.hyperfrontend.dev' || parsed.host === 'hyperfrontend.dev') {
        return true
      }
    } catch {
      // Invalid URL, skip
    }
  }
  return false
}

/**
 * Normalize a relative link target by removing leading `./` and `../` segments.
 *
 * @param target - The link target to normalize
 * @returns The normalized filename (basename)
 */
function normalizeRelativeLink(target: string): string {
  let normalized = target
  if (normalized.startsWith('./')) {
    normalized = normalized.slice(2)
  }
  while (normalized.startsWith('../')) {
    normalized = normalized.slice(3)
  }
  return normalized
}

/**
 * Split a link into its path and its trailing `#anchor`, if any.
 *
 * Mapping rules match on the path alone, so a link that carries an anchor
 * resolves to the same page as its anchorless twin and keeps the fragment.
 *
 * @param url - The original URL from the markdown link
 * @returns The path and the anchor (empty string when the link carries none)
 */
function splitAnchor(url: string): AnchorSplitResult {
  const anchorIndex = url.indexOf('#')
  if (anchorIndex === -1) return { path: url, anchor: '' }
  return { path: url.slice(0, anchorIndex), anchor: url.slice(anchorIndex) }
}

/**
 * Extract link text and URL from a markdown link segment.
 * Given a segment that starts after `[`, extracts the text and URL.
 *
 * @param segment - Text starting with link text, e.g., "click here](https://example.com) more text"
 * @returns Object with linkText, url, and remainder, or null if not a valid link
 */
function extractMarkdownLink(segment: string): MarkdownLinkResult | null {
  const linkEndIndex = segment.indexOf('](')
  if (linkEndIndex === -1) return null

  const linkText = segment.slice(0, linkEndIndex)
  const afterBracket = segment.slice(linkEndIndex + 2)

  const urlEndIndex = afterBracket.indexOf(')')
  if (urlEndIndex === -1) return null

  const url = afterBracket.slice(0, urlEndIndex)
  const remainder = afterBracket.slice(urlEndIndex + 1)

  return { linkText, url, remainder }
}

/**
 * Transform a single markdown link URL based on transformation rules.
 *
 * @param url - The original URL from the markdown link
 * @param origin - Where this content came from
 * @param librarySlug - URL slug of the library the content came from, when `origin` is 'library'
 * @returns Object with transformed URL (or null to remove the link entirely)
 */
function transformLinkUrl(url: string, origin: DocumentOrigin, librarySlug?: string): TransformLinkResult {
  const { path: target, anchor } = splitAnchor(url)
  const normalized = normalizeRelativeLink(target)

  // why: A library's own README.md and ARCHITECTURE.md share their filenames with the workspace-root documents; without the slug they would resolve to the site's root pages instead of this library's.
  if (origin === 'library' && librarySlug) {
    if (normalized === 'ARCHITECTURE.md') {
      return { url: `/docs/libraries/${librarySlug}/architecture${anchor}`, keepAsText: false }
    }
    if (normalized === 'README.md') {
      return { url: `/docs/libraries/${librarySlug}${anchor}`, keepAsText: false }
    }
  }

  const rootDocMappings: Record<string, string> = {
    'README.md': '/',
    'ARCHITECTURE.md': '/architecture',
    'CONTRIBUTING.md': '/docs/contributing',
    'MANIFESTO.md': '/docs/manifesto',
    'NODE_SUPPORT.md': '/docs/node-support',
    'ACKNOWLEDGMENTS.md': '/docs/acknowledgments',
    'REGARDING_AI.md': '/docs/regarding-ai',
    'CODE_OF_CONDUCT.md': filePage('CODE_OF_CONDUCT.md'),
    'LICENSE.md': filePage('LICENSE.md'),
    'SECURITY.md': filePage('SECURITY.md'),
    'FUNDING.md': filePage('FUNDING.md'),
  }

  if (rootDocMappings[normalized]) {
    return { url: `${rootDocMappings[normalized]}${anchor}`, keepAsText: false }
  }

  if (normalized.startsWith('roadmap/') && normalized.endsWith('.md')) {
    return { url: filePage(normalized), keepAsText: false }
  }

  if (normalized.startsWith(ARTICLES_CONTENT_DIR) && normalized.endsWith('.md')) {
    const slug = normalized.slice(ARTICLES_CONTENT_DIR.length, -'.md'.length)
    return { url: `/articles/${slug}${anchor}`, keepAsText: false }
  }

  // why: a hidden directory, the host's own among them, is not published on the site, so a link into one goes to its page on the host
  if (normalized.startsWith('.') && !normalized.startsWith('..')) {
    return { url: directoryPage(normalized), keepAsText: false }
  }

  if (normalized.startsWith('libs/') && normalized.endsWith('/ARCHITECTURE.md')) {
    const parts = normalized.split('/')
    if (parts.length >= 3) {
      const slug = librarySlugOfFolder(parts[1])
      if (slug) {
        return { url: `/docs/libraries/${slug}/architecture${anchor}`, keepAsText: false }
      }
    }
  }

  if (origin === 'library') {
    if (normalized.startsWith('src/') || normalized === 'src') {
      return { url: null, keepAsText: true }
    }
  }

  return { url, keepAsText: false }
}

/**
 * Whether a line is a README's line of links to its own pages on the site: the one line a
 * package README opens with, or one of the `• 👉 See` lines it replaced.
 *
 * @param line - One line of the README
 * @returns True when the line opens on the pointing hand, bulleted or not
 */
function isSitePointer(line: string): boolean {
  const text = line.trimStart()
  return (text.startsWith('•') ? text.slice(1).trimStart() : text).startsWith('👉')
}

/**
 * Rewrites the links of a repository document for the site, the one transform the page, its
 * markdown counterpart and the search index all read through.
 *
 * Handles:
 * - A library's own README.md / ARCHITECTURE.md → that library's pages
 * - Root document links (README.md, LICENSE.md, etc.) → docs site pages
 * - Library architecture links (libs/X/ARCHITECTURE.md) → library architecture pages
 * - Internal src/ links → removes or transforms
 * - Addresses on the repository's host → preserves as external links
 * - The README's own "👉" line of links to the site → removed, since the reader is already there
 *
 * @param content - Markdown content to transform
 * @param origin - Where this content came from
 * @param librarySlug - URL slug of the library the content came from, when `origin` is 'library'
 * @returns Transformed markdown content
 *
 * @example Rewriting a library README's link to its architecture page
 * ```ts
 * transformDocumentLinks('See [design](./ARCHITECTURE.md#flow).', 'library', 'nexus')
 * // => 'See [design](/docs/libraries/nexus/architecture#flow).'
 * ```
 */
export function transformDocumentLinks(content: string, origin: DocumentOrigin, librarySlug?: string): string {
  const transformed = content
    .split(/\r?\n/)
    .filter((line) => !(isSitePointer(line) && containsDocsUrl(line)))
    .join('\n')

  const parts = transformed.split('[')
  const result: string[] = [parts[0]]

  for (let i = 1; i < parts.length; i++) {
    const segment = parts[i]
    const linkInfo = extractMarkdownLink(segment)

    if (linkInfo) {
      const { linkText, url, remainder } = linkInfo
      const transformation = transformLinkUrl(url, origin, librarySlug)

      if (transformation.url === null && transformation.keepAsText) {
        result.push(linkText + remainder)
      } else if (transformation.url !== url) {
        result.push(`[${linkText}](${transformation.url})${remainder}`)
      } else {
        result.push(`[${segment}`)
      }
    } else {
      result.push(`[${segment}`)
    }
  }

  return result.join('')
}
