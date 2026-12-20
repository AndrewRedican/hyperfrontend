import type { Metadata } from 'next'
import { Breadcrumb } from '@/components/breadcrumb'
import { H1 } from '@/components/heading-with-anchor'
import { packageAccentHue } from '@/components/package/package-accents'
import { packageTitle } from '@/components/package/package-name'
import { PageAccent } from '@/components/page-accent'
import { SizeExplorer } from '@/components/size/size-explorer'
import { getSizeMetadata } from '@/lib/metadata'
import { sizeDocsOf } from '@/lib/size/docs-index'
import { sizeSlugs } from '@/lib/size/slugs'
import { notFound } from 'next/navigation'

/**
 * Route parameters for a size page.
 */
interface SizeRouteParams {
  /** The package name without its scope */
  slug: string
}

type SizePageProps = { params: Promise<SizeRouteParams> }

export function generateStaticParams() {
  return sizeSlugs().map(({ slug }) => ({ slug }))
}

export async function generateMetadata({ params }: SizePageProps): Promise<Metadata> {
  const { slug } = await params
  return getSizeMetadata(slug)
}

export default async function SizePage({ params }: SizePageProps) {
  const { slug } = await params
  const entry = sizeSlugs().find((candidate) => candidate.slug === slug)

  if (!entry) {
    notFound()
  }

  return (
    <>
      {/* why: a package's size page is tinted with the package's own hue, as its documentation is, so the two read as one place */}
      <PageAccent hue={packageAccentHue(entry.packageName)} />
      <SizeExplorer packageName={entry.packageName} docs={sizeDocsOf(entry.packageName)}>
        <Breadcrumb />
        <p className="size-eyebrow">Size</p>
        <H1 className="font-display text-3xl font-bold tracking-tight text-slate-900 dark:text-white sm:text-4xl">
          {packageTitle(entry.packageName)}
        </H1>
      </SizeExplorer>
    </>
  )
}
