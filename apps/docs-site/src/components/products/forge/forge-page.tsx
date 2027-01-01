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
import { SolutionStructuredData } from '../solution-structured-data'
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
    `${SCOPE} .forge-duty-link:hover,${SCOPE} .forge-duty-link:focus-visible{border-color:color-mix(in srgb,var(--cube-forge-ink) 55%,transparent);background-color:color-mix(in srgb,var(--cube-forge-ink) 6%,transparent)}`,
    anatomyWires(),
  ].join('')
}

/** Half the gap between the figure's columns: where the trunk each side's wires meet runs. */
const HALF_COLUMN_GAP = '1.5rem'

/** Half the gap between two cards in a column: how far a card's stretch of trunk reaches to meet its neighbour's. */
const HALF_CARD_GAP = '.375rem'

/** The wires' stroke. */
const WIRE = '1.5px dashed color-mix(in srgb,var(--cube-forge-ink) 60%,transparent)'

/**
 * The anatomy's wires on a wide screen, drawn as a tree so every one reaches
 * the process: each card sends a stub halfway across the gap, the stubs meet
 * a trunk that runs from the first card's middle to the last card's, and one
 * more stub joins the trunk to the process at its middle. The process is
 * centred on the list, so the trunk passes its middle whatever height the
 * cards wrap to. Below the wide layout the figure stacks and draws no wires.
 *
 * @returns CSS text
 */
function anatomyWires(): string {
  const base = `content:'';position:absolute;pointer-events:none`
  const rules = (side: 'in' | 'out') => {
    const near = side === 'in' ? 'left' : 'right'
    const list = `${SCOPE} .forge-duties-${side} .forge-duty`
    return [
      `${list}::after{${base};${near}:100%;top:50%;width:${HALF_COLUMN_GAP};border-top:${WIRE};transform:translateY(-50%)}`,
      `${list}::before{${base};${near}:calc(100% + ${HALF_COLUMN_GAP} - .75px);top:-${HALF_CARD_GAP};bottom:-${HALF_CARD_GAP};border-left:${WIRE}}`,
      `${list}:first-child::before{top:50%}`,
      `${list}:last-child::before{bottom:50%}`,
    ].join('')
  }
  const core = `${SCOPE} .forge-core`
  return `@media (min-width:64rem){${rules('in')}${rules('out')}${core}::before,${core}::after{${base};top:50%;width:${HALF_COLUMN_GAP};border-top:${WIRE};transform:translateY(-50%)}${core}::before{right:calc(100% + 2px)}${core}::after{left:calc(100% + 2px)}}`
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
      <SolutionStructuredData product={product} />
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
