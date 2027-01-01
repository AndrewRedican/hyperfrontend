import type { GuideIndexEntry } from '@/lib/guides'
import type { Product } from '@/lib/products'
import { TrackedLink } from '@/components/analytics/tracked-link'
import { H2 } from '@/components/heading-with-anchor'
import { PackageIcon } from '@/components/package/package-icon'
import { LIBRARIES } from '@/lib/content'
import { buildGuidesHref } from '@/lib/guide-filters'
import { libraryRoute } from '@/lib/library-routes'
import { directoryPage } from '@/lib/repository'

/** The guide area the Workspace guides are listed under. */
export const WORKSPACE_GUIDE_AREA = 'release'

/** Props for {@link WorkspaceOnward}. */
export interface WorkspaceOnwardProps {
  /** The Workspace product */
  product: Product
  /** The guides to list, tutorials first */
  guides: readonly GuideIndexEntry[]
}

/** The link style every column shares. */
const LINK = 'font-medium text-slate-800 underline-offset-4 hover:underline dark:text-slate-100'

/** The style of a column's heading. */
const COLUMN = 'font-mono text-xs font-semibold tracking-[0.16em] text-slate-500 uppercase dark:text-slate-400'

/**
 * A package's overview, by the site's own list of published libraries.
 *
 * @param name - npm package name
 * @returns Site-relative route, or null when the site does not document the package
 */
function packageHref(name: string): string | null {
  const library = LIBRARIES.find((entry) => entry.packageName === name)
  return library ? `${libraryRoute(library.slug, library.category)}/` : null
}

/**
 * Where a reader goes next, in the order the three product pages share:
 * the guides of the build-and-release area, the reference in depth order
 * (package overview, then architecture) and the source, then the packages
 * Workspace is made of, each published on its own.
 *
 * @param props - See {@link WorkspaceOnwardProps}
 * @param props.product - The Workspace product
 * @param props.guides - The guides to list
 * @returns The section
 */
export function WorkspaceOnward({ product, guides }: WorkspaceOnwardProps) {
  return (
    <section aria-labelledby="workspace-onward" className="wp-band border-t border-slate-200 dark:border-slate-800">
      <div className="mx-auto max-w-7xl px-4 py-16 sm:px-6 lg:px-8 lg:py-20">
        <H2 id="workspace-onward" className="font-display text-3xl font-bold tracking-tight text-slate-900 dark:text-white">
          Where to go next
        </H2>
        <div className="mt-8 grid grid-cols-1 gap-10 md:grid-cols-2 lg:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)_minmax(0,1fr)]">
          <div className="min-w-0">
            <h3 className={COLUMN}>Guides</h3>
            <ul className="mt-4 grid gap-2.5">
              {guides.map((guide) => (
                <li key={guide.slug} className="flex items-baseline gap-2">
                  <span className="wp-ink w-16 shrink-0 font-mono text-[0.7rem] uppercase">
                    {guide.type === 'tutorial' ? 'tutorial' : 'how-to'}
                  </span>
                  <a href={`/docs/guides/${guide.slug}/`} className={LINK}>
                    {guide.title}
                  </a>
                </li>
              ))}
            </ul>
            <a
              href={buildGuidesHref({ area: WORKSPACE_GUIDE_AREA })}
              className="mt-4 inline-block text-sm text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-white"
            >
              Every build and release guide <span aria-hidden="true">→</span>
            </a>
          </div>
          <div className="min-w-0">
            <h3 className={COLUMN}>Reference</h3>
            <ul className="mt-4 grid gap-2.5">
              <li>
                <TrackedLink
                  href={`${product.docsRoute}/`}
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
                <a href={`${product.docsRoute}/cli/`} className={LINK}>
                  The hf commands
                </a>
              </li>
            </ul>
          </div>
          <div className="min-w-0">
            <h3 className={COLUMN}>Source</h3>
            <ul className="mt-4 grid gap-2.5">
              <li>
                <TrackedLink
                  href={directoryPage('libs/workspace')}
                  event={{ kind: 'product', product: product.id, destination: 'repository' }}
                  external
                  className={LINK}
                >
                  The package on GitHub
                </TrackedLink>
              </li>
              <li>
                <TrackedLink
                  href={directoryPage('libs/workspace/src/executors')}
                  event={{ kind: 'product', product: product.id, destination: 'repository' }}
                  external
                  className={LINK}
                >
                  Its executors, to read or copy
                </TrackedLink>
              </li>
            </ul>
          </div>
        </div>
        <div className="mt-12 flex flex-col gap-4 rounded-2xl border border-slate-200 bg-white/70 p-5 lg:flex-row lg:items-center dark:border-slate-800 dark:bg-slate-900/50">
          <h3 className={`shrink-0 ${COLUMN}`}>Made of</h3>
          <ul className="flex flex-1 flex-wrap gap-2">
            {product.packages.flatMap((name) => {
              const href = packageHref(name)
              return href
                ? [
                    <li key={name}>
                      <a
                        href={href}
                        className="inline-flex items-center gap-1.5 rounded-full border border-slate-200 bg-white px-3 py-1 text-sm font-medium text-slate-700 hover:border-slate-300 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
                      >
                        <PackageIcon packageName={name} className="h-4 w-4" />
                        {name}
                      </a>
                    </li>,
                  ]
                : []
            })}
          </ul>
          <p className="shrink-0 text-sm text-slate-500 lg:max-w-[14rem] dark:text-slate-400">
            Each is published and versioned on its own.
          </p>
        </div>
      </div>
    </section>
  )
}
