import type { Metadata } from 'next'
import { SubmoduleDocPage } from '@/components/submodule-doc-page'
import { getSubmoduleMetadata } from '@/lib/metadata'

export function generateMetadata(): Metadata {
  return getSubmoduleMetadata({
    librarySlug: 'server',
    packageName: '@hyperfrontend/server',
    submodulePath: 'forward',
    path: '/docs/libraries/server/forward/',
  })
}

export default function ForwardPage() {
  return <SubmoduleDocPage librarySlug="server" packageName="@hyperfrontend/server" submodulePath="forward" />
}
