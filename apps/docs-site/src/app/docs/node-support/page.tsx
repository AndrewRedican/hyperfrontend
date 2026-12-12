import { Breadcrumb } from '@/components/breadcrumb'
import { MarkdownDocPage } from '@/components/document/markdown-doc-page'
import { getNodeSupport } from '@/lib/docs-loader'
import { documentSubject } from '@/lib/document-model'
import { getPageMetadata } from '@/lib/metadata'

export const metadata = getPageMetadata({
  title: 'Node.js Support',
  description: 'Which Node.js releases hyperfrontend packages support, when the floor rises, and how the policy is enforced.',
  path: '/docs/node-support/',
  markdown: true,
})

export default async function NodeSupportPage() {
  const content = getNodeSupport()

  if (!content) {
    return (
      <>
        <Breadcrumb />
        <h1 className="font-display text-4xl font-bold tracking-tight text-slate-900 dark:text-white">Node.js Support</h1>
        <p className="mt-4 text-lg text-slate-600 dark:text-slate-400">The Node.js support policy is coming soon. Check back later.</p>
      </>
    )
  }

  return (
    <MarkdownDocPage
      markdown={content}
      descriptor={{
        route: '/docs/node-support',
        title: 'Node.js Support',
        subject: documentSubject('page', 'the HyperFrontend Node.js support policy'),
        kind: 'page',
      }}
      before={<Breadcrumb />}
    />
  )
}
