import type { GuideIndexEntry } from '@/lib/guides'
import type { Product } from '@/lib/products'
import { TrackedLink } from '@/components/analytics/tracked-link'
import { H2 } from '@/components/heading-with-anchor'
import { PackageIcon } from '@/components/package/package-icon'
import { buildGuidesHref } from '@/lib/guide-filters'
import { shortPackageName } from '@/lib/guide-labels'
import { directoryPage } from '@/lib/repository'
import { FORGE_REPO_URL } from '@/lib/site'

/** The area of the guides index whose guides are Forge's. */
const HOSTING_AREA = 'hosting'

/** Props for {@link ForgeOnward}. */
export interface ForgeOnwardProps {
  /** The Forge product */
  product: Product
  /** The guides listed under Git hosting, in the order that area shows them */
  guides: readonly GuideIndexEntry[]
}

/** Classes every onward link shares. */
const LINK = 'font-medium text-slate-800 underline-offset-4 hover:underline dark:text-slate-100'

/**
 * Where a reader goes next: the guides for Git hosting, the reference, the
 * source in both places it lives, and the packages a reader meets through Forge.
 *
 * @param props - See {@link ForgeOnwardProps}
 * @param props.product - The Forge product
 * @param props.guides - The Git hosting guides
 * @returns The section
 */
export function ForgeOnward({ product, guides }: ForgeOnwardProps) {
  return (
    <section aria-labelledby="forge-onward" className="forge-band border-t border-slate-200 dark:border-slate-800">
      <div className="mx-auto max-w-7xl px-4 py-16 sm:px-6 lg:px-8 lg:py-20">
        <H2 id="forge-onward" className="font-display text-3xl font-bold tracking-tight text-slate-900 dark:text-white">
          Where to go next
        </H2>
        <div className="mt-8 grid gap-10 md:grid-cols-2 lg:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)_minmax(0,1fr)]">
          <div>
            <h3 className="font-mono text-xs font-semibold tracking-[0.16em] text-slate-500 uppercase dark:text-slate-400">Guides</h3>
            <ul className="mt-4 grid gap-2.5">
              {guides.map((guide) => (
                <li key={guide.slug} className="flex items-baseline gap-2">
                  <span className="forge-ink w-16 shrink-0 font-mono text-[0.7rem] uppercase">
                    {guide.type === 'tutorial' ? 'tutorial' : 'how-to'}
                  </span>
                  <a href={`/docs/guides/${guide.slug}/`} className={LINK}>
                    {guide.title}
                  </a>
                </li>
              ))}
            </ul>
            <a
              href={buildGuidesHref({ area: HOSTING_AREA })}
              className="mt-4 inline-block text-sm text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-white"
            >
              Every Git hosting guide <span aria-hidden="true">→</span>
            </a>
          </div>
          <div>
            <h3 className="font-mono text-xs font-semibold tracking-[0.16em] text-slate-500 uppercase dark:text-slate-400">Reference</h3>
            <ul className="mt-4 grid gap-2.5">
              <li>
                <TrackedLink
                  href={product.docsRoute}
                  event={{ kind: 'product', product: product.id, destination: 'documentation' }}
                  className={LINK}
                >
                  Package overview
                </TrackedLink>
              </li>
              <li>
                <a href={`${product.architectureRoute}/`} className={LINK}>
                  Architecture
                </a>
              </li>
              <li>
                <a href={`${product.docsRoute}/service/`} className={LINK}>
                  Service manual
                </a>
              </li>
            </ul>
            <h3 className="mt-8 font-mono text-xs font-semibold tracking-[0.16em] text-slate-500 uppercase dark:text-slate-400">
              Packages
            </h3>
            <ul className="mt-4 flex flex-wrap gap-2">
              {product.packages.map((name) => (
                <li key={name}>
                  <a
                    href={`/docs/libraries/${shortPackageName(name)}/`}
                    className="inline-flex items-center gap-1.5 rounded-full border border-slate-200 bg-white px-3 py-1 text-sm font-medium text-slate-700 hover:border-slate-300 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
                  >
                    <PackageIcon packageName={name} className="h-4 w-4" />
                    {name}
                  </a>
                </li>
              ))}
            </ul>
          </div>
          <div>
            <h3 className="font-mono text-xs font-semibold tracking-[0.16em] text-slate-500 uppercase dark:text-slate-400">Source</h3>
            <ul className="mt-4 grid gap-2.5">
              <li>
                <TrackedLink
                  href={directoryPage('libs/forge')}
                  event={{ kind: 'product', product: product.id, destination: 'repository' }}
                  external
                  className={LINK}
                >
                  The package on GitHub
                </TrackedLink>
              </li>
              <li>
                <TrackedLink
                  href={FORGE_REPO_URL}
                  event={{ kind: 'product', product: product.id, destination: 'repository' }}
                  external
                  className={LINK}
                >
                  The same code on Forge
                </TrackedLink>
              </li>
              <li>
                <TrackedLink
                  href={directoryPage('apps/forge')}
                  event={{ kind: 'product', product: product.id, destination: 'repository' }}
                  external
                  className={LINK}
                >
                  This project&apos;s instance
                </TrackedLink>
              </li>
            </ul>
          </div>
        </div>
      </div>
    </section>
  )
}
