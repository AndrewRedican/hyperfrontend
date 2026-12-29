import type { MetadataRoute } from 'next'
import { SITE_URL } from '@/lib/site'

/**
 * Prerenders this route at build time, which the static export of the deployed site requires of every route handler
 */
export const dynamic = 'force-static'

/**
 * Generate robots.txt allowing all crawlers.
 *
 * @returns Robots.txt configuration with sitemap reference
 */
export default function robots(): MetadataRoute.Robots {
  return {
    rules: {
      userAgent: '*',
      allow: '/',
    },
    sitemap: `${SITE_URL}/sitemap.xml`,
  }
}
