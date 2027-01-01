import { WorkspacePage } from '@/components/products/workspace/workspace-page'
import { getPageMetadata } from '@/lib/metadata'
import { getProduct } from '@/lib/products'
import { solutionCard } from '@/lib/social-cards'

/** The product the page presents. */
const WORKSPACE = getProduct('workspace')

export const metadata = getPageMetadata({
  title: 'Workspace: build, test and release a TypeScript monorepo',
  description: `${WORKSPACE.proposition} Runs only the tasks a change reaches, says why, and releases packages from their commits.`,
  path: `${WORKSPACE.route}/`,
  image: solutionCard('workspace'),
  keywords: [
    'monorepo',
    'affected tasks',
    'TypeScript monorepo',
    'conventional commits',
    'changelog',
    'release',
    'git hooks',
    'Nx alternative',
    'Turborepo alternative',
  ],
})

/**
 * The Workspace product page.
 * @returns The page markup.
 */
export default function WorkspaceProductPage() {
  return <WorkspacePage />
}
