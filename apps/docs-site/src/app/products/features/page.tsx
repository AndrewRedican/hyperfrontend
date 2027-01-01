import type { ProductId } from '@/lib/products'
import { PageFeedback } from '@/components/feedback/page-feedback'
import { Footer } from '@/components/footer'
import { Header } from '@/components/header'
import { H2 } from '@/components/heading-with-anchor'
import { packageAccentHue } from '@/components/package/package-accents'
import { ContractExample } from '@/components/products/features/contract-example'
import { FeaturesHero } from '@/components/products/features/features-hero'
import { FeaturesOnward } from '@/components/products/features/features-onward'
import { FEATURES_PAGE_SCOPE, featuresPageCss } from '@/components/products/features/features-page-css'
import { FeaturesValue } from '@/components/products/features/features-value'
import { HowItWorks } from '@/components/products/features/how-it-works'
import { FEATURES_LEADING_SITUATIONS } from '@/components/products/features/leading-situations'
import { ProductSituations } from '@/components/products/product-situations'
import { SolutionStructuredData } from '@/components/products/solution-structured-data'
import { liveDemos } from '@/lib/demo-manifest'
import { getPageMetadata } from '@/lib/metadata'
import { PRODUCT_PITCHES } from '@/lib/product-pitch'
import { getProduct, PRODUCTS } from '@/lib/products'
import { solutionCard } from '@/lib/social-cards'
import { fromEntries } from '@hyperfrontend/immutable-api-utils/built-in-copy/object'

const product = getProduct('features')

/** What the page's situations are drawn from. The pitch's own pain and fix lines are the home page's teaser, so this page goes a level deeper instead of repeating them. */
const pitch = PRODUCT_PITCHES.features

export const metadata = getPageMetadata({
  title: 'Features: compose applications that deploy independently',
  description:
    'Compose applications that develop and deploy independently: embed another team’s app over a typed, supervised channel, in any framework.',
  path: `${product.route}/`,
  image: solutionCard('features'),
  keywords: ['micro-frontends', 'microfrontend', 'iframe', 'postMessage', 'Module Federation alternative', 'composable applications'],
})

/** Classes every section heading on the page shares. */
const SECTION_HEADING = 'font-display text-2xl font-bold tracking-tight text-slate-900 sm:text-3xl dark:text-white'

/** Classes of the line under a section heading. */
const SECTION_LEAD = 'mt-3 max-w-2xl text-slate-600 dark:text-slate-400'

/**
 * The Features product page: the situations it ends, why composing applications is worth its price,
 * how a feature runs inside a host, what the two teams actually write, and
 * where to try it and start.
 * @returns The page markup.
 */
export default function FeaturesProductPage() {
  const hues = fromEntries(PRODUCTS.map((entry) => [entry.id, packageAccentHue(entry.packageName)])) as Record<ProductId, number>
  const featured = liveDemos().find((entry) => entry.featured) ?? liveDemos()[0]

  return (
    <div className="flex min-h-screen flex-col">
      <SolutionStructuredData product={product} />
      <Header />
      <main id="main-content" className={`${FEATURES_PAGE_SCOPE} flex-1`}>
        <style>{featuresPageCss(hues)}</style>
        <FeaturesHero product={product} featured={featured} />

        <div className="mx-auto max-w-7xl px-4 pb-20 sm:px-6 lg:px-8">
          <section aria-labelledby="where-it-hurts">
            <H2 id="where-it-hurts" className={SECTION_HEADING}>
              Where it hurts today
            </H2>
            <p className={SECTION_LEAD}>Pains of shipping one front end with many teams, and the part of Features that ends each one.</p>
            <ProductSituations
              product={product}
              situations={pitch.situations}
              leading={FEATURES_LEADING_SITUATIONS}
              headingId="where-it-hurts"
            />
          </section>

          <section aria-labelledby="why-compose" className="mt-24">
            <H2 id="why-compose" className={SECTION_HEADING}>
              Why compose applications, not code
            </H2>
            <p className={SECTION_LEAD}>
              Each feature stays a web page of its own, in its own browser context, built and released by its own team.
            </p>
            <FeaturesValue headingId="why-compose" />
          </section>

          <section aria-labelledby="how-it-works" className="mt-24">
            <H2 id="how-it-works" className={SECTION_HEADING}>
              How a feature runs inside a host
            </H2>
            <p className={SECTION_LEAD}>
              The host seats the feature’s shell in its page. The feature runs on its own origin, in its own browsing context, and the two
              talk over one channel.
            </p>
            <HowItWorks headingId="how-it-works" architectureHref={product.architectureRoute} />
          </section>

          <section aria-labelledby="the-contract" className="mt-24">
            <H2 id="the-contract" className={SECTION_HEADING}>
              The contract is all two teams share
            </H2>
            <p className={SECTION_LEAD}>
              The feature declares the messages it sends and accepts. The host picks a display mode and gets back a handle to send, listen
              and close through.
            </p>
            <ContractExample />
          </section>

          <FeaturesOnward product={product} demosHeadingId="try-it" startHeadingId="start-building" />

          <PageFeedback className="mt-20 border-t border-slate-200 pt-6 dark:border-slate-800" />
        </div>
      </main>
      <Footer />
    </div>
  )
}
