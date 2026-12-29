import type { Metadata } from 'next'
import { LibraryDocPage } from '@/components/library-doc-page'
import { getLibraryMetadata } from '@/lib/metadata'

export function generateMetadata(): Metadata {
  return getLibraryMetadata('versioning')
}

export default function VersioningPage() {
  return <LibraryDocPage title="Versioning" packageName="@hyperfrontend/versioning" slug="versioning" category="supporting" />
}
