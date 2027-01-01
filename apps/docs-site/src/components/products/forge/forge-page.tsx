import type { ProductId } from '@/lib/products'
import { themed } from '@/components/architecture/architecture-css'
import { PageFeedback } from '@/components/feedback/page-feedback'
import { Footer } from '@/components/footer'
import { Header } from '@/components/header'
import { packageAccentHue } from '@/components/package/package-accents'
import { PageAccent } from '@/components/page-accent'
import { cubePaletteCss } from '@/lib/brand-cube/palette'
import { primaryGuideArea, orderWithinArea } from '@/lib/guide-areas'
import { getGuideIndex } from '@/lib/guides'
import { getProduct, PRODUCTS } from '@/lib/products'
import { fromEntries } from '@hyperfrontend/immutable-api-utils/built-in-copy/object'
import { ForgeAnatomy } from './forge-anatomy'
import { ForgeAnyHost } from './forge-any-host'
import { TRY_IT_ANCHOR } from './forge-content'
import { ForgeHero } from './forge-hero'
import { ForgeOnward } from './forge-onward'
import { ForgeProof } from './forge-proof'

/** The selector every rule of the page is scoped to. */
const SCOPE = '.forge-product'

/**
 * The page's stylesheet: the cube's product colours, Forge's ink, the wash
 * behind its bands, and the wires that join each
 * duty to the process on a wide screen.
 *
 * @returns CSS text
 */
function forgeCss(): string {
  const hues = fromEntries(PRODUCTS.map((product) => [product.id, packageAccentHue(product.packageName)])) as Record<ProductId, number>
  return [
    cubePaletteCss(SCOPE, hues),
    `${SCOPE} .forge-ink{color:var(--cube-forge-ink)}`,
    `${SCOPE} .forge-core{border-color:var(--cube-forge-ink);background:color-mix(in srgb,var(--cube-forge-ink) 6%,var(--cube-gap))}`,
    themed(
      `${SCOPE} .forge-band`,
      'background-color',
      'color-mix(in srgb,var(--cube-forge-ink) 4%,#f8fafc)',
      'color-mix(in srgb,var(--cube-forge-ink) 6%,#0b1120)'
    ),
    `@media (min-width:64rem){${SCOPE} .forge-wire-in::after,${SCOPE} .forge-wire-out::after{content:'';position:absolute;top:50%;width:3rem;border-top:1.5px dashed var(--cube-forge-ink);opacity:.55}${SCOPE} .forge-wire-in::after{left:100%}${SCOPE} .forge-wire-out::after{right:100%}}`,
  ].join('')
}

/**
 * The guides a Forge reader is offered: those the guides index lists under
 * Git hosting, in that area's order.
 *
 * @returns The guides
 */
function hostingGuides() {
  return orderWithinArea(getGuideIndex().filter((guide) => primaryGuideArea(guide) === 'hosting'))
}

/**
 * The Forge product page: why a developer would keep their code on a host
 * they run, the instance this project runs as proof, what one process does
 * and leaves out, the library half for tool authors, and where to go next.
 *
 * @returns The page
 */
export function ForgePage() {
  const product = getProduct('forge')
  return (
    <div className="flex min-h-screen flex-col">
      <PageAccent hue={packageAccentHue(product.packageName)} />
      <Header />
      <main id="main-content" className="forge-product flex-1">
        <style>{forgeCss()}</style>
        <ForgeHero product={product} tryHref={`${product.docsRoute}/#${TRY_IT_ANCHOR}`} />
        <ForgeProof product={product} />
        <ForgeAnatomy packageName={product.packageName} />
        <ForgeAnyHost product={product} />
        <ForgeOnward product={product} guides={hostingGuides()} />
        <div className="mx-auto max-w-7xl px-4 pb-12 sm:px-6 lg:px-8">
          <PageFeedback className="border-t border-slate-200 pt-6 dark:border-slate-800" />
        </div>
      </main>
      <Footer />
    </div>
  )
}
