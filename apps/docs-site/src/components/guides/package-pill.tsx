import { PILL_ICON_CLASS, PILL_SHAPE_CLASS } from '@/components/guides/pill-shape'
import { HuedPackageMark } from '@/components/package/hued-package-mark'
import { PackageIcon } from '@/components/package/package-icon'
import { shortPackageName } from '@/lib/guide-labels'
import Link from 'next/link'

interface PackagePillProps {
  /** Full npm package name; the shared npm scope is dropped from the label */
  packageName: string
  /** Where clicking the pill takes the reader */
  href: string
  /** Whether this package is the view's active filter */
  active?: boolean
  /** How many guides involve the package; omitted where the pill names a package rather than offering a filter */
  count?: number
}

/**
 * A package as a filter you can click: the npm package a guide involves,
 * shown without the scope every HyperFrontend package shares, carrying the
 * package's own mark in its hue so it reads as a package rather than as the
 * guide's type or status, and as the same package a reader met in the
 * navigation and on its card. The active pill draws the mark in its text
 * colour, because a hue on the filled chip would lose its contrast.
 *
 * It is a link rather than a button so it can be opened in a new tab, and so
 * a package's guides stay reachable by following the page.
 * @param props - Component props
 * @param props.packageName - Full npm package name
 * @param props.href - Where clicking the pill takes the reader
 * @param props.active - Whether this package is the view's active filter
 * @param props.count - How many guides involve the package
 * @returns The rendered package pill
 */
export function PackagePill({ packageName, href, active = false, count }: PackagePillProps) {
  return (
    <Link
      href={href}
      title={packageName}
      aria-current={active ? 'true' : undefined}
      className={`${PILL_SHAPE_CLASS} font-mono transition-colors ${
        active
          ? 'bg-primary-600 text-white dark:bg-primary-500'
          : 'bg-slate-100 text-slate-600 hover:bg-slate-200 hover:text-slate-900 dark:bg-slate-800 dark:text-slate-400 dark:hover:bg-slate-700 dark:hover:text-slate-100'
      }`}
    >
      {active ? (
        <PackageIcon packageName={packageName} className={PILL_ICON_CLASS} />
      ) : (
        <HuedPackageMark packageName={packageName} className={PILL_ICON_CLASS} />
      )}
      {shortPackageName(packageName)}
      {count === undefined ? null : <span className="opacity-60">{count}</span>}
    </Link>
  )
}
