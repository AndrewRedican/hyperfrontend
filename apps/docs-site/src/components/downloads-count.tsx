import { DownloadsMark } from '@/components/package/package-metadata'
import { getDownloadsSnapshot, getPackageDownloads } from '@/lib/downloads'
import { buildDownloadsHref, formatCompactCount, formatExactCount } from '@/lib/downloads-route'
import Link from 'next/link'

/** Props for {@link DownloadsCount}. */
export interface DownloadsCountProps {
  /** The package whose downloads are counted; every tracked package together when omitted */
  packageName?: string
  /** Classes for the link: its colour, size and affordance belong to the row it sits in */
  className?: string
}

/**
 * The npm downloads counted so far, compact, as a link to the downloads page
 * that accounts for every one of them: focused on the package when one is
 * named, on the whole ecosystem otherwise.
 *
 * It reads the committed download history, so it belongs in a server
 * component. With no history, or nothing counted, it renders nothing: a
 * missing figure is left out, never guessed. The compact figure is what the
 * row shows; the exact one follows it in the link's accessible name, so the
 * name still starts with the words on screen, and in its title.
 * @param props - See {@link DownloadsCountProps}
 * @param props.packageName - The package counted, or none for the ecosystem
 * @param props.className - Classes for the link
 * @returns The link, or nothing when no downloads have been counted
 */
export function DownloadsCount({ packageName, className = '' }: DownloadsCountProps) {
  const total = packageName === undefined ? getDownloadsSnapshot()?.total : getPackageDownloads(packageName)?.total
  if (total === undefined || total === 0) return null
  const exact = `${formatExactCount(total)} npm downloads${packageName === undefined ? '' : ` of ${packageName}`} so far`
  return (
    <Link href={buildDownloadsHref(packageName)} title={exact} className={`inline-flex items-center gap-1.5 ${className}`}>
      <DownloadsMark className="h-[1.1em] w-[1.1em] shrink-0" />
      <span>
        <span className="tabular-nums">{formatCompactCount(total)}</span> downloads
        <span className="sr-only">: {exact}, see the breakdown</span>
      </span>
    </Link>
  )
}
