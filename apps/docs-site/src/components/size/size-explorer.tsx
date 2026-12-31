'use client'

import type { SizeDocs } from '@/lib/size/docs'
import type { Compression } from '@/lib/size/metrics'
import type { SizeReportView, SizeVersion } from '@/lib/size/report'
import type { SizeRouteState } from '@/lib/size/route'
import type { ReactNode } from 'react'
import { DocumentShell } from '@/components/document/document-shell'
import { H2 } from '@/components/heading-with-anchor'
import { SegmentedControl } from '@/components/segmented-control'
import { SelectMenu } from '@/components/select-menu'
import { STATISTICS_ORIGIN } from '@/lib/site'
import { contentsTree } from '@/lib/size/contents'
import { codeEntries, entryViews, filesByPath } from '@/lib/size/entries'
import { formatDay } from '@/lib/size/format'
import { formatRows } from '@/lib/size/formats'
import { COMPRESSION_LABELS, COMPRESSIONS } from '@/lib/size/metrics'
import { readSizeReport, readSizeVersions } from '@/lib/size/report'
import { readSizeRoute, sizeRouteHref } from '@/lib/size/route'
import Link from 'next/link'
import { useSearchParams } from 'next/navigation'
import { Suspense, useEffect, useMemo, useRef, useState } from 'react'
import { createMap } from '@hyperfrontend/immutable-api-utils/built-in-copy/map'
import { SizeActions } from './size-actions'
import { SizeContents } from './size-contents'
import { entryRowId, SizeEntries } from './size-entries'
import { SizeEntryDetail } from './size-entry-detail'
import { SizeFormats } from './size-formats'
import { SizeOverview } from './size-overview'
import { ArrowIcon, Section } from './size-parts'
import { SizeVersions } from './size-versions'

/** Props for {@link SizeExplorer}. */
export interface SizeExplorerProps {
  /** The package's full name */
  packageName: string
  /** The package's documentation index, built with the page */
  docs: SizeDocs
  /** The page's breadcrumb and title, drawn above the explorer inside the same document */
  children: ReactNode
}

/** What stands in for an answer while it is asked for, and when it cannot be had. */
type Missing = 'loading' | 'unavailable'

/** A report as far as it has been read: the version it is of, and the report or null where it could not be read. */
interface Loaded {
  /** The version asked for */
  version: string
  /** Its report, or null */
  report: SizeReportView | null
}

/** The page's sections, in order, as its index lists them. */
const SECTIONS = [
  { title: 'Entry points', anchor: 'entry-points', level: 2 },
  { title: 'Formats', anchor: 'formats', level: 2 },
  { title: 'Contents', anchor: 'contents', level: 2 },
  { title: 'Versions', anchor: 'versions', level: 2 },
]

/** The choices of the compression control. */
const COMPRESSION_OPTIONS = COMPRESSIONS.map((value) => ({ value, label: COMPRESSION_LABELS[value] }))

/** The classes every section heading takes. */
const HEADING = 'size-section__heading'

/**
 * Asks the statistics service for a JSON answer.
 *
 * @param path - The path below the service's origin
 * @param signal - Aborts the request when the page is left
 * @returns The parsed body of a 200, or null for any other answer
 */
async function ask(path: string, signal: AbortSignal): Promise<unknown> {
  const response = await fetch(`${STATISTICS_ORIGIN}${path}`, { signal })
  return response.status === 200 ? response.json() : null
}

/**
 * The shape of the page while its first answer is on the way: each section's heading, with the
 * id the index links it by, over placeholder blocks where its figures and rows will be. The
 * headings are served in the page's HTML, so the index's links resolve before the answer does.
 * @returns The section headings, each over its placeholder blocks.
 */
function Placeholder() {
  return (
    <>
      {SECTIONS.map((section, index) => (
        <section key={section.anchor} className="size-section">
          <H2 id={section.anchor} className={HEADING}>
            {section.title}
          </H2>
          <div className="size-placeholder" aria-hidden="true">
            {index === 0 ? (
              <>
                <div className="size-placeholder__row">
                  <span />
                  <span />
                </div>
                <div className="size-placeholder__cards">
                  <span />
                  <span />
                </div>
              </>
            ) : (
              <div className="size-placeholder__lines">
                <span />
                <span />
              </div>
            )}
          </div>
        </section>
      ))}
    </>
  )
}

/** Props for {@link Analysis}. */
interface AnalysisProps {
  /** The version's size analysis */
  report: SizeReportView
  /** Every measured version, newest first */
  versions: readonly SizeVersion[]
  /** How figures are compressed */
  compression: Compression
  /** The subpath the link names as open, or null */
  open: string | null
  /** The package's documentation index */
  docs: SizeDocs
  /** Called with the parts of the view to change */
  onRoute: (change: Partial<SizeRouteState>) => void
}

/**
 * One version's analysis, section by section.
 * @param props - See {@link AnalysisProps}.
 * @param props.report - The version's size analysis
 * @param props.versions - Every measured version
 * @param props.compression - How figures are compressed
 * @param props.open - The subpath the link names as open
 * @param props.docs - The package's documentation index
 * @param props.onRoute - Called with the parts of the view to change
 * @returns The sections.
 */
function Analysis({ report, versions, compression, open, docs, onRoute }: AnalysisProps) {
  const model = useMemo(() => {
    const entries = entryViews(report)
    const code = codeEntries(entries)
    return { code, bare: entries.filter((entry) => !code.some((kept) => kept.subpath === entry.subpath)), files: filesByPath(report) }
  }, [report])
  const contents = useMemo(() => contentsTree(report), [report])
  const formats = useMemo(() => formatRows(report), [report])
  const only = model.code.length === 1 ? model.code[0] : undefined
  const tools = report.toolchain
  const sought = useRef<string | null>(null)

  // why: an entry point picked from the overview is opened by the link, so its row is brought into view once the link has opened it
  useEffect(() => {
    if (sought.current === null || sought.current !== open) return
    sought.current = null
    document.getElementById(entryRowId(open))?.scrollIntoView({ block: 'start', behavior: 'smooth' })
  }, [open])

  const onPick = (subpath: string): void => {
    if (subpath === open) {
      document.getElementById(entryRowId(subpath))?.scrollIntoView({ block: 'start', behavior: 'smooth' })
      return
    }
    sought.current = subpath
    onRoute({ entry: subpath })
  }

  return (
    <>
      <SizeOverview report={report} entries={model.code} contents={contents} compression={compression} onPick={onPick} />

      {model.code.length === 0 ? null : (
        <Section
          heading={
            <H2 id="entry-points" className={HEADING}>
              {only === undefined ? 'Entry points' : 'Entry point'}
            </H2>
          }
          aside={only === undefined ? <span className="size-section__count">{model.code.length}</span> : undefined}
        >
          {only === undefined ? (
            <SizeEntries
              entries={model.code}
              bare={model.bare}
              compression={compression}
              open={open}
              onOpen={(entry) => onRoute({ entry })}
              files={model.files}
              docs={docs}
            />
          ) : (
            // why: a package with one entry point has nothing to rank or to choose between, so its bundle is shown opened and the list is skipped
            <div className="size-entry size-entry--only">
              <SizeEntryDetail entry={only} compression={compression} files={model.files} docs={docs} />
            </div>
          )}
        </Section>
      )}

      <Section
        heading={
          <H2 id="formats" className={HEADING}>
            Formats
          </H2>
        }
      >
        <SizeFormats rows={formats} compression={compression} />
        <p className="size-note">
          Minified is each file through terser on its own, without a bundler. What an import costs is under{' '}
          {model.code.length === 0 ? (
            'the bundle size above'
          ) : (
            <a href="#entry-points">{only === undefined ? 'Entry points' : 'Entry point'}</a>
          )}
          .
        </p>
      </Section>

      <Section
        heading={
          <H2 id="contents" className={HEADING}>
            Contents
          </H2>
        }
        aside={<span className="size-section__count">{`${report.fileCount} files`}</span>}
      >
        <SizeContents root={contents} compression={compression} />
      </Section>

      <Section
        heading={
          <H2 id="versions" className={HEADING}>
            Versions
          </H2>
        }
        aside={<span className="size-section__count">{versions.length}</span>}
      >
        <SizeVersions
          versions={versions}
          selected={report.version}
          onSelect={(version) => onRoute({ version, entry: null })}
          ranged={model.code.length > 1}
        />
      </Section>

      {tools === null ? null : (
        <p className="size-method">
          {`Measured from the published tarball with rollup ${tools.rollup}, terser ${tools.terser} and Node.js ${tools.node}; gzip at level 9, brotli at quality 11.`}
        </p>
      )}
    </>
  )
}

/**
 * The explorer once the link's query string can be read.
 * @param props - See {@link SizeExplorerProps}.
 * @param props.packageName - The package's full name
 * @param props.docs - The package's documentation index
 * @param props.children - The page's breadcrumb and title
 * @returns The page.
 */
function Explorer({ packageName, docs, children }: SizeExplorerProps) {
  const route = readSizeRoute(useSearchParams())
  const [versions, setVersions] = useState<readonly SizeVersion[] | Missing>('loading')
  const [loaded, setLoaded] = useState<Loaded | null>(null)
  const reports = useRef(createMap<string, SizeReportView | null>())
  const topRef = useRef<HTMLDivElement>(null)

  const listed = typeof versions === 'string' ? [] : versions
  const selected = listed.find((version) => version.version === route.version)?.version ?? listed[0]?.version ?? null

  useEffect(() => {
    const controller = new AbortController()
    ask(`/v1/sizes/${packageName}`, controller.signal).then(
      (body) => setVersions((readSizeVersions(body) ?? []).filter((version) => version.state === 'verified')),
      // why: a service that cannot be reached leaves the page saying so, the same answer for every way a request fails
      () => setVersions('unavailable')
    )
    return () => controller.abort()
  }, [packageName])

  useEffect(() => {
    if (selected === null) return
    const known = reports.current.get(selected)
    if (known !== undefined) {
      setLoaded({ version: selected, report: known })
      return
    }
    const controller = new AbortController()
    ask(`/v1/sizes/${packageName}/${selected}`, controller.signal).then(
      (body) => {
        const report = readSizeReport(body)
        reports.current.set(selected, report)
        setLoaded({ version: selected, report })
      },
      () => {
        if (!controller.signal.aborted) setLoaded({ version: selected, report: null })
      }
    )
    return () => controller.abort()
  }, [packageName, selected])

  const onRoute = (change: Partial<SizeRouteState>): void => {
    const next = { ...route, ...change }
    // why: the newest version is the page as it first loads, so a link to it names no version
    const version = next.version === listed[0]?.version ? null : next.version
    window.history.replaceState(null, '', sizeRouteHref(window.location.pathname, { ...next, version }))
    if (change.version !== undefined) topRef.current?.scrollIntoView({ block: 'start', behavior: 'smooth' })
  }

  const report = loaded?.report ?? null
  const pending = selected !== null && loaded?.version !== selected
  const published = formatDay(listed.find((version) => version.version === selected)?.publishedAt ?? null)

  return (
    <DocumentShell
      sections={SECTIONS}
      actions={report === null ? undefined : <SizeActions report={report} versions={listed} docs={docs} />}
    >
      {children}

      <div ref={topRef} className="size-explorer" data-pending={pending}>
        {selected === null ? null : (
          <div className="size-toolbar">
            <div className="size-toolbar__group">
              <span id="size-version-label" className="size-toolbar__label">
                Version
              </span>
              <SelectMenu
                labelledBy="size-version-label"
                value={selected}
                onChange={(version) => onRoute({ version, entry: null })}
                options={listed.map((version, index) => ({
                  value: version.version,
                  label: version.version,
                  hint: index === 0 ? 'latest' : (formatDay(version.publishedAt) ?? undefined),
                }))}
              />
              {published === null ? null : <span className="size-toolbar__day">{published}</span>}
            </div>
            <div className="size-toolbar__group">
              <span className="size-toolbar__label">Compression</span>
              <SegmentedControl
                label="Compression"
                options={COMPRESSION_OPTIONS}
                value={route.compression}
                onChange={(compression) => onRoute({ compression })}
              />
            </div>
            {docs.packageHref === null ? null : (
              <Link href={docs.packageHref} className="size-link size-toolbar__docs">
                Documentation
                <ArrowIcon />
              </Link>
            )}
          </div>
        )}

        {versions === 'loading' || (report === null && pending) ? <Placeholder /> : null}
        {versions === 'unavailable' ? (
          <p className="size-message">The statistics service could not be reached. The analysis loads once it answers.</p>
        ) : null}
        {versions !== 'loading' && versions !== 'unavailable' && listed.length === 0 ? (
          <p className="size-message">No version has a verified size report yet. Each version is measured once it is on npm.</p>
        ) : null}
        {loaded !== null && loaded.report === null && !pending ? (
          <p className="size-message">{`The report of ${loaded.version} could not be read.`}</p>
        ) : null}

        {report === null ? null : (
          <Analysis report={report} versions={listed} compression={route.compression} open={route.entry} docs={docs} onRoute={onRoute} />
        )}
      </div>
    </DocumentShell>
  )
}

/**
 * The size analysis of one package, as something to explore: what an import
 * costs, entry point by entry point and export by export; what the package is
 * published as, format by format; what the tarball holds, down to a file; and
 * how each of those has moved across versions.
 *
 * The page is a static shell. Everything here is asked of the statistics
 * service in the browser, and the view (the version, the compression, the
 * open entry point) lives in the query string, so any state of the page is a
 * link. A newly chosen version's report replaces the one on the page when it
 * arrives, and the one on the page stays, dimmed, until then.
 * @param props - See {@link SizeExplorerProps}.
 * @param props.packageName - The package's full name
 * @param props.docs - The package's documentation index
 * @param props.children - The page's breadcrumb and title
 * @returns The explorer.
 * @example
 * ```tsx
 * <SizeExplorer packageName="@hyperfrontend/forge" docs={sizeDocsOf('@hyperfrontend/forge')}>
 *   <H1>{packageTitle('@hyperfrontend/forge')}</H1>
 * </SizeExplorer>
 * ```
 */
export function SizeExplorer(props: SizeExplorerProps) {
  return (
    // why: the view lives in the query string, and useSearchParams needs a boundary to stream past during the static build
    <Suspense
      fallback={
        <DocumentShell sections={SECTIONS}>
          {props.children}
          <div className="size-explorer">
            <Placeholder />
          </div>
        </DocumentShell>
      }
    >
      <Explorer {...props} />
    </Suspense>
  )
}
