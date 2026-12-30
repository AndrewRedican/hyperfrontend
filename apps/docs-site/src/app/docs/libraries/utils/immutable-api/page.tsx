import type { Metadata } from 'next'
import { LibraryDocPage } from '@/components/library-doc-page'
import { getLibraryMetadata } from '@/lib/metadata'

export function generateMetadata(): Metadata {
  return getLibraryMetadata('immutable-api-utils')
}

export default function ImmutableApiUtilsPage() {
  return (
    <LibraryDocPage title="Immutable API Utils" packageName="@hyperfrontend/immutable-api-utils" slug="immutable-api" category="utils" />
  )
}
