import type { Metadata } from 'next'
import { Breadcrumb } from '@/components/breadcrumb'
import { H1 } from '@/components/heading-with-anchor'
import { SizeAnalysis } from '@/components/size/size-analysis'
import { getSizeMetadata } from '@/lib/metadata'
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
      <Breadcrumb />
      <H1 className="font-display text-4xl font-bold tracking-tight text-slate-900 dark:text-white">{`Size of ${entry.packageName}`}</H1>
      <p className="mt-4 text-lg text-slate-600 dark:text-slate-400">
        Measured from the tarball npm holds for each version. Shipped sizes are the files as npm delivers them; loaded sizes are what a
        consumer&apos;s bundler or page pays for code it loads, minified with terser and compressed. The two are never added together.
      </p>
      <SizeAnalysis packageName={entry.packageName} />
    </>
  )
}
