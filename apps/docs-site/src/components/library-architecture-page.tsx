import { ProductArchitecturePage } from '@/components/architecture/product-architecture-page'
import { Breadcrumb } from '@/components/breadcrumb'
import { MarkdownDocPage } from '@/components/document/markdown-doc-page'
import { packageAccentHue } from '@/components/package/package-accents'
import { getLibraryArchitecture } from '@/lib/docs-loader'
import { documentSubject } from '@/lib/document-model'
import { PRODUCTS } from '@/lib/products'
import { notFound } from 'next/navigation'

/** Props for {@link LibraryArchitecturePage}. */
export interface LibraryArchitecturePageProps {
  /** Library URL slug (e.g. 'features') */
  slug: string
  /** Full npm package name (e.g. '@hyperfrontend/features') */
  packageName: string
}

/**
 * One library's ARCHITECTURE.md, published under its package.
 *
 * The library architecture routes differ only in which document they
 * load and which package they link back to, so they share this component
 * rather than each repeating the loader, the renderer, and the index wiring.
 * @param props - See {@link LibraryArchitecturePageProps}.
 * @param props.slug - Library URL slug
 * @param props.packageName - Full npm package name
 * @returns The rendered architecture document.
 * @example
 * ```tsx
 * <LibraryArchitecturePage slug="features" packageName="@hyperfrontend/features" />
 * ```
 */
export function LibraryArchitecturePage({ slug, packageName }: LibraryArchitecturePageProps) {
  const markdown = getLibraryArchitecture(slug)

  if (!markdown) {
    notFound()
  }

  // why: a product's own package is the product, so its architecture is set as a designed page with figures in place of the diagrams; every other library keeps the plain document
  const product = PRODUCTS.find((entry) => entry.packageName === packageName)
  if (product) return <ProductArchitecturePage product={product} markdown={markdown} />

  return (
    <MarkdownDocPage
      markdown={markdown}
      accent={packageAccentHue(packageName)}
      descriptor={{
        route: `/docs/libraries/${slug}/architecture`,
        title: `${packageName} architecture`,
        subject: documentSubject('architecture', packageName),
        kind: 'architecture',
      }}
      before={<Breadcrumb />}
    />
  )
}
