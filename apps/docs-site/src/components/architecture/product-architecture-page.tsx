import type { PlacedFigure } from '@/lib/product-architecture'
import type { Product, ProductId } from '@/lib/products'
import type { ReactNode } from 'react'
import { Breadcrumb } from '@/components/breadcrumb'
import { DocumentShell } from '@/components/document/document-shell'
import { packageAccentHue } from '@/components/package/package-accents'
import { PageAccent } from '@/components/page-accent'
import { ReadmeContent } from '@/components/readme-content'
import { ARCHITECTURE_ROUTE } from '@/lib/architecture-anchors'
import { documentSubject } from '@/lib/document-model'
import { markdownToHtml } from '@/lib/markdown'
import { designProductArchitecture } from '@/lib/product-architecture'
import { PRODUCTS } from '@/lib/products'
import { extractMarkdownSections } from '@/lib/slug'
import { fromEntries } from '@hyperfrontend/immutable-api-utils/built-in-copy/object'
import { FeaturesHandoff } from './figures/features-handoff'
import { FeaturesSealed } from './figures/features-sealed'
import { FeaturesShellBuild } from './figures/features-shell-build'
import { FeaturesStack } from './figures/features-stack'
import { ForgeSockets } from './figures/forge-sockets'
import { WorkspaceAffectedRun } from './figures/workspace-affected-run'
import { WorkspaceLines } from './figures/workspace-lines'
import { productArchitectureCss } from './product-architecture-css'
import { FaceGlyph } from './product-plate'
import { Prose } from './prose'

/** Props for {@link ProductArchitecturePage}. */
export interface ProductArchitecturePageProps {
  /** Whose architecture */
  product: Product
  /** The document, with the loader's link rewriting applied */
  markdown: string
}

/**
 * The figure drawn in one slot.
 *
 * @param placed - The slot and the figure it holds
 * @returns The figure
 */
function figureFor(placed: PlacedFigure): ReactNode {
  switch (placed.figure) {
    case 'workspace-lines':
      return <WorkspaceLines />
    case 'workspace-affected-run':
      return <WorkspaceAffectedRun />
    case 'forge-sockets':
      return <ForgeSockets />
    case 'features-handoff':
      return <FeaturesHandoff />
    case 'features-stack':
      return <FeaturesStack rows={placed.rows} />
    case 'features-sealed':
      return <FeaturesSealed />
    case 'features-shell-build':
      return <FeaturesShellBuild />
  }
}

/**
 * A product's architecture, set as a designed page. The words are the
 * document's own, so GitHub and the Markdown counterpart read the same text;
 * the page sets the title and lead as a header beside the product's face of
 * the cube, and draws a figure where the document has a diagram.
 *
 * @param props - See {@link ProductArchitecturePageProps}
 * @param props.product - Whose architecture
 * @param props.markdown - The document
 * @returns The page
 */
export async function ProductArchitecturePage({ product, markdown }: ProductArchitecturePageProps) {
  const document = designProductArchitecture(product.id, markdown)
  const hues = fromEntries(PRODUCTS.map((entry) => [entry.id, packageAccentHue(entry.packageName)])) as Record<ProductId, number>
  const [opening, ...rest] = document.lead
  const slots = fromEntries(document.figures.map((placed) => [placed.slot, figureFor(placed)]))

  return (
    <>
      <PageAccent hue={packageAccentHue(product.packageName)} />
      <DocumentShell
        descriptor={{
          route: product.architectureRoute,
          title: `${product.packageName} architecture`,
          subject: documentSubject('architecture', product.packageName),
          kind: 'architecture',
        }}
        sections={extractMarkdownSections(document.body)}
      >
        <Breadcrumb />
        <div className="product-architecture">
          <style>{productArchitectureCss(product.id, hues)}</style>
          <header className="not-prose mb-10 flex flex-col-reverse gap-6 @2xl:flex-row @2xl:items-start @2xl:justify-between">
            <div className="min-w-0 max-w-2xl">
              <p className="flex items-center gap-2 font-mono text-xs font-semibold uppercase tracking-[0.18em] text-slate-500 dark:text-slate-400">
                <span
                  className="h-1.5 w-1.5 rounded-full"
                  style={{ backgroundColor: `var(--cube-${product.id}-ink)` }}
                  aria-hidden="true"
                />
                Product architecture
              </p>
              <h1 className="mt-3 font-display text-4xl font-bold tracking-tight text-slate-900 @xl:text-5xl dark:text-white">
                {product.name}
              </h1>
              {opening ? <Prose markdown={opening} className="mt-5 text-lg" /> : null}
              {rest.map((paragraph) => (
                <Prose key={paragraph} markdown={paragraph} className="mt-4" />
              ))}
              <p className="mt-5 text-sm text-slate-500 dark:text-slate-400">
                One of three products.{' '}
                <a
                  href={`${ARCHITECTURE_ROUTE}/`}
                  className="font-medium text-slate-700 underline-offset-4 hover:underline dark:text-slate-200"
                >
                  How they fit together
                </a>
              </p>
            </div>
            <FaceGlyph product={product} />
          </header>
          <div className="pa-doc">
            <ReadmeContent html={await markdownToHtml(document.body)} mermaidDiagrams={[]} slots={slots} />
          </div>
        </div>
      </DocumentShell>
    </>
  )
}
