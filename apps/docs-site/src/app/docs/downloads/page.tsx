import { Breadcrumb } from '@/components/breadcrumb'
import { DownloadsExplorer } from '@/components/downloads/downloads-explorer'
import { H1 } from '@/components/heading-with-anchor'
import { ShareMenu } from '@/components/share/share-menu'
import { DOWNLOADS_SUMMARY } from '@/lib/download-analytics/document'
import { getDownloadsAttribution, getDownloadsWire } from '@/lib/downloads-page'
import { DOWNLOADS_ROUTE } from '@/lib/downloads-route'
import { getPageMetadata } from '@/lib/metadata'

export const metadata = getPageMetadata({
  title: 'Downloads',
  description:
    'npm download history for every published HyperFrontend package: totals, growth, rankings and releases, built from daily records collected from npm.',
  path: DOWNLOADS_ROUTE,
})

export default function DownloadsPage() {
  const wire = getDownloadsWire()

  if (wire === null) {
    return (
      <>
        <Breadcrumb />
        <H1 className="font-display text-4xl font-bold tracking-tight text-slate-900 dark:text-white">Downloads</H1>
        <p className="mt-4 text-lg text-slate-600 dark:text-slate-400">
          No download history has been collected for this build yet. Run the refresh and rebuild to see it here.
        </p>
      </>
    )
  }

  return (
    <DownloadsExplorer wire={wire} attribution={getDownloadsAttribution()}>
      <Breadcrumb />
      <div className="flex items-start justify-between gap-4">
        <H1 className="font-display text-4xl font-bold tracking-tight text-slate-900 dark:text-white">Downloads</H1>
        <span className="mt-1.5 shrink-0">
          <ShareMenu path={DOWNLOADS_ROUTE} title="HyperFrontend downloads" pageLine={DOWNLOADS_SUMMARY} />
        </span>
      </div>
    </DownloadsExplorer>
  )
}
