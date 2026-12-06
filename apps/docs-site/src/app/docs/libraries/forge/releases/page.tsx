import type { Metadata } from 'next'
import { LibraryChangelogPage } from '@/components/changelog/library-changelog-page'
import { getChangelogMetadata } from '@/lib/metadata'

export function generateMetadata(): Metadata {
  return getChangelogMetadata('forge')
}

export default function ForgeReleasesPage() {
  return <LibraryChangelogPage packageRoute="/docs/libraries/forge" packageName="@hyperfrontend/forge" />
}
