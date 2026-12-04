import type { Metadata } from 'next'
import { SubmoduleDocPage } from '@/components/submodule-doc-page'
import { getSubmoduleMetadata } from '@/lib/metadata'

export function generateMetadata(): Metadata {
  return getSubmoduleMetadata({
    librarySlug: 'server',
    packageName: '@hyperfrontend/server',
    submodulePath: 'store',
    path: '/docs/libraries/server/store/',
  })
}

export default function StorePage() {
  return <SubmoduleDocPage librarySlug="server" packageName="@hyperfrontend/server" submodulePath="store" />
}
