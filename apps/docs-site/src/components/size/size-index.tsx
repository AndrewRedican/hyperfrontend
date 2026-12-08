'use client'

import type { SizeOfPackage } from '@/lib/size/report'
import { STATISTICS_ORIGIN } from '@/lib/site'
import { readSizePackages } from '@/lib/size/report'
import { formatSize } from '@/lib/size/views'
import Link from 'next/link'
import { useEffect, useState } from 'react'

/** A package the index lists. */
export interface SizeIndexEntry {
  /** The package's full name */
  packageName: string
  /** Its size page's route */
  href: string
}

/** Props for {@link SizeIndex}. */
export interface SizeIndexProps {
  /** Every package with a size page, in the site's order */
  entries: SizeIndexEntry[]
}

/**
 * Every package with a size page and the headline of its newest verified
 * report. The list is built with the page; the headlines are asked of the
 * statistics service in the browser and fill in when it answers.
 * @param props - See {@link SizeIndexProps}.
 * @param props.entries - Every package with a size page
 * @returns The list.
 */
export function SizeIndex({ entries }: SizeIndexProps) {
  const [sizes, setSizes] = useState<SizeOfPackage[]>([])

  useEffect(() => {
    const controller = new AbortController()
    fetch(`${STATISTICS_ORIGIN}/v1/packages`, { signal: controller.signal })
      .then((response) => (response.status === 200 ? response.json() : null))
      .then(
        (body) => setSizes(readSizePackages(body) ?? []),
        // why: without the service the list still links every page, with no figure beside it
        () => undefined
      )
    return () => controller.abort()
  }, [])

  return (
    <ul className="mt-8 divide-y divide-slate-200 dark:divide-slate-800">
      {entries.map((entry) => {
        const size = sizes.find((candidate) => candidate.name === entry.packageName)?.size ?? null
        return (
          <li key={entry.packageName} className="flex items-baseline justify-between gap-4 py-3">
            <Link href={entry.href} className="font-medium text-slate-900 hover:underline dark:text-white">
              {entry.packageName}
            </Link>
            <span className="font-mono text-sm text-slate-600 dark:text-slate-400">
              {size === null
                ? ''
                : `${formatSize(size.headline.bytes)} ${size.headline.kind === 'min' ? 'minified' : 'packed'}, ${size.version}`}
            </span>
          </li>
        )
      })}
    </ul>
  )
}
