import type { Metadata } from 'next'
import { LibraryDocPage } from '@/components/library-doc-page'
import { getLibraryMetadata } from '@/lib/metadata'

export function generateMetadata(): Metadata {
  return getLibraryMetadata('project-scope')
}

export default function ProjectScopePage() {
  return <LibraryDocPage title="Project Scope" packageName="@hyperfrontend/project-scope" slug="project-scope" category="core" />
}
