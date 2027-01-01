import type { ProductId } from '@/lib/products'
import { PageFeedback } from '@/components/feedback/page-feedback'
import { Footer } from '@/components/footer'
import { Header } from '@/components/header'
import { H2 } from '@/components/heading-with-anchor'
import { packageAccentHue } from '@/components/package/package-accents'
import { PageAccent } from '@/components/page-accent'
import { ProductSituations } from '@/components/products/product-situations'
import { LIBRARIES } from '@/lib/content'
import { orderWithinArea, primaryGuideArea } from '@/lib/guide-areas'
import { getGuide, getGuideIndex } from '@/lib/guides'
import { PRODUCT_PITCHES } from '@/lib/product-pitch'
import { getProduct, PRODUCTS } from '@/lib/products'
import { createError } from '@hyperfrontend/immutable-api-utils/built-in-copy/error'
import { fromEntries } from '@hyperfrontend/immutable-api-utils/built-in-copy/object'
import { SolutionStructuredData } from '../solution-structured-data'
import { ChangeRail } from './change-rail'
import { WORKSPACE_LEADING_SITUATIONS } from './leading-situations'
import { ProofSection } from './proof-section'
import { ReleaseExample } from './release-example'
import { LEAVES_OUT, START_GUIDE_SLUG, STATIONS } from './workspace-content'
import { WORKSPACE_SCOPE, workspaceCss } from './workspace-css'
import { WorkspaceHero } from './workspace-hero'
import { WORKSPACE_GUIDE_AREA, WorkspaceOnward } from './workspace-onward'

/** How many guides the closing section lists before it links to the rest. */
const GUIDES_LISTED = 6

/**
 * The guides of the build-and-release area that use Workspace, tutorials first.
 *
 * @returns The guides the closing section lists
 */
function workspaceGuides() {
  const area = getGuideIndex().filter(
    (guide) => primaryGuideArea(guide) === WORKSPACE_GUIDE_AREA && guide.packages.includes('@hyperfrontend/workspace')
  )
  return orderWithinArea(area).slice(0, GUIDES_LISTED)
}

/**
 * The Workspace product page. It opens on the pains a monorepo brings and
 * the part of Workspace that ends each, shows this repository shipping
 * through it, draws the line a change travels with what it leaves out, works
 * a release out in front of the reader, and ends where the other two
 * product pages end. Its figures are read at build time: the published
 * count from the site's list of libraries, the run from the run-state
 * service, the release table from `@hyperfrontend/versioning`.
 *
 * @returns The page
 */
export function WorkspacePage() {
  const product = getProduct('workspace')
  const start = getGuide(START_GUIDE_SLUG)
  if (start === null) throw createError(`The Workspace page leads to the guide ${START_GUIDE_SLUG}, which does not exist`)
  const hues = fromEntries(PRODUCTS.map((entry) => [entry.id, packageAccentHue(entry.packageName)])) as Record<ProductId, number>

  return (
    <div className="flex min-h-screen flex-col">
      <SolutionStructuredData product={product} />
      <PageAccent hue={packageAccentHue(product.packageName)} />
      <Header />
      <main id="main-content" className={`${WORKSPACE_SCOPE.slice(1)} flex-1`}>
        <style>{workspaceCss(hues)}</style>
        <WorkspaceHero product={product} startHref={`/docs/guides/${start.slug}/`} />
        <section aria-labelledby="where-the-time-goes" className="mx-auto max-w-7xl px-4 pb-20 sm:px-6 lg:px-8">
          <H2 id="where-the-time-goes" className="font-display text-3xl font-bold tracking-tight text-slate-900 dark:text-white">
            Where the time goes
          </H2>
          <p className="mt-3 max-w-2xl text-slate-600 dark:text-slate-400">
            What a growing repository costs a team every day, and the part of Workspace that ends each.
          </p>
          <ProductSituations
            product={product}
            situations={PRODUCT_PITCHES.workspace.situations}
            leading={WORKSPACE_LEADING_SITUATIONS}
            headingId="where-the-time-goes"
          />
        </section>
        <ProofSection product={product} published={LIBRARIES.length} />
        <ChangeRail stations={STATIONS} leavesOut={LEAVES_OUT} />
        <ReleaseExample />
        <WorkspaceOnward product={product} guides={workspaceGuides()} />
        <div className="mx-auto max-w-7xl px-4 pb-12 sm:px-6 lg:px-8">
          <PageFeedback className="border-t border-slate-200 pt-6 dark:border-slate-800" />
        </div>
      </main>
      <Footer />
    </div>
  )
}
