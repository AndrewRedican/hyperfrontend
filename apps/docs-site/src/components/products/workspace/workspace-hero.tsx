import type { Product } from '@/lib/products'
import { TrackedLink } from '@/components/analytics/tracked-link'
import { ProductViews } from '@/components/products/product-views'
import { PIPELINE_ROUTE } from '@/lib/ci/sources'
import { SceneFigure } from './scene-figure'

/** What the affected-run animation shows, for a reader who cannot see it. */
const REACH_ALT =
  'Five projects joined by their imports under the command hf affected -t test. A file in core changes; the change reaches api through a value import and cli through an import a spec makes, and their tests light; it fades along a type-only import to types, whose test stays dark; it carries on to web. Three of five test tasks run, each with the rule and the file that selected it.'

/** Props for {@link WorkspaceHero}. */
export interface WorkspaceHeroProps {
  /** The Workspace product */
  product: Product
  /** The guide a reader starts with */
  startHref: string
}

/**
 * The top of the Workspace page: the switcher between the product's three
 * views, the proposition, how it delivers it, the two first moves (start the
 * tutorial, watch this repository's own runs), the install line, and the
 * affected run drawn rather than described.
 *
 * @param props - See {@link WorkspaceHeroProps}
 * @param props.product - The Workspace product
 * @param props.startHref - The guide a reader starts with
 * @returns The hero
 */
export function WorkspaceHero({ product, startHref }: WorkspaceHeroProps) {
  return (
    <section
      aria-labelledby="workspace-title"
      className="mx-auto grid max-w-7xl grid-cols-1 gap-10 px-4 pt-10 pb-16 sm:px-6 lg:grid-cols-12 lg:items-center lg:gap-12 lg:px-8 lg:pt-16 lg:pb-24"
    >
      <div className="min-w-0 lg:col-span-6">
        <ProductViews product={product} current="why" descriptor="Monorepos" />
        <h1
          id="workspace-title"
          className="mt-5 font-display text-4xl font-bold tracking-tight text-balance text-slate-900 sm:text-5xl lg:text-[3.4rem] lg:leading-[1.08] dark:text-white"
        >
          {product.proposition}
        </h1>
        <p className="mt-5 max-w-xl text-lg leading-relaxed text-pretty text-slate-600 dark:text-slate-300">{product.summary}</p>
        <div className="mt-8 flex flex-wrap gap-3">
          <TrackedLink
            href={startHref}
            event={{ kind: 'product', product: product.id, destination: 'get-started' }}
            className="btn-primary"
          >
            Get started
          </TrackedLink>
          <TrackedLink
            href={PIPELINE_ROUTE}
            event={{ kind: 'product', product: product.id, destination: 'documentation' }}
            className="btn-secondary"
          >
            See it running
          </TrackedLink>
        </div>
        <p className="mt-6 text-sm text-slate-500 dark:text-slate-400">
          <code className="rounded-sm bg-slate-100 px-1.5 py-0.5 font-mono text-[0.8rem] break-all text-slate-700 dark:bg-slate-800 dark:text-slate-200">
            npm install --save-dev {product.packageName}
          </code>
          <span className="ml-2">MIT · TypeScript and npm · nothing cached</span>
        </p>
      </div>
      <figure className="min-w-0 lg:col-span-6">
        <div className="overflow-hidden rounded-2xl border border-slate-200 shadow-sm dark:border-slate-800">
          <SceneFigure slug="workspace-reach" alt={REACH_ALT} eager />
        </div>
        <figcaption className="mt-3 text-sm text-slate-500 dark:text-slate-400">
          One file changes. Three of five test tasks run, and each says which import brought it in.
        </figcaption>
      </figure>
    </section>
  )
}
