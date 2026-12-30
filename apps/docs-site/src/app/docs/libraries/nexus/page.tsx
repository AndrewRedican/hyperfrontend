import type { Metadata } from 'next'
import { LibraryDocPage } from '@/components/library-doc-page'
import { getLibraryMetadata } from '@/lib/metadata'

export function generateMetadata(): Metadata {
  return getLibraryMetadata('nexus')
}

export default function NexusPage() {
  return <LibraryDocPage title="Nexus" packageName="@hyperfrontend/nexus" slug="nexus" category="core" />
}
