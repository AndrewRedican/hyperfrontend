'use client'

import type { SizeDocs } from '@/lib/size/docs'
import type { BundlePart, CodeEntry } from '@/lib/size/entries'
import type { Compression } from '@/lib/size/metrics'
import type { SizeFile } from '@/lib/size/report'
import type { CSSProperties } from 'react'
import { CheckIcon, CopyIcon } from '@/components/document/document-icons'
import { useShortList } from '@/hooks/use-short-list'
import { packageOfSpecifier } from '@/lib/size/docs'
import { formatShare, formatSize } from '@/lib/size/format'
import { BUNDLED_LABELS, COMPRESSIONS } from '@/lib/size/metrics'
import Link from 'next/link'
import { useEffect, useState } from 'react'
import { clearTimeout, setTimeout } from '@hyperfrontend/immutable-api-utils/built-in-copy/timers'
import { SizeExports } from './size-exports'
import { ArrowIcon, Chevron, FoldToggle, Swatch } from './size-parts'

/** How long the copy confirmation stays up. */
const CONFIRMATION_MS = 2000

/** How many packages a bundle's make-up lists before the fold. */
const PART_LIMIT = 6

/** How many modules a bundle's make-up lists before the fold. */
const MODULE_LIMIT = 10

/** Props for {@link SizeEntryDetail}. */
export interface SizeEntryDetailProps {
  /** The open entry point */
  entry: CodeEntry
  /** How figures are compressed */
  compression: Compression
  /** The report's files, by path */
  files: ReadonlyMap<string, SizeFile>
  /** The package's documentation index */
  docs: SizeDocs
}

/** Props for {@link Specifier}. */
interface SpecifierProps {
  /** What a consumer imports the entry point by */
  specifier: string
  /** The entry point's page, or null */
  href: string | null
}

/**
 * What the entry point is imported by, with a control that copies it and a link to its reference.
 * @param props - See {@link SpecifierProps}.
 * @param props.specifier - What a consumer imports the entry point by
 * @param props.href - The entry point's page
 * @returns The line.
 */
function Specifier({ specifier, href }: SpecifierProps) {
  const [copied, setCopied] = useState(false)

  useEffect(() => {
    if (!copied) return
    const timer = setTimeout(() => setCopied(false), CONFIRMATION_MS)
    return () => clearTimeout(timer)
  }, [copied])

  const copy = (): void => {
    navigator.clipboard.writeText(specifier).then(
      () => setCopied(true),
      // why: the specifier is on the page to select by hand, so a refused clipboard needs no message
      () => undefined
    )
  }

  return (
    <div className="size-specifier">
      <code>{specifier}</code>
      <button type="button" className="size-icon-button" onClick={copy} aria-label={copied ? 'Copied' : `Copy ${specifier}`}>
        {copied ? <CheckIcon className="h-4 w-4 text-green-600 dark:text-green-400" /> : <CopyIcon className="h-4 w-4" />}
      </button>
      {href === null ? null : (
        <Link href={href} className="size-link size-specifier__docs">
          API reference
          <ArrowIcon />
        </Link>
      )}
    </div>
  )
}

/** Props for {@link Composition}. */
interface CompositionProps {
  /** The open entry point */
  entry: CodeEntry
  /** The package's documentation index */
  docs: SizeDocs
}

/**
 * What the bundle is made of: one bar split by package, the packages listed under it, and the modules behind a fold.
 * @param props - See {@link CompositionProps}.
 * @param props.entry - The open entry point
 * @param props.docs - The package's documentation index
 * @returns The make-up.
 */
function Composition({ entry, docs }: CompositionProps) {
  const { parts, modules, measured } = entry.composition
  const [marked, setMarked] = useState<string | null>(null)
  const [showModules, setShowModules] = useState(false)
  const packages = useShortList(parts, { limit: PART_LIMIT, textOf: (part) => part.owner ?? '' })
  const listed = useShortList(modules, { limit: MODULE_LIMIT, textOf: (module) => module.path })
  const keyOf = (part: BundlePart): string => part.owner ?? ''
  const mark = (part: BundlePart) => ({
    onPointerEnter: () => setMarked(keyOf(part)),
    onPointerLeave: () => setMarked(null),
    'data-dim': marked !== null && marked !== keyOf(part),
  })

  return (
    <div className="size-detail__block">
      <h4 className="size-detail__title">
        Bundle composition
        <span className="size-detail__note">{measured ? 'by code kept, before minification' : 'estimated from whole files'}</span>
      </h4>

      <div className="size-composition" aria-hidden="true">
        {parts
          .filter((part) => part.share > 0)
          .map((part) => (
            <span
              key={keyOf(part)}
              className="size-composition__part"
              data-category={part.owner === null ? 'own' : 'vendored'}
              style={{ flexGrow: part.share }}
              {...mark(part)}
            />
          ))}
      </div>

      <ul className="size-parts">
        {packages.shown.map((part) => {
          const sizes = part.owner === null ? null : (docs.packages[part.owner]?.sizes ?? null)
          return (
            <li key={keyOf(part)} className="size-parts__row" {...mark(part)}>
              <Swatch category={part.owner === null ? 'own' : 'vendored'} />
              <span className="size-parts__name">
                {part.owner === null ? (
                  'Package code'
                ) : sizes === null ? (
                  <code>{part.owner}</code>
                ) : (
                  <Link href={sizes} className="size-link">
                    <code>{part.owner}</code>
                  </Link>
                )}
                {part.owner === null ? null : <span className="size-parts__kind">vendored</span>}
              </span>
              <span className="size-parts__modules">{`${part.modules} ${part.modules === 1 ? 'module' : 'modules'}`}</span>
              <span className="size-parts__share">{formatShare(part.share, 1)}</span>
            </li>
          )
        })}
      </ul>
      <FoldToggle hidden={packages.hidden} open={packages.open} total={parts.length} noun="packages" onToggle={packages.setOpen} />

      <button type="button" className="size-fold" aria-expanded={showModules} onClick={() => setShowModules(!showModules)}>
        <Chevron />
        {`${modules.length} ${modules.length === 1 ? 'module' : 'modules'}`}
      </button>
      {showModules ? (
        <>
          <ul className="size-modules">
            {listed.shown.map((module) => (
              <li key={module.path} className="size-modules__row">
                <code title={module.path}>
                  {module.owner === null ? null : <span className="size-modules__owner">{`${module.owner}/`}</span>}
                  {module.name}
                </code>
                <span className="size-meter" aria-hidden="true">
                  <span
                    data-category={module.owner === null ? 'own' : 'vendored'}
                    style={{ '--size-value': module.share } as CSSProperties}
                  />
                </span>
                <span className="size-modules__share">{formatShare(module.share, 1)}</span>
              </li>
            ))}
          </ul>
          <FoldToggle hidden={listed.hidden} open={listed.open} total={modules.length} noun="modules" onToggle={listed.setOpen} />
        </>
      ) : null}
    </div>
  )
}

/**
 * An open entry point: what it is imported by, its bundle three ways, what that bundle is made of, what it leaves external, each
 * export alone, and its targets by condition.
 * @param props - See {@link SizeEntryDetailProps}.
 * @param props.entry - The open entry point
 * @param props.compression - How figures are compressed
 * @param props.files - The report's files, by path
 * @param props.docs - The package's documentation index
 * @returns The detail.
 */
export function SizeEntryDetail({ entry, compression, files, docs }: SizeEntryDetailProps) {
  const external = entry.external ?? []

  return (
    <div className="size-detail">
      <Specifier specifier={entry.specifier} href={docs.entries[entry.subpath]?.href ?? null} />

      <dl className="size-figures">
        {COMPRESSIONS.map((each, index) => (
          <div key={each} data-current={each === compression}>
            <dt>{BUNDLED_LABELS[each]}</dt>
            <dd>{formatSize(entry.sizes[index] as number)}</dd>
          </div>
        ))}
      </dl>

      {entry.composition.modules.length > 0 ? <Composition entry={entry} docs={docs} /> : null}

      {external.length > 0 ? (
        <div className="size-detail__block">
          <h4 className="size-detail__title">
            External imports
            <span className="size-detail__note">not counted in the bundle</span>
          </h4>
          <ul className="size-chips">
            {external.map((specifier) => {
              const page = docs.packages[packageOfSpecifier(specifier)]?.docs ?? null
              return (
                <li key={specifier}>
                  {page === null ? (
                    <code className="size-chip">{specifier}</code>
                  ) : (
                    <Link href={page} className="size-chip size-chip--link">
                      <code>{specifier}</code>
                    </Link>
                  )}
                </li>
              )
            })}
          </ul>
        </div>
      ) : null}

      {entry.exports.length > 0 ? <SizeExports entry={entry} compression={compression} files={files} docs={docs} /> : null}

      {entry.conditions.length > 0 ? (
        <div className="size-detail__block">
          <h4 className="size-detail__title">Conditions</h4>
          <dl className="size-conditions">
            {entry.conditions.map(([condition, target]) => (
              <div key={condition}>
                <dt>{condition}</dt>
                <dd>
                  <code>{target}</code>
                </dd>
              </div>
            ))}
          </dl>
        </div>
      ) : null}
    </div>
  )
}
