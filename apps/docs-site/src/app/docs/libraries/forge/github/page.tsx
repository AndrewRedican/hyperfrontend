import type { Metadata } from 'next'
import { SubmoduleDocPage } from '@/components/submodule-doc-page'
import { getSubmoduleMetadata } from '@/lib/metadata'

export function generateMetadata(): Metadata {
  return getSubmoduleMetadata({
    librarySlug: 'forge',
    packageName: '@hyperfrontend/forge',
    submodulePath: 'github',
    path: '/docs/libraries/forge/github/',
  })
}

export default function GithubPage() {
  return <SubmoduleDocPage librarySlug="forge" packageName="@hyperfrontend/forge" submodulePath="github" />
}
