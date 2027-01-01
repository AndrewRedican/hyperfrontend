import type { NavItem } from '@/lib/navigation'
import type { MetadataRoute } from 'next'
import { getAllArticles } from '@/lib/articles'
import { changelogRouteFor, getChangelogMarkdown, getChangelogRoutes } from '@/lib/changelog'
import { parseChangelog } from '@/lib/changelog-parse'
import { LIBRARIES } from '@/lib/content'
import { demoHref, liveDemos } from '@/lib/demo-manifest'
import { DOWNLOADS_ROUTE } from '@/lib/downloads-route'
import { FEEDBACK_DELETION_ROUTE } from '@/lib/feedback/feedback-routes'
import { getGuideIndex } from '@/lib/guides'
import { docsNavigation, mainNavLinks } from '@/lib/navigation'
import { SITE_URL } from '@/lib/site'
import { getSizeRoutes } from '@/lib/size/slugs'
import { createDate } from '@hyperfrontend/immutable-api-utils/built-in-copy/date'
import { createMap } from '@hyperfrontend/immutable-api-utils/built-in-copy/map'
import { createSet } from '@hyperfrontend/immutable-api-utils/built-in-copy/set'

/**
 * Prerenders this route at build time, which the static export of the deployed site requires of every route handler
 */
export const dynamic = 'force-static'

/**
 * Recursively extract all href values from navigation items.
 *
 * @param items - Navigation items to extract URLs from
 * @returns Array of URL paths
 */
function extractUrls(items: NavItem[]): string[] {
  const urls: string[] = []

  for (const item of items) {
    if (item.href) {
      urls.push(item.href)
    }
    if (item.children) {
      urls.push(...extractUrls(item.children))
    }
  }

  return urls
}

/**
 * Generate sitemap.xml for search engine indexing.
 *
 * @returns Sitemap entries for all documented pages
 */
export default function sitemap(): MetadataRoute.Sitemap {
  const staticPages = [
    '/',
    '/architecture',
    '/demos',
    // why: a live demo's page is reached from its catalogue card, one per live demo in the manifest
    ...liveDemos().map(demoHref),
    '/privacy',
    // why: the feedback deletion page is linked from the privacy page and from a report's thanks, never from the navigation
    FEEDBACK_DELETION_ROUTE,
    '/terms',
    // why: these pages exist but the sidebar navigation does not link them directly; validate-sitemap fails the build if one goes missing here
    '/docs/is-hyperfrontend-right-for-you',
    '/docs/libraries/utils',
    DOWNLOADS_ROUTE,
    // why: the changelog pages are reached from their package's metadata strip rather than from the navigation, one per published package
    ...getChangelogRoutes(),
    // why: the size pages are reached from their package's metadata strip and its size badge, one per published package
    ...getSizeRoutes(),
  ]

  const navUrls = extractUrls(docsNavigation)
  const mainUrls = mainNavLinks.map((link) => link.href)
  const articles = getAllArticles()
  const guides = getGuideIndex()
  const articleUrls = articles.map((article) => `/articles/${article.slug}`)
  const guideUrls = guides.map((guide) => guide.route)

  // why: A page's sitemap lastModified should reflect its content revision, not the build timestamp; a guide's is the day its examples were last run, and a changelog's the day of its newest release
  const contentDates = createMap([
    ...articles.map((article): [string, string] => [`/articles/${article.slug}`, article.updated || article.date]),
    ...guides.flatMap((guide): [string, string][] => (guide.verification.verifiedOn ? [[guide.route, guide.verification.verifiedOn]] : [])),
    ...LIBRARIES.flatMap((library): [string, string][] => {
      const markdown = getChangelogMarkdown(library.packageName)
      const newest = markdown === null ? null : (parseChangelog(markdown)[0]?.date ?? null)
      return newest === null ? [] : [[changelogRouteFor(`/docs/libraries/${library.slug}`), newest]]
    }),
  ])

  const allUrls = [...createSet([...staticPages, ...navUrls, ...mainUrls, ...articleUrls, ...guideUrls])]

  return allUrls.map((url) => {
    const contentDate = contentDates.get(url)
    return {
      // why: trailingSlash is enabled site-wide, so sitemap locs must match the canonical trailing-slash form
      url: `${SITE_URL}${url.endsWith('/') ? url : `${url}/`}`,
      // why: a date is given only where the page's content carries one; the build's own time would mark every page changed by every deploy, and a search engine that finds the dates wrong stops reading them, the true ones included
      ...(contentDate ? { lastModified: createDate(contentDate) } : {}),
      changeFrequency: url === '/' ? ('weekly' as const) : ('monthly' as const),
      priority: url === '/' ? 1.0 : url.startsWith('/docs/libraries') ? 0.8 : url.startsWith('/docs/guides/') ? 0.7 : 0.6,
    }
  })
}
