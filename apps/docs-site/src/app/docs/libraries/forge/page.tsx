import type { Metadata } from 'next'
import { LibraryDocPage } from '@/components/library-doc-page'
import { getLibraryMetadata } from '@/lib/metadata'

export function generateMetadata(): Metadata {
  return getLibraryMetadata('forge')
}

export default function ForgePage() {
  return <LibraryDocPage title="Forge" packageName="@hyperfrontend/forge" slug="forge" category="supporting" />
}
