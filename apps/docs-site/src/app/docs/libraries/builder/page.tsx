import type { Metadata } from 'next'
import { LibraryDocPage } from '@/components/library-doc-page'
import { getLibraryMetadata } from '@/lib/metadata'

export function generateMetadata(): Metadata {
  return getLibraryMetadata('builder')
}

export default function BuilderPage() {
  return <LibraryDocPage title="Builder" packageName="@hyperfrontend/builder" slug="builder" category="core" />
}
