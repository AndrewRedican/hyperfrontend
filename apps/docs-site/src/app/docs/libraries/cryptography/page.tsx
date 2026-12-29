import type { Metadata } from 'next'
import { LibraryDocPage } from '@/components/library-doc-page'
import { getLibraryMetadata } from '@/lib/metadata'

export function generateMetadata(): Metadata {
  return getLibraryMetadata('cryptography')
}

export default function CryptographyPage() {
  return <LibraryDocPage title="Cryptography" packageName="@hyperfrontend/cryptography" slug="cryptography" category="core" />
}
