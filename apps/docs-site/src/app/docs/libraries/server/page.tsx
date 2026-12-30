import type { Metadata } from 'next'
import { LibraryDocPage } from '@/components/library-doc-page'
import { getLibraryMetadata } from '@/lib/metadata'

export function generateMetadata(): Metadata {
  return getLibraryMetadata('server')
}

export default function ServerPage() {
  return <LibraryDocPage title="Server" packageName="@hyperfrontend/server" slug="server" category="core" />
}
