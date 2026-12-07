import type { Metadata } from 'next'
import { LibraryArchitecturePage } from '@/components/library-architecture-page'
import { getArchitectureMetadata } from '@/lib/metadata'

export function generateMetadata(): Metadata {
  return getArchitectureMetadata('forge')
}

export default function ForgeArchitecturePage() {
  return <LibraryArchitecturePage slug="forge" packageName="@hyperfrontend/forge" />
}
