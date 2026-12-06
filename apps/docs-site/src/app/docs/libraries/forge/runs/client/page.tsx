import type { Metadata } from 'next'
import { SubmoduleDocPage } from '@/components/submodule-doc-page'
import { getSubmoduleMetadata } from '@/lib/metadata'

export function generateMetadata(): Metadata {
  return getSubmoduleMetadata({
    librarySlug: 'forge',
    packageName: '@hyperfrontend/forge',
    submodulePath: 'runs/client',
    path: '/docs/libraries/forge/runs/client/',
  })
}

export default function RunsClientPage() {
  return <SubmoduleDocPage librarySlug="forge" packageName="@hyperfrontend/forge" submodulePath="runs/client" />
}
