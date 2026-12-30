import type { Metadata } from 'next'
import { LibraryDocPage } from '@/components/library-doc-page'
import { getLibraryMetadata } from '@/lib/metadata'

export function generateMetadata(): Metadata {
  return getLibraryMetadata('list-utils')
}

export default function ListUtilsPage() {
  return <LibraryDocPage title="List Utils" packageName="@hyperfrontend/list-utils" slug="list" category="utils" />
}
