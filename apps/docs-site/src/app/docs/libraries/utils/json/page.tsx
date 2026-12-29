import type { Metadata } from 'next'
import { LibraryDocPage } from '@/components/library-doc-page'
import { getLibraryMetadata } from '@/lib/metadata'

export function generateMetadata(): Metadata {
  return getLibraryMetadata('json-utils')
}

export default function JsonUtilsPage() {
  return <LibraryDocPage title="JSON Utils" packageName="@hyperfrontend/json-utils" slug="json" category="utils" />
}
