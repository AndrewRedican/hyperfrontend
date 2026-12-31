import type { Metadata } from 'next'
import { Breadcrumb } from '@/components/breadcrumb'
import { GuidesIndexList } from '@/components/guides/guides-index-list'
import { JsonLd } from '@/components/json-ld'
import { getGuideIndex, getGuidePackageOptions } from '@/lib/guides'
import { getGuidesIndexMetadata } from '@/lib/metadata'
import { SITE_URL } from '@/lib/site'

export const metadata: Metadata = getGuidesIndexMetadata()

export default function GuidesPage() {
  const guides = getGuideIndex()
  const packageOptions = getGuidePackageOptions()

  return (
    <div className="mx-auto max-w-5xl">
      <Breadcrumb />
      <JsonLd
        data={{
          '@context': 'https://schema.org',
          '@type': 'ItemList',
          name: 'HyperFrontend guides and tutorials',
          numberOfItems: guides.length,
          itemListElement: guides.map((guide, index) => ({
            '@type': 'ListItem',
            position: index + 1,
            name: guide.title,
            url: `${SITE_URL}${guide.route}/`,
          })),
        }}
      />
      <h1 className="font-display text-4xl font-bold tracking-tight text-slate-900 dark:text-white">Guides &amp; Tutorials</h1>
      <div className="mt-6">
        <GuidesIndexList guides={guides} packageOptions={packageOptions} />
      </div>
    </div>
  )
}
