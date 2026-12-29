import type { Metadata } from 'next'
import { LibraryDocPage } from '@/components/library-doc-page'
import { getLibraryMetadata } from '@/lib/metadata'

export function generateMetadata(): Metadata {
  return getLibraryMetadata('questions')
}

export default function QuestionsPage() {
  return <LibraryDocPage title="Questions" packageName="@hyperfrontend/questions" slug="questions" category="supporting" />
}
