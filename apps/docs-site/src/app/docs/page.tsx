import type { Product } from '@/lib/products'
import { Breadcrumb } from '@/components/breadcrumb'
import { DocsContentWrapper } from '@/components/docs-content-wrapper'
import { H1, H2 } from '@/components/heading-with-anchor'
import { HuedPackageMark } from '@/components/package/hued-package-mark'
import { ECOSYSTEM_ALTITUDES, ECOSYSTEM_TIERS, levelAnchor } from '@/lib/ecosystem'
import { areaOfPackage } from '@/lib/guide-areas'
import { buildGuidesHref } from '@/lib/guide-filters'
import { getPageMetadata } from '@/lib/metadata'
import { PRODUCTS, productHref, UMBRELLA } from '@/lib/products'
import Link from 'next/link'

export const metadata = getPageMetadata({
  title: 'Get Started',
  description:
    'Where to start with HyperFrontend: Workspace to build and release a repository, Forge to host it, Features to compose applications, or one focused library.',
  path: '/docs/',
})

/** One link in a product's row. */
interface RowLink {
  /** Link text */
  label: string
  /** Site route or absolute address */
  href: string
}

/**
 * Pages a product offers before its reference, by product: the steps a reader
 * takes first. Only Features has them today.
 */
const FIRST_STEPS: Readonly<Record<Product['id'], readonly RowLink[]>> = {
  workspace: [],
  forge: [],
  features: [
    { label: 'Quick start', href: '/docs/quick-start' },
    { label: 'Core concepts', href: '/docs/core-concepts' },
    { label: 'Is it the right fit?', href: '/docs/is-hyperfrontend-right-for-you' },
  ],
}

/** The levels of the library index below the complete solutions, which the libraries row links into. */
const LIBRARY_LEVELS = ECOSYSTEM_TIERS.filter((tier) => tier.altitude !== 'solution')

/**
 * The documentation's entry page: where a reader chooses a way in.
 *
 * Every product and every library stands on its own, so the page does not walk
 * one product's installation; it sends a reader to the product whose problem
 * they have, or past the products to a single library, and each of those pages
 * carries its own quick start. The products, their propositions and their
 * proof are read from the product model, so this page never words a product
 * differently from the rest of the site.
 *
 * @returns The entry page
 */
export default function DocsPage() {
  return (
    <DocsContentWrapper>
      <Breadcrumb />

      <H1 className="font-display text-4xl font-bold tracking-tight text-slate-900 dark:text-white">Get Started</H1>
      <p className="mt-4 text-lg text-slate-600 dark:text-slate-400">{UMBRELLA.tagline}</p>

      <section className="mt-10" aria-labelledby="start-with-a-solution">
        <H2 id="start-with-a-solution" className="text-2xl font-bold text-slate-900 dark:text-white">
          Start with a solution
        </H2>
        <ul className="mt-5 space-y-4" role="list">
          {PRODUCTS.map((product) => (
            <li key={product.id}>
              <ProductRow product={product} />
            </li>
          ))}
        </ul>
      </section>

      <section className="mt-12" aria-labelledby="or-take-one-library">
        <H2 id="or-take-one-library" className="text-2xl font-bold text-slate-900 dark:text-white">
          Or take one library
        </H2>
        <p className="mt-3 text-slate-600 dark:text-slate-400">
          {ECOSYSTEM_ALTITUDES.library.heading} and {ECOSYSTEM_ALTITUDES.utility.heading.toLowerCase()} need none of the solutions.
        </p>
        <ul className="mt-4 flex flex-wrap gap-2" role="list">
          {LIBRARY_LEVELS.map((tier) => (
            <li key={tier.id}>
              <Link
                href={`${UMBRELLA.librariesRoute}#${levelAnchor(tier)}`}
                className="inline-flex min-h-[44px] items-center gap-2 rounded-full border border-slate-200 bg-white px-4 text-sm text-slate-700 transition-colors hover:border-primary-300 hover:text-primary-700 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300 dark:hover:border-primary-700 dark:hover:text-primary-300"
              >
                {tier.label || ECOSYSTEM_ALTITUDES[tier.altitude].heading}
                <span className="text-xs text-slate-400 dark:text-slate-500">{tier.packages.length}</span>
              </Link>
            </li>
          ))}
        </ul>
        <p className="mt-4">
          <Link href={UMBRELLA.librariesRoute} className="font-medium text-primary-600 hover:underline dark:text-primary-400">
            Browse every package <span aria-hidden="true">→</span>
          </Link>
        </p>
      </section>

      <section className="mt-12 grid gap-4 sm:grid-cols-2" aria-label="Learn and check">
        <Link
          href={buildGuidesHref({ type: 'tutorial' })}
          className="group rounded-xl border border-slate-200 bg-white p-5 transition-colors hover:border-primary-300 hover:bg-primary-50 dark:border-slate-700 dark:bg-slate-900 dark:hover:border-primary-700 dark:hover:bg-primary-950/30"
        >
          <span className="block font-semibold text-slate-900 group-hover:text-primary-600 dark:text-white dark:group-hover:text-primary-400">
            Learn by building
          </span>
          <span className="mt-1 block text-sm text-slate-600 dark:text-slate-400">
            Tutorials that leave you with something working, one step at a time.
          </span>
        </Link>
        <Link
          href="/docs/node-support"
          className="group rounded-xl border border-slate-200 bg-white p-5 transition-colors hover:border-primary-300 hover:bg-primary-50 dark:border-slate-700 dark:bg-slate-900 dark:hover:border-primary-700 dark:hover:bg-primary-950/30"
        >
          <span className="block font-semibold text-slate-900 group-hover:text-primary-600 dark:text-white dark:group-hover:text-primary-400">
            Before you install
          </span>
          <span className="mt-1 block text-sm text-slate-600 dark:text-slate-400">The Node.js versions every package supports.</span>
        </Link>
      </section>
    </DocsContentWrapper>
  )
}

/** Props for {@link ProductRow}. */
interface ProductRowProps {
  /** The product to introduce */
  product: Product
}

/**
 * One product as a way in: its mark, name and proposition, the first steps it
 * offers, and the paths onward to its architecture, its guides and the proof a
 * reader can open for themselves.
 *
 * The name links to the product; the onward paths are separate links beside
 * it, never nested inside it.
 * @param props - See {@link ProductRowProps}.
 * @param props.product - The product to introduce
 * @returns The row
 */
function ProductRow({ product }: ProductRowProps) {
  const proof = product.evidence[0]
  const links: RowLink[] = [
    ...FIRST_STEPS[product.id],
    { label: 'Architecture', href: product.architectureRoute },
    { label: 'Guides', href: buildGuidesHref({ area: areaOfPackage(product.packageName) }) },
    ...(proof ? [{ label: proof.label, href: proof.href }] : []),
  ]

  return (
    <div className="flex gap-4 rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-700 dark:bg-slate-900">
      <HuedPackageMark packageName={product.packageName} className="mt-1 h-9 w-9 shrink-0" />
      <div className="min-w-0">
        <h3 className="text-lg font-semibold">
          <Link href={productHref(product)} className="text-slate-900 hover:text-primary-600 dark:text-white dark:hover:text-primary-400">
            {product.name}
          </Link>
        </h3>
        <p className="mt-1 text-slate-600 dark:text-slate-400">{product.proposition}</p>
        <ul className="mt-3 flex flex-wrap gap-x-4 gap-y-1 text-sm" role="list">
          {links.map((link) => (
            <li key={link.href}>
              {link.href.startsWith('http') ? (
                <a href={link.href} className="text-primary-600 hover:underline dark:text-primary-400">
                  {link.label}
                </a>
              ) : (
                <Link href={link.href} className="text-primary-600 hover:underline dark:text-primary-400">
                  {link.label}
                </Link>
              )}
            </li>
          ))}
        </ul>
      </div>
    </div>
  )
}
