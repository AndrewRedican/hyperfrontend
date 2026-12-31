import { LIBRARIES_CATALOGUE } from '@/lib/catalogues'
import { getAllLibraryData } from '@/lib/docs-loader'
import { getPageMetadata } from '@/lib/metadata'
import { LibrariesPageContent } from './libraries-page-content'

export const metadata = getPageMetadata({
  title: LIBRARIES_CATALOGUE.title,
  description: LIBRARIES_CATALOGUE.description,
  path: `${LIBRARIES_CATALOGUE.route}/`,
  markdown: true,
})

export default function LibrariesPage() {
  return <LibrariesPageContent libraries={getAllLibraryData()} />
}
