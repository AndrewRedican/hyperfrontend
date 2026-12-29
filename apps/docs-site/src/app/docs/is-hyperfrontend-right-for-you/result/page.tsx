import type { Metadata } from 'next'
import { Breadcrumb } from '@/components/breadcrumb'
import { ResultView } from '@/components/decision/result-view'
import { DocsContentWrapper } from '@/components/docs-content-wrapper'
import { getPageMetadata } from '@/lib/metadata'

const ASSESSMENT_ROUTE = '/docs/is-hyperfrontend-right-for-you'

// why: the record renders from answers held in the reader's own browser, so there is nothing for a crawler to index; a shared link still presents the page as itself
export const metadata: Metadata = getPageMetadata({
  title: 'Your fit assessment',
  description: 'The architectural decision record generated from your answers to the fit assessment, held only in your browser.',
  path: `${ASSESSMENT_ROUTE}/result/`,
  noindex: true,
})

/**
 * Renders the decision record for an assessment held in the reader's browser.
 * @returns The result page.
 */
export default function FitAssessmentResultPage() {
  return (
    <DocsContentWrapper>
      <div className="print:hidden">
        <Breadcrumb />
      </div>
      <ResultView assessmentRoute={ASSESSMENT_ROUTE} />
    </DocsContentWrapper>
  )
}
