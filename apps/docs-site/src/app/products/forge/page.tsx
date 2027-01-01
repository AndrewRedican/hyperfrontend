import { ForgePage } from '@/components/products/forge/forge-page'
import { getPageMetadata } from '@/lib/metadata'
import { getProduct } from '@/lib/products'
import { solutionCard } from '@/lib/social-cards'

/** The product the page presents. */
const FORGE = getProduct('forge')

export const metadata = getPageMetadata({
  title: 'Forge: host your own Git repositories',
  description: `${FORGE.proposition} A Git host you run as one Node.js process, with access control, mirrors and backups.`,
  path: `${FORGE.route}/`,
  image: solutionCard('forge'),
  keywords: ['self-hosted Git', 'Git server', 'Git mirror', 'GitHub mirror', 'Git backup', 'Forgejo', 'GitLab', 'webhooks'],
})

/**
 * The Forge product page.
 * @returns The page markup.
 */
export default function ForgeProductPage() {
  return <ForgePage />
}
