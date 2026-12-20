'use client'

import type { SizeOfPackage } from '@/lib/size/report'
import { PackageIcon } from '@/components/package/package-icon'
import { STATISTICS_ORIGIN } from '@/lib/site'
import { headlineText } from '@/lib/size/format'
import { readSizePackages } from '@/lib/size/report'
import Link from 'next/link'
import { useEffect, useState } from 'react'
import { Chevron } from './size-parts'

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
    <ul className="size-explorer size-index">
      {entries.map((entry) => {
        const size = sizes.find((candidate) => candidate.name === entry.packageName)?.size ?? null
        return (
          <li key={entry.packageName}>
            <Link href={entry.href} className="size-index__row">
              <PackageIcon packageName={entry.packageName} className="size-index__mark" />
              <span className="size-index__name">{entry.packageName}</span>
              {size === null ? null : (
                <>
                  <span className="size-index__figure">
                    {headlineText(size.headline)}
                    <span>{size.headline.kind === 'packed' ? 'packed' : 'min'}</span>
                  </span>
                  <span className="size-index__version">{size.version}</span>
                </>
              )}
              <Chevron />
            </Link>
          </li>
        )
      })}
    </ul>
  )
}
