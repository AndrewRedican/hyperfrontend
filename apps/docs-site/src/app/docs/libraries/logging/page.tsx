import type { Metadata } from 'next'
import { LibraryDocPage } from '@/components/library-doc-page'
import { getLibraryMetadata } from '@/lib/metadata'

export function generateMetadata(): Metadata {
  return getLibraryMetadata('logging')
}

export default function LoggingPage() {
  return <LibraryDocPage title="Logging" packageName="@hyperfrontend/logging" slug="logging" category="core" />
}
