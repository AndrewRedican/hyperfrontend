import type { ArchitecturePage } from '@/lib/architecture-page'
import type { ProductId } from '@/lib/products'
import { H2 } from '@/components/heading-with-anchor'
import { packageAccentHue } from '@/components/package/package-accents'
import { crossProductImports, sharedPackages } from '@/lib/architecture-facts'
import { canonicalHref } from '@/lib/canonical-href'
import { PRODUCTS } from '@/lib/products'
import { fromEntries } from '@hyperfrontend/immutable-api-utils/built-in-copy/object'
import { architectureCss } from './architecture-css'
import { AssemblyFigure } from './assembly-figure'
import { ImportPanel, SharedPanel } from './belonging-figure'
import { PackageChip } from './package-chip'
import { PrincipleGlyph } from './principle-glyphs'
import { ProductPlate } from './product-plate'
import { Prose } from './prose'

/** Classes every section heading on the page shares, the site's own H2 set a size larger. */
const SECTION_HEADING = 'font-display text-2xl font-bold tracking-tight text-slate-900 @xl:text-3xl dark:text-white'

/** Classes of the small capitals that label a part of the page. */
const EYEBROW = 'font-mono text-[11px] font-medium uppercase tracking-[0.16em] text-slate-500 dark:text-slate-400'

/** Props for {@link ArchitectureView}. */
export interface ArchitectureViewProps {
  /** The architecture document, divided into its parts */
  page: ArchitecturePage
}

/**
 * Capitalise the first letter of a phrase written to follow a colon.
 *
 * @param phrase - The phrase
 * @returns It as a sentence
 */
function sentence(phrase: string): string {
  return phrase.charAt(0).toUpperCase() + phrase.slice(1)
}

/**
 * The architecture page's body: the ecosystem drawn as the logo's cube and the
 * libraries beside it, each product as its own face, the difference between
 * belonging and importing shown on the packages that prove it, the principles
 * every package follows, and where to read on.
 *
 * Every word comes from the root architecture document, so the page and its
 * Markdown counterpart say the same thing; only the drawings are the page's own.
 *
 * @param props - See {@link ArchitectureViewProps}
 * @param props.page - The document's parts
 * @returns The page body
 */
export function ArchitectureView({ page }: ArchitectureViewProps) {
  const hues = fromEntries(PRODUCTS.map((product) => [product.id, packageAccentHue(product.packageName)])) as Record<ProductId, number>
  const libraries = page.products.map[PRODUCTS.length]
  const [shared] = sharedPackages()
  const [crossing] = crossProductImports()

  return (
    <div className="architecture-page">
      <style>{architectureCss(hues)}</style>

      <header className="pb-4">
        <p className={`${EYEBROW} flex items-center gap-2`}>
          <span className="h-1.5 w-1.5 rounded-full bg-primary-500" aria-hidden="true" />
          Architecture
        </p>
        <h1 className="mt-4 font-display text-4xl font-bold tracking-tight text-slate-900 @xl:text-5xl dark:text-white">{page.title}</h1>
        <Prose markdown={page.lead} className="mt-5 max-w-2xl text-lg" />
        <AssemblyFigure
          products={PRODUCTS}
          libraries={libraries?.packages.length ?? 0}
          librariesLabel={libraries?.label ?? ''}
          librariesAnchor={page.products.anchor}
        />
      </header>

      <section className="mt-16" aria-labelledby={page.products.anchor}>
        <H2 id={page.products.anchor} className={SECTION_HEADING}>
          {page.products.title}
        </H2>
        <Prose markdown={page.products.intro} className="mt-4 max-w-2xl" />
        <div className="mt-8 space-y-4">
          {PRODUCTS.map((product, index) => (
            <ProductPlate
              key={product.id}
              product={product}
              architecture={page.products.entries[product.id]}
              row={page.products.map[index]}
            />
          ))}
        </div>
        {libraries && (
          <div className="eco-libraries mt-4 rounded-2xl border border-dashed border-slate-300 p-5 @xl:p-6 dark:border-slate-700">
            <p className={EYEBROW}>{libraries.label}</p>
            <Prose markdown={page.products.libraries} className="mt-2 max-w-2xl" />
            <ul className="mt-5 flex flex-wrap gap-2" aria-label={libraries.label}>
              {libraries.packages.map((entry) => (
                <li key={entry.name}>
                  <PackageChip entry={entry} />
                </li>
              ))}
            </ul>
          </div>
        )}
      </section>

      <section className="mt-20" aria-labelledby={page.belonging.anchor}>
        <H2 id={page.belonging.anchor} className={SECTION_HEADING}>
          {page.belonging.title}
        </H2>
        <div className="mt-6 grid gap-6 @2xl:grid-cols-2">
          {page.belonging.paragraphs.map((paragraph, index) => {
            const panel =
              index === 0 && shared ? <SharedPanel shared={shared} /> : index === 1 && crossing ? <ImportPanel crossing={crossing} /> : null
            return (
              <div
                key={paragraph}
                className="flex flex-col rounded-2xl border border-slate-200 bg-white/70 p-5 dark:border-slate-800 dark:bg-slate-900/50"
              >
                <Prose markdown={paragraph} />
                {panel && <div className="mt-auto pt-6">{panel}</div>}
              </div>
            )
          })}
        </div>
      </section>

      <section className="mt-20" aria-labelledby={page.principles.anchor}>
        <H2 id={page.principles.anchor} className={SECTION_HEADING}>
          {page.principles.title}
        </H2>
        <ol className="mt-8 grid gap-x-10 gap-y-9 @2xl:grid-cols-2">
          {page.principles.items.map((principle, index) => (
            <li key={principle.title} className="flex gap-4">
              <PrincipleGlyph index={index} />
              <div className="min-w-0">
                <p className="font-display text-lg font-semibold text-slate-900 dark:text-white">{principle.title}</p>
                <Prose markdown={principle.body} className="mt-1.5" />
              </div>
            </li>
          ))}
        </ol>
      </section>

      <section className="mt-20 mb-8" aria-labelledby={page.reading.anchor}>
        <H2 id={page.reading.anchor} className={SECTION_HEADING}>
          {page.reading.title}
        </H2>
        <ul className="mt-6 grid gap-3 @2xl:grid-cols-3">
          {page.reading.items.map((item) => (
            <li key={item.href}>
              <a
                href={canonicalHref(item.href)}
                className="group flex h-full flex-col rounded-2xl border border-slate-200 bg-white/70 p-5 transition-colors hover:border-primary-300 dark:border-slate-800 dark:bg-slate-900/50 dark:hover:border-primary-800"
              >
                <span className="font-display font-semibold text-slate-900 dark:text-white">
                  {item.label}
                  <span aria-hidden="true" className="ml-1.5 inline-block text-slate-400 transition-transform group-hover:translate-x-0.5">
                    →
                  </span>
                </span>
                <span className="mt-1.5 text-sm leading-relaxed text-slate-600 dark:text-slate-400">{sentence(item.description)}</span>
              </a>
            </li>
          ))}
        </ul>
      </section>
    </div>
  )
}
