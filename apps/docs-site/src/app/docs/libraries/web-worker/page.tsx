import type { Metadata } from 'next'
import { LibraryDocPage } from '@/components/library-doc-page'
import { getLibraryMetadata } from '@/lib/metadata'

export function generateMetadata(): Metadata {
  return getLibraryMetadata('web-worker')
}

export default function WebWorkerPage() {
  return <LibraryDocPage title="Web Worker" packageName="@hyperfrontend/web-worker" slug="web-worker" category="supporting" />
}
