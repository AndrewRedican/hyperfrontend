import { Breadcrumb } from '@/components/breadcrumb'
import { H1 } from '@/components/heading-with-anchor'
import { SizeIndex } from '@/components/size/size-index'
import { getPageMetadata } from '@/lib/metadata'
import { SIZES_ROUTE, sizeSlugs } from '@/lib/size/slugs'

export const metadata = getPageMetadata({
  title: 'Package sizes',
  description:
    'The bundle size and the publish size of every published HyperFrontend package, measured from the tarball npm holds for each version.',
  path: SIZES_ROUTE,
})

export default function SizesPage() {
  const entries = sizeSlugs().map((entry) => ({ packageName: entry.packageName, href: `${SIZES_ROUTE}/${entry.slug}` }))

  return (
    <>
      <Breadcrumb />
      <H1 className="font-display text-4xl font-bold tracking-tight text-slate-900 dark:text-white">Package sizes</H1>
      <p className="mt-4 text-lg text-slate-600 dark:text-slate-400">
        Measured from the tarball npm serves for each version. The figure beside a package is the one its size badge shows.
      </p>
      <SizeIndex entries={entries} />
    </>
  )
}
