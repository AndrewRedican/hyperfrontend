import type { Metadata } from 'next'
import { SubmoduleDocPage } from '@/components/submodule-doc-page'
import { getSubmoduleMetadata } from '@/lib/metadata'

export function generateMetadata(): Metadata {
  return getSubmoduleMetadata({
    librarySlug: 'forge',
    packageName: '@hyperfrontend/forge',
    submodulePath: 'runs',
    path: '/docs/libraries/forge/runs/',
  })
}

export default function RunsPage() {
  return <SubmoduleDocPage librarySlug="forge" packageName="@hyperfrontend/forge" submodulePath="runs" />
}
