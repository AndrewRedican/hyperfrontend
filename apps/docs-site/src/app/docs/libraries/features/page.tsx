import type { Metadata } from 'next'
import { LibraryDocPage } from '@/components/library-doc-page'
import { getLibraryMetadata } from '@/lib/metadata'

export function generateMetadata(): Metadata {
  return getLibraryMetadata('features')
}

export default function FeaturesPage() {
  return <LibraryDocPage title="Features" packageName="@hyperfrontend/features" slug="features" category="core" />
}
