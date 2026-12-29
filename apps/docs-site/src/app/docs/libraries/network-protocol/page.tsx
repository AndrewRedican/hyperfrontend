import type { Metadata } from 'next'
import { LibraryDocPage } from '@/components/library-doc-page'
import { getLibraryMetadata } from '@/lib/metadata'

export function generateMetadata(): Metadata {
  return getLibraryMetadata('network-protocol')
}

export default function NetworkProtocolPage() {
  return <LibraryDocPage title="Network Protocol" packageName="@hyperfrontend/network-protocol" slug="network-protocol" category="core" />
}
