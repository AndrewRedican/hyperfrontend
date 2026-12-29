import type { Metadata } from 'next'
import { LibraryDocPage } from '@/components/library-doc-page'
import { getLibraryMetadata } from '@/lib/metadata'

export function generateMetadata(): Metadata {
  return getLibraryMetadata('testing')
}

export default function TestingPage() {
  return <LibraryDocPage title="Testing" packageName="@hyperfrontend/testing" slug="testing" category="core" />
}
