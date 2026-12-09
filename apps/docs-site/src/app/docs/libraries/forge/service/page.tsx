import type { Metadata } from 'next'
import { SubmoduleDocPage } from '@/components/submodule-doc-page'
import { getSubmoduleMetadata } from '@/lib/metadata'

export function generateMetadata(): Metadata {
  return getSubmoduleMetadata({
    librarySlug: 'forge',
    packageName: '@hyperfrontend/forge',
    submodulePath: 'service',
    path: '/docs/libraries/forge/service/',
  })
}

export default function ServicePage() {
  return <SubmoduleDocPage librarySlug="forge" packageName="@hyperfrontend/forge" submodulePath="service" />
}
