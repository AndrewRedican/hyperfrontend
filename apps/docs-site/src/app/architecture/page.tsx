import { ArchitectureAnchorForward } from '@/components/architecture-anchor-forward'
import { ArchitectureView } from '@/components/architecture/architecture-view'
import { DocsChrome } from '@/components/docs-chrome'
import { DocumentShell } from '@/components/document/document-shell'
import { parseArchitecture } from '@/lib/architecture-page'
import { getRootArchitecture } from '@/lib/docs-loader'
import { documentSubject } from '@/lib/document-model'
import { getPageMetadata } from '@/lib/metadata'
import { extractMarkdownSections } from '@/lib/slug'

export const metadata = getPageMetadata({
  title: 'Architecture',
  description:
    "How the HyperFrontend ecosystem fits together: three solutions, the focused libraries beside them, and where each solution's own architecture is described.",
  path: '/architecture/',
  markdown: true,
})

export default async function ArchitecturePage() {
  const content = getRootArchitecture()

  if (!content) {
    return (
      <DocsChrome>
        <h1 className="font-display text-4xl font-bold text-slate-900 dark:text-white">Architecture</h1>
        <p className="mt-4 text-lg text-slate-600 dark:text-slate-400">Architecture documentation is coming soon. Check back later.</p>
      </DocsChrome>
    )
  }

  return (
    <DocsChrome>
      <ArchitectureAnchorForward />
      {/* why: the words are the root ARCHITECTURE.md's, parsed into the parts the page draws, so the Markdown counterpart and the index name exactly what the page shows */}
      <DocumentShell
        descriptor={{
          route: '/architecture',
          title: 'Architecture',
          subject: documentSubject('page', 'the HyperFrontend ecosystem architecture'),
          kind: 'page',
        }}
        sections={extractMarkdownSections(content)}
      >
        <ArchitectureView page={parseArchitecture(content)} />
      </DocumentShell>
    </DocsChrome>
  )
}
