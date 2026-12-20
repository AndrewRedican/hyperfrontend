import type { Metadata } from 'next'
import { SubmoduleDocPage } from '@/components/submodule-doc-page'
import { getSubmoduleMetadata } from '@/lib/metadata'

export function generateMetadata(): Metadata {
  return getSubmoduleMetadata({
    librarySlug: 'forge',
    packageName: '@hyperfrontend/forge',
    submodulePath: 'any-host',
    path: '/docs/libraries/forge/any-host/',
  })
}

export default function AnyHostPage() {
  return <SubmoduleDocPage librarySlug="forge" packageName="@hyperfrontend/forge" submodulePath="any-host" />
}
